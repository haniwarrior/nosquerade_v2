# NIP-51ミュート：第1段階（取得・復号・保存）

2026-12-01。feature/nip51-mute。開始コミットeac3b45、開始時mainには未追跡の調査記録1件だけがあった。記録を一時保管→クリーン確認→feature作成→復元し、mainのHEADは変更していない。

## 範囲

kind:10000、公開p、NIP-44 v2／旧NIP-04非公開p、旧kind:30000 / d=muteの読み取り互換。e/t/word/未知タグとその追加値・順序を原本／復号後配列に保持する。pだけを有効なx-only公開鍵として検証し、集合の重複を除く（タグ原本はそのまま）。

TL・inbox・Reply/Mention/Reaction・Quote/Reference/Repost・ユーザーページの表示変更はない。追加・解除・一覧UI・10000の署名／公開はない。eventPublisherの許可kindも広げていない。通常TL90+10、inbox100候補、Reaction独立100、共有プロフィール／参照予算は変更しない。

## 構成とAPI

- `mute/data.ts`：原本・復号タグ配列の検証、p抽出、暗号方式判別。原本ID/署名/owner/kind/時刻/期限を検証。
- `nostr/mutes.ts`：共有rx-nostr、既存replaceableQuery。NIP-11を最大500msで確認して、残る時間でREQ。新しいプールは作らない。
- `mute/store.ts`：React外のMuteStore。`configure(owner, readFingerprint, enabled)`、`ready()`（キャッシュ検証完了）、`refresh()`、`decrypt()`、`getSnapshot()/subscribe()`、`check(pubkey)`、`suspend()/resume()/dispose()`。
- `mute/database.ts`：専用の小さなIndexedDB。既存のTL DBのスキーマ・データには触れない。
- `account/nip07.ts`、`signer.ts`、`nosskey.ts`：暗号化APIの任意能力とセッションガード。暗号アルゴリズムは自作しない。
- `main.tsx`：owner/認証方式/read構成に追従。起動時はキャッシュを検証後、250ms遅延で低優先の有限取得を開始。TL・IDB復元・購読開始を待たせない。pagehideでabort/private参照破棄、pageshowで有限再取得。

`refresh`の同時実行は同じPromiseへ合流し1件。read変更はabort・世代更新後に取得。ログアウト／別アカウントは旧原本と集合を即時に切り離す。同一アカウントの再取得中は有効原本を保持する。復元失敗・保存失敗は状態に記録し、ネットワークで取得した有効原本を消さない。

## 状態と第2段階への契約

`fetch`はidle/loading/current/legacy/missing/error。`coverage`はnone/partial/complete。`source`はcache/network、`event`に凍結した署名原本とID/created_atがある。`result`には応答数、総数、limited、invalidOnly、失敗理由、問い合わせ先別のeose/closed/timeout/networkを保持する。

`privateStatus`はpending/decrypting/ready/absent/unsupported/rejected/timeout/invalid/limit/failed。空contentはabsent、正常に復号した[]はready。復号失敗でprivateTags=[]を作らない。公開キー／非公開キー／unionとprivateTagsは有界メモリのみ。

`check(key)`は観測済みpなら`{muted:true,origin:'public'|'private'|'mixed'}`。全範囲・非公開が確認できたリストに存在しなければ`{muted:false}`。未取得・部分応答・未復号・失敗は`{muted:undefined}`で、falseと混同しない。originは観測できた由来であり、pending中のpublicが将来mixedになることはある。完全性は「問い合わせ範囲内」の確認であり、Nostr全体の最新版を保証しない。

原本はexpirationを再確認し、期限到達時には有効集合を解除して未確認へ戻す。期限切れを「正常な0件」としない。

## 取得・版選択

現在のread最大8、1回のrefresh全体8秒以内（現行＋必要時の旧形式で残時間を共有）、各リレーlimit最大3。NIP-11 max_limitが低ければ縮小し、購読・REQサイズ・subId制限で既存予算を保てないリレーは省略する。3候補を超える受信は採用しない。NIP-11確認は既存Registryを使う。既存TLより先に購読枠を奪わないよう、TL・inbox・一時取得の予約枠に余裕がないリレーではミュート取得を省略する。

