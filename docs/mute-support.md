# NIP-51ミュート：取得基盤・表示保護

2026-12-01。feature/nip51-mute。開始コミットeac3b45、開始時mainには未追跡の調査記録1件だけがあった。記録を一時保管→クリーン確認→feature作成→復元し、mainのHEADは変更していない。

> 以下の第1段階記録は履歴。現在は末尾の第3段階の仕様が有効。第2段階の保留・警告UIは撤去済み。

## 第1段階の範囲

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


## 第2段階（2026-12-02）：表示保護・自動復号

開始時：feature/nip51-mute / 68a0409、作業ツリーはクリーン。mainへ切り替えていない。

### 状態と自動復号

main.tsxでMuteStore.enableAutomatic()を一度だけ有効化する。Reactの描画／effectから復号を開始しない。検証済みキャッシュ原本の復元・新原本採用で暗号文がpendingになった時、本人鍵へのdecryptを1回だけ予約する。空contentには要求しない。取得とTL復元／受信は並行で、復号完了を購読条件にしない。

- read変更の取得世代と、アカウント／認証方式の復号セッション世代を分離。同一アカウントのread変更は有効原本・復号結果と進行中の承認を可能な限り維持する。
- 同一セッションの同じ暗号文は再承認を要求しない。成功結果はメモリだけに最大2暗号文・UTF-8合計128KiBで保持し、同一暗号文の新しい署名原本でも再利用する。対象タグ・由来・順序は変更しない。
- 自動試行はセッション内の暗号文ハッシュ最大16種類。拒否・timeout・不正形式・非対応は終端状態にし、自動再試行しない。上限や成功キャッシュの退避により再利用できない場合も失敗として明示再試行へ案内し、無言で永続保留にしない。
- 取消不能の承認要求が残る間は次の要求を重ねない。遅延結果はセッション／owner／provider／現在暗号文で検証し、切替後の結果を破棄する。providerが変わった場合も失敗状態として再試行を案内する。
- pagehide/logout/認証方式変更ではprivate配列・成功キャッシュを切り離す。pageshow後は必要時だけ再復号する。拒否済みの暗号文を復帰だけで自動再試行しない。
- 保存対象は従来どおり署名原本と暗号文・最小メタデータだけ。復号結果キャッシュ、試行履歴、公開のみ継続の選択を永続保存しない。

`check()`の3状態契約は維持。表示用の`display(pubkey, viewer)`はshow/hold/muted、`displayReady()`は本文領域の表示可否を返す。未確認をfalseに変換しない。未ログインを明示したviewer=nullは従来の公開表示、別アカウントの古いStore状態はhold。`retry()`、`continuePublic()`、`failure()`が簡潔な回復UIを支える。

### 未確認・エラー時の画面

初回のミュート未確認／非公開復号待ちは投稿カードをマウントしない。進捗メッセージ・専用バナーは出さず、ミュート待ちが理由の「投稿がありません」も抑止する。TL・inbox受信と保存は続く。

取得不完全・承認拒否・非対応・timeout等の失敗時だけ、既存notice/panel-actionsのスタイルで理由と再試行を表示する。非公開の確認に失敗した場合は「公開ミュートだけで表示」、取得不完全なら「確認できたミュートだけで表示」を明示操作として提供する。既に確認済みのprivate pも失わず適用する。継続後も再試行でき、未知の対象を非ミュート確認済みとは記録しない。新しい原本では必要に応じて再度保留する。

### 表示経路と責務

| ファイル | 第2段階の責務 |
| --- | --- |
| src/mute/store.ts | 自動復号、セッション内キャッシュ、show/hold/muted、失敗回復、世代管理 |
| src/mute/context.tsx | MuteContext・useMuteDisplay・MuteGate・案内表示・失敗UI。唯一の判定元はMuteStore |
| src/main.tsx / App.tsx | 自動復号の有効化、認証方式を含むconfigure、Context供給、Storeの表示投影接続、空状態抑止、既存モーダル連携 |
| src/timeline/store.ts | ホーム・inboxの表示配列と保留件数へ独立のp条件をAND。原本・seen・親証拠・保存対象を削除しない |
| src/components/PostCard.tsx | 本体コンポーネントをゲートの内側へ分離。本文解析・著者prefetch・記事・Poll・フッターのマウント前に保護 |
| src/components/QuotePreview.tsx | ID取得・検証後、実pubkeyでゲート。タイトル・日時・本文・子参照の描画を内側コンポーネントへ分離 |
| src/components/PostFooter.tsx / ReactionAction.tsx | Repost元が未解決／hold／mutedなら元対象への操作を出さない。ラッパーの🎭は維持。選択UIの遅延callbackでも最新の実対象著者を再確認 |
| src/components/Composer.tsx | 返信・引用の対象プレビューをゲートし、ミュート対象への送信操作を抑止。下書き・CW・モード解除は維持 |
| src/components/PostBody.tsx / src/media/context.ts | メディア操作へ実著者を渡し、開いているメディアも状態変更時にゲート |
| src/components/UserPage.tsx | プロフィールは閲覧可。「ミュート中」を小型表示し投稿欄を保護。解除ボタンは未実装 |

