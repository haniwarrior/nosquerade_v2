# Zap対応 第1〜第3段階

## 範囲

第1段階はkind:0のlud16表示・編集です。JSON原本・lud06・未知のキー・tagsを保持する既存の差分編集を利用します。
第2段階はNIP-57対応判定と非操作の⚡表示です。以下の第2段階の説明はその時点の記録です。第3段階では後述の署名・請求書取得・外部ウォレット引き渡しを追加しています。公開サービスへのテスト請求書発行・送金は行っていません。

## 受取先

`src/zap/data.ts`でUI・HTTPから独立して決定します。kind:1、対応範囲内のkind:1111は投稿自身、Quoteは外側の投稿を対象にします。kind:6は既存プレビュー処理が解決した一致する元kind:1だけを使用し、Zap判定のための追加の元投稿取得はしません。未解決時はRepost作者へフォールバックしません。

zapタグがなければ投稿者を利用します。Appendix Gの単一タグ（公開鍵・安全な非空wssリレーヒント・任意の正整数weight）のみを採用します。複数タグ、分配、不完全・不正・曖昧なタグは非表示とし、作者へフォールバックしません。ヒント先は既存のProfileRepositoryの安全性・一時接続枠を使用します。

## プロフィールと応答検証

既存の署名・ID等を検証した共有ProfileRepository／IndexedDBキャッシュを利用します。プロフィールアイコン画像は先読みしません。有効なlud16を優先し、なければbech32 LNURLのlud06をUTF-8で厳密に復号します。lud06は編集対象には追加しません。

HTTPS、認証情報なし、公開DNSホストに限定します。IPリテラル・localhost・ローカル用名前空間・不正URL・フラグメントを拒否します。初期URLにamount/nostr/lnurlパラメータがある場合も拒否します。リダイレクトは禁止し、credentialsを送らず、referrerも送信しません。DNS解決後のIPをブラウザーから完全に検査することはできません。CORS失敗は対応済みと推測せず通信エラーとします。専用プロキシはありません。

初期GETのみを行い、JSON MIME・応答バイト数・JSON構造を検査します。payRequest、allowsNostrが厳密にtrue、64桁小文字16進数かつsecp256k1上で有効なnostrPubkey、安全なHTTPS callback、正の安全な整数min/maxSendable（millisats、max>=min）、text/plainを含むmetadata配列を要求します。任意commentAllowedも非負の安全な整数を検証します。検証済み情報を保持しますがcallbackは呼びません。

## 上限・状態・キャンセル

`ZapRepository`はHTTP同時2件・待機32件、通信5秒、全体／待機20秒、応答64KiBに制限します。既存プロフィール取得のキュー・接続制限も維持します。同一公開鍵＋エンドポイントの通信をまとめ、参照者がいなくなれば中止します。アドレス変更後は別キーとなり、古い結果を再利用しません。

LRUは256件かつ256KiB以内。対応済み5分、非対応1分、通信エラー15秒。キャッシュ期限後の確認は次回の表示等に伴う要求時だけで、ポーリング・無制限再試行はありません。表示中に対応期限が来た場合はアイコンを隠すだけです。プロフィール未取得は未確認、通信／構文エラーはエラー、不正・非対応の応答は非対応として区別します。

既存の共有IntersectionObserverを利用し、画面内・前後1画面程度だけ確認します。画面外・ページ非表示・アンマウントで中止し、ログアウト・アカウント切替・readリレー変更時は共有処理とキャッシュをクリアします。タイムライン購読は変更せず、常時購読を増やしません。

## フッター

共通PostFooterの左にReply／Repost／Quote／Reaction／Zap、広めの空白を挟み右端に🎭を配置します。Zapの領域は非表示でも保持し、他のボタンの幅・位置が変わりません。対応済みだけspanで⚡を表示し、クリック・キーボード操作・hover演出はありません。内側プレビューにはフッターを追加しません。data-stateで標準と対応確認済みを分離し、将来の送金済み状態を追加可能ですが、今回は送金済み判定・着色を作りません。

## 検証

- npm test: 443件成功（既存のローカルBlossom短時間タイムアウトが初回1件失敗したため、変更せず再実行し全件成功）。
- npm run build: 成功。既存の大きいJSチャンクに関する警告あり。
- git diff --check: 成功。
- 新規の純粋関数・HTTPモック／ローカルHTTPテストで、安全性、lud06、zapタグ、受取先、応答検証、重複排除、TTL、LRU容量、キャンセル、タイムアウト、同時数／待機数を確認。
- Safariの通信しないUI検証ページで1025px・320px両方PASS。通常／こたつ、Quote／Repost／1111、詳細モーダル共有、非表示時の固定配置、横はみ出しなしを確認。
- iPhone Safari実機、各LightningサービスのCORS・形式の実対応は未確認。合成データ・デスクトップSafariでの結果を実機検証済みとは扱いません。