一部EOSE／CLOSED／timeoutでも有効原本があれば採用。版はcreated_at最大、同時刻ID辞書順最小。保持済みの新しい有効版を古い応答で戻さない。タグunionはしない。

現行10000が未取得でも、完全な未登録確認でなければ旧形式へ降格しない。空の10000も優先。保持済みの有効10000がある場合も旧形式に戻さない。旧形式はd=muteが1個のものだけ。上限で一部readを問い合わせられなかった場合は、全件未登録と判定しない。read0は取得不能。

## 暗号化・承認

Signerにはnip44/nip04のencrypt/decryptを追加。raw NIP-07にAPIがなければunsupportedで停止する。NossKey SDK0.2.0の公開APIを既存iframe・承認dialogへ接続する。NIP-07は前後の公開鍵も確認し、両方式とも現在セッション／provider／世代を確認する。署名の既存コード経路は変更しない。

MuteStoreが使うのは明示的な`decrypt()`のみ。相手鍵は常に本人pubkey。起動・read変更・復帰時に自動復号しない。初回UIは第2段階で接続する。

iv付き旧形式とNIP-44 v2の形を判別して、該当APIだけを呼ぶ。復号後は文字列タグ配列と容量を検証し、不正JSON/構造と上限超過を区別する。秘密項目をpublic tagsへ移さない。

NIP-07の呼び出し上限15秒、NossKey80秒（SDK60秒＋初期化猶予）。取消不能の承認要求は遅延結果を破棄し、同じStoreでは元の要求が終わるまで新たな復号を開始しない。timeout後もunderlying APIが応答しない場合は新しい復号をブロックするため、利用者による承認終了や再読み込みが必要になる場合がある。無限再試行はない。

## 保存上限と秘密情報

原本64KiB・4096タグ、復号後UTF-8 64KiB・4096タグ。上限超過はlimitで、リストを切り詰めて0件扱いにしない。

保存はIndexedDB `nosquerade-mutes` version1 / accounts、最大3アカウント、各1原本＋1KiB以内のメタデータ（owner/version/savedAt）。最大約195KiB（IndexedDB内部管理領域を除く）。保存対象にprivateTags/privateKeys/union/verifiedフラグは含めない。保存済み暗号文は復元時も署名・owner・ID・期限・サイズを検証し、公開pだけを復元。非公開はpendingへ戻る。

plaintext・private対象・暗号文を診断ログへ出さない。pagehide/logoutでprivateメモリ参照を破棄するが、JS文字列の物理的ゼロ消去や、外部Signerの内部メモリまでは保証しない。保存してある暗号文原本はログアウト後も容量上限内で残る。

## 検証と制約

`tests/mute.test.ts`、`mute-network.test.ts`は模擬Signer、fake-indexeddb、署名済みfixture、ローカルWebSocketリレーを使用。公開/非公開/混在、未知タグ、空content/暗号化[]、不正データ、旧形式、部分応答、版競合、NIP-11、保存失敗、アカウント分離、期限・容量、復号拒否/timeout/遅延、秘密データの非保存・ログ非出力を検証する。

既存`nosskey-host.ts`／`nosskey-ui.tsx`へ模擬暗号化の往復を追加。実SDKのpostMessage・既存承認UI・facade・セッションを通し、NIP44/04の自己宛て引数と平文が戻ることを1280/320pxで確認した。ホストの暗号アルゴリズムはテスト用の模擬処理であり、本物の暗号化品質や配信中nosskey.appの成功確認ではない。実サービス・実NIP-07拡張・実機iPhone Safari/PWAは未確認。実アカウントの署名や公開はしていない。

無制限な過去検索、常時ミュート購読、ポーリング、旧形式の自動移行はない。最新リストがread外にある、応答しない、上限外、未来/期限/署名不正の場合は把握できない。部分応答でのtrueは利用できるが、存在しないことは確定できない。

最終検証：npm test 732件成功（ミュート関連17件を含む）、npm run build成功、git diff --check成功。ビルドには既存のZap動的import／500kB超チャンク警告が残る。通常画面の表示フィルターは追加していない。