外側の著者がミュートならホーム／inboxのカードは非表示。外側が非ミュートなら本文は維持し、Quote/Reference/Repostのミュート元だけ「ミュート中のユーザーの投稿です」に置換する。未検証authorヒントは使用しない。Reactionはkind:7自身のpubkeyを使い、対象投稿の著者と混同しない。自分宛てにReactionを追加していない。

詳細・Reference一覧・Reply参照・イベント単独ページもPostCardの同じ入口を通る。ミュート判明前の参照ID取得は必要な場合に行うが、判明後はPostBody/ArticleBody/記事タイトル/メディア/絵文字画像/Poll/子参照をマウントしない。未対応kindも同じゲートを通る。CWはその内側で独立して動作し、ミュートをCWの「内容を表示」で解除できない。

既に開いているPoll結果・メディアは同じゲートで保護する。Zap操作中に対象著者の状態が変わった場合は既存close処理を呼ぶ。署名・送信・請求書検証ロジック自体は変更しない。

ホームの表示投影更新には既存Appのアンカー保持を利用し、先頭へスクロールしない。保留イベントは保留のまま。新しいリストで対象が外れれば保持済み原本から再表示できる。プロフィール／ユーザーアイコンの一括取得、定期ポーリング、新しいREQ・購読は追加しない。

### 第2段階の検証と未確認事項

`tests/mute-display.test.ts`：自動復号・キャッシュ・同一暗号文再利用・read変更・離脱復帰・拒否/timeout/遅延/provider変更・明示継続/再試行・3状態・ゲスト・本文解析前の非マウント・全対応kind/未知kind/CW・TL/inbox/Reaction/保留/復元を検証する。第1段階のローカルWebSocket／模擬Signer試験も維持する。

`tests/mute-display.html`／`mute-display-ui.tsx`：実App/PostCard/QuotePreview/EventRepositoryを使い、署名済みローカルfixture、模擬Signerで自動復号1回、進捗なしの待機、内側保護と操作抑止、詳細・Reference一覧・note単独・ユーザーページ、inbox・新着件数、原本保持を確認。320/375/1280px×通常/こたつの6組でPASS。320pxで承認拒否→明示公開のみ継続→明示再試行→非公開再適用もPASS。保護前の子参照取得が0であることを確認した。

実NIP-07拡張・配信中NossKey・実機iPhone Safari/PWAでの自動承認、バックグラウンド復帰、フォーカス／スクロールの最終確認は未実施。公開リレーへの投稿、実アカウントの署名、ミュートリスト変更は実施していない。

第3段階に残すのは設定のミュート一覧と解除UI、安全な原本更新・署名・公開。今回もミュート追加、e/t/word、左スワイプ、旧30000移行は未実装。

第2段階最終検証：npm test 741件成功（第2段階の自動復号・表示保護9件を追加）、npm run build成功、git diff --check成功。既存のZap動的import／500kB超チャンク警告のみ残る。

## 第3段階：一覧・安全な解除（2026-12-03）

開始時feature/nip51-mute、HEAD d171e88、作業ツリーはクリーン。mainには触れない。

### 表示・一覧

`check()`のtrue/false/undefinedと取得完全性は維持する。`display()`はtrueだけmuted、それ以外show。displayReady、警告パネル、公開のみ継続、バックグラウンド再試行ボタンを撤去した。自動復号・同一セッションの成功キャッシュ・拒否後の自動再試行抑止は維持する。未知の投稿は表示され、後から確認できたミュートだけ非表示になる。保持済み投稿・保留・CW・通常フィルターは維持する。