## 参照仕様

- [NIP-57](https://github.com/nostr-protocol/nips/blob/master/57.md)（Appendix Gを含む）
- [LUD-06](https://github.com/lnurl/luds/blob/luds/06.md)
- [LUD-16](https://github.com/lnurl/luds/blob/luds/16.md)


## 第3段階：署名・請求書・外部ウォレット

### 現状調査と再利用

`PostFooter`は通常／Quote外側／解決済みRepost元／対応1111／詳細で共通です。内側プレビューには追加しません。既存の`ReactionPress`をそのまま使用し、500ms・移動8px・pointercancel／pointerleave・長押し後のclick抑制・Shift+Enterの操作感を揃えました。第2段階で確認したグリッド・固定枠・右端の🎭との余白は変更しません。

React外の単一`ZapController`をmainで生成し、再レンダリング／StrictModeで署名やcallbackを再実行しません。プロフィールは既存の有限kind:0 query、対応再確認は既存ZapRepositoryの同じ上限付きHTTPキュー、署名はAccountControllerの共通Signerと`signerCall`を利用します。kind:9734用のpublish呼び出しはありません。

### 設定と操作

設定トップの投稿関連グループでデフォルトリアクションの直下に2項目と保存ボタンを追加しました。初期値21／1000 sats。公開鍵別Preferencesに保存し、保存失敗時は現在値を維持します。各値は1〜100,000,000 satsの整数のみ。入力文字列の小数・指数表記・空白・符号・巨大数を拒否し、保存済みの不正設定は自動補正して送金せず、再設定を要求します。

短押しは現在設定の額、500ms長押し／Shift+Enterは任意額入力。対象イベントと検証済み対応情報を操作開始時にコピーして固定します。警告は設定額より大きい場合だけで、同額なら表示しません。警告には金額と共有プロフィールキャッシュのdisplay_name／displayName優先の名前（なければname／label／短縮npub）、外部ウォレットで最終確認する旨を表示します。続行前の取消では署名もcallbackも行いません。

### 再確認と署名

現在のreadリレーと安全な既存ヒントから、受取人のkind:0を新たに有限取得します。全体の完了・ID／署名／kind／著者／期限を確認できなければ停止します。プロフィール未登録、endpoint変更、callback変更、nostrPubkey変更も停止し、投稿の再表示・再確認を求めます。LNURL初期GETはHTTPキャッシュをバイパスしますが、既存の同時2件／待機32件・5秒・64KiB上限は共有します。送金額は整数sats×1000で安全にmillisatsへ変換し、最新min/max範囲を署名前に検査します。

共通の`acquireFollowWrite`署名排他枠を使い、NIP-07／NossKey両方で本人の公開鍵を署名前後に再確認します。kind:9734、時刻、空content、p/e/k/amount/lnurl/relaysを生成し、署名結果が要求と完全一致し、ID・署名が検証できる場合だけ進めます。同一秒の明示的な再Zapが同じIDにならないよう、操作ごとのランダムnonceタグを付けます（PoWを要求するものではありません）。

relaysタグは現在のreadリレーから安全な公開DNSのwssだけを重複排除し、8件・URL合計2048文字以内に制限します。利用できるリレーが0件なら停止します。署名済み9734は通常リレーへ公開せず、callbackのnostrパラメーターにだけ使用します。

### callbackとBOLT11

検証済みHTTPS callbackの既存パラメーターを保持し、URL APIでamount／nostr／lnurlを設定します。重複する予約パラメーターは置換します。URL全長32KiB、8秒タイムアウト、64KiB応答、JSON MIME、リダイレクト拒否、credentialsなし、referrerなし。CORS／HTTP／JSON／サーバーERROR／中止は安全側で停止し、通常LNURL-payへのフォールバックや自動再試行はしません。結果不確実時には請求書発行済みの可能性を表示します。

`bitcoinjs/bolt11` 1.4.2（MIT）を採用しました。BOLT11形式とECDSA復元・検証は独自実装せず、このライブラリのdecodeと再構築検証を利用します。Bitcoin mainnet、指定millisats完全一致、期限、必須payment_hashとpurpose_commit_hash、重複フィールド、不明な必須featureを検査します。description hashは署名済み9734をcallbackへ渡したJSONそのもののSHA-256と一致させ、他の請求書を拒否します。請求書の通常descriptionとの併存も拒否します。

ライブラリは請求書検証時に遅延ロードします。ブラウザー用buffer／stream／events／processの互換パッケージを追加し、Nodeの同名組み込みをブラウザーで外部参照しないようVite aliasを設定しました。processとBufferの不足時だけ互換実装を初期化します。Safariで実際に復号・検証まで実行しました。生成・署名APIはテスト用請求書だけで使用し、本番では受信請求書の検証・再構築に限定します。

依存監査ではbolt11→secp256k1→ellipticに由来するlowが3件報告されます（GHSA-848j-6mx2-7j84、同一の間接依存問題）。この経路に秘密鍵を渡さず、アプリの署名は既存Signerで行います。依存の更新状況は継続確認が必要です。無関係な依存の強制更新は行っていません。

### ウォレット・モーダル・キャンセル

請求書検証後、ユーザーが明示的に［ウォレットで開く］を押した場合のみ標準lightning: URIを使用します。非同期処理後の自動起動はしません。［請求書をコピー］と選択可能な請求書欄も用意し、クリップボード失敗時には手動コピーへ案内します。OSが対応ウォレットを起動できたかはWebから確実に判断できません。QRは追加依存を避け、初期実装には採用していません。期限切れでは起動を停止します。

native dialogを1つ使い、金額入力・警告・処理中・エラー・請求書を同じ画面内で切り替えます。詳細モーダル上に開いても背景の詳細を閉じず、スクロール固定の所有権を尊重します。終了時に元のスクロール状態を復元し、Reactが操作元のdisabledを解除した後のmicrotaskでフォーカスを戻します。Escape・×・背景クリックは保留処理を中止します。

操作中の追加開始は拒否し、署名とcallbackを各1回に限定します。署名中に中止しても、拡張の実際のPromiseが終了するまで共通排他枠を保持します。ページ離脱・アカウント／認証方式／readリレー変更で中止・UI状態破棄。ウォレットから復帰しても再発行しません。同一請求書の表示／コピーと新規発行は分離し、再度のZapには閉じて新たに操作する必要があります。

### 後続照合用記録

公開鍵別Preferencesに、対象ID／kind、受取人、署名済み9734とID、millisats、LNURL endpoint、nostrPubkey、選択リレー、作成時刻と確認期限、検証済み請求書・payment hash・description hash・ノード公開鍵を保存します。callback前に署名済み要求を記録し、記録できなければcallbackを開始しません。取得後はinvoice-issued、ウォレット起動操作はwallet-requested、コピー操作はcopiedとして区別します。いずれもpaidではありません。

50件・256KiB・最大7日（請求書期限が早ければその期限）に制限し、アカウント初期化と記録更新時に期限を検査します。期限切れのlocalStorageレコードは次のアクセス時に整理します。秘密鍵・ウォレット接続情報・残高は保存しません。第4段階では保存内容自体を信用せず、9735と署名・hash・amount・受取人等を再検証する必要があります。

### 第3段階の検証と制約

- 模擬Signer（NIP-07／NossKeyの同じ共通経路）・モックHTTP・ローカル生成の署名済みBOLT11のみで検証。公開Lightningサービスへのテスト請求書発行・実送金は行っていません。
- 設定／アカウント分離／警告1000・1001／取消／鮮度確認／受取先変更／金額範囲／署名拒否／CORS／タイムアウト／中止／履歴上限／重複防止／明示的な複数回Zap／BOLT11改変拒否を自動テスト。
- Safari 1025px・320pxの両方で短押し・長押し・Shift+Enter・警告取消・モック請求書検証・フォーカス復元・通常／こたつ・横はみ出しなしを確認。詳細モーダルとの重なり、Zapだけ終了後の詳細ヘッダー位置・スクロール固定・操作元フォーカスも確認。
- iPhone実機の外部ウォレット起動、Safari PWAのOS連携、NIP-07／NossKeyの実署名、公開サービスのCORSは未確認です。ウォレットURIの実起動はテストしていません。
- kind:9735取得・支払確認・Zap済み着色、NIP-47、WebLN、アプリ内送金は対象外です。

参照：[NIP-57 Appendix A/B/E/F](https://github.com/nostr-protocol/nips/blob/master/57.md)、[BOLT11](https://github.com/lightning/bolts/blob/master/11-payment-encoding.md)、[bitcoinjs/bolt11](https://github.com/bitcoinjs/bolt11)。

最終確認：`npm test` 458件成功、`npm run build`成功（既存の大きいメインチャンク警告あり）、`git diff --check`成功。旧版・Wayne's Noteは変更せず、作業ブランチはfeature/zap-supportのままです。commit・push・mergeは行っていません。