設定トップはリレー→フォロー→ミュート。`MuteList`は既存ProfileUserと設定パネル・ボタンテーマを利用し、公開p→復号済みprivate pの初出順で重複排除、15件ずつ表示する。プロフィール取得は表示ページだけ。既存ユーザールーターへ移動し、戻ると一覧ページとスクロールを復元する。アカウント変更時は分離する。取得未完了を内部的に空の確定リストにはしないが、確認できた0件の画面文言は「ミュート中のユーザーはいません」とする。通常画面に取得・復号の警告や進捗は出さない。

ユーザーページはプロフィールを表示し、確認済みミュートの本文だけ保護する。共通の小型解除ボタンを一覧にも使う。成功後は同じ画面・スクロールを維持し、既存原本から投稿を再表示する。エラーは明示解除を行った画面だけに出す。

### 更新トランザクション

`MuteUpdateController`が処理を集約する。アカウントの既存書き込みロックとMuteStoreの更新リースを取得し、owner・Signer・read/write構成を固定する。既存有限query（各回8秒）と署名検証を使い、取得済みmodern原本と保持原本のcreated_at最大／同時刻ID最小を比較する。部分応答・timeoutでも有効な保持原本があれば進行できる。空の基準版や旧30000だけでは停止する。版同士をunionしない。

公開・非公開の対象pを全重複分削除し、それ以外の配列・追加値・順序を維持する。privateは必ず確認し、失敗・未対応では停止する。private未変更なら暗号文をそのまま保持、変更時だけ残り配列（空なら[]）を自己NIP-44暗号化する。旧NIP-04も変更時だけ移行する。非公開キーを公開タグへ移さない。

署名前と署名後に基準版を再取得し、競合時は自動解消せず停止する。created_atは現在時刻と基準版+1の大きい方、既存未来時刻上限内。署名結果の原本ID・署名・owner・kind・時刻・期限・容量に加え、要求したcontent/tagsとの完全一致を検証する。eventPublisherには10000だけ追加した。

writeリレーの肯定的OKが1件以上で成功。全拒否・timeoutでは状態を解除済みにしない。失敗した署名原本をメモリ保持し、次の明示操作で新版を確認して同じIDを再送する。新版があれば古い原本は再送しない。既に同じ署名原本が取得できた場合も再署名しない。

### 保存・中断・制約

成功した署名原本と暗号文だけを従来のアカウント別DBへ直列保存する。private平文は永続保存しない。保存失敗でも公開成功を巻き戻さず、その操作画面で端末保存失敗を案内する。更新後の古いネットワーク原本で新版を巻き戻さない。アカウント・認証方式・read/write構成変更、pagehideで処理と再試行原本を破棄し、承認の遅延結果を適用しない。取り消せない承認が残っている間は書き込みロックを維持する。

Nostrには原子的CASがない。最後の再確認以後の他端末更新や、未応答リレーだけにある新版との競合は完全には排除できない。OKは全リレー同期の保証でもない。ミュート追加、e/t/word表示判定、旧30000書き込み・移行は対象外。通常TL90+10、inbox100候補、Reaction100、参照キュー・保存上限は変更していない。

### 検証

`mute-update.test.ts`は公開/非公開/混在・重複・タグ保持・暗号文保持・NIP-04変更時移行・暗号化非対応・署名拒否・競合・同一ID再試行・保存失敗・アカウント遅延を検証。`mute-network.test.ts`はローカルWebSocketで部分応答、OK拒否→同一IDでOK受理、Publisherのkind制限を検証する。既存の表示・自動復号試験も現行方針へ更新する。

`mute-list.html`は実App・模擬Signerで15件ページ、限定プロフィール取得、一覧→ユーザーページ→戻る、失敗・再送・解除後投稿復帰を検証する。実NIP-07/NossKey承認、iPhone Safari/PWAは未確認。実アカウントの署名・公開や公開リレーへのテスト投稿は実施しない。

第3段階最終検証：npm test 750件成功、npm run build成功、git diff --check成功。一覧UIは320/375/1280px×通常/こたつの6条件すべてPASS。DOM実測で小型ボタンの幅・高さ32px以上・行内収まり・既存shadow、キーボードフォーカスを確認した。320pxの既存表示試験でも内側保護・詳細/単独ページ・保持原本、承認拒否時の通常表示と警告撤去をPASS。ビルドは既存のZap動的importと大容量チャンクの警告のみ。
