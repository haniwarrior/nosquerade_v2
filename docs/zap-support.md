# Zap対応 第1〜第4段階

## 範囲

第1段階はkind:0のlud16表示・編集です。JSON原本・lud06・未知のキー・tagsを保持する既存の差分編集を利用します。
第2段階はNIP-57対応判定と非操作の⚡表示です。以下の第2段階の説明はその時点の記録です。第3段階では後述の署名・請求書取得・外部ウォレット引き渡し、第4段階ではレシート確認と証拠の復元を追加しています。公開サービスへのテスト請求書発行・送金は行っていません。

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

第3段階当初は、設定トップの投稿関連グループでデフォルトリアクションの直下に2項目と保存ボタンを追加しました（後述の自動保存対応で保存ボタンを撤去）。初期値21／1000 sats。公開鍵別Preferencesに保存し、保存失敗時は現在値を維持します。各値は1〜100,000,000 satsの整数のみ。入力文字列の小数・指数表記・空白・符号・巨大数を拒否し、保存済みの不正設定は自動補正して送金せず、再設定を要求します。

短押しは現在設定の額、500ms長押し／Shift+Enterは任意額入力。対象イベントと検証済み対応情報を操作開始時にコピーして固定します。警告は設定額より大きい場合だけで、同額なら表示しません。警告には金額と共有プロフィールキャッシュのdisplay_name／displayName優先の名前（なければname／label／短縮npub）、外部ウォレットで最終確認する旨を表示します。続行前の取消では署名もcallbackも行いません。

### 再確認と署名

現在のreadリレーと安全な既存ヒントから、受取人のkind:0を新たに有限取得します。全体の完了・ID／署名／kind／著者／期限を確認できなければ停止します。プロフィール未登録、endpoint変更、nostrPubkey変更は停止し、投稿の再表示・再確認を求めます。callbackは同じHTTPS初期エンドポイントの最新検証済み応答から取得します。callback自体は取得ごとに変わるサービスがあるため、文字列の不変性を要求しません。HTTPS・認証情報・ローカル宛先などの安全性検査は維持します。LNURL初期GETはHTTPキャッシュをバイパスしますが、既存の同時2件／待機32件・5秒・64KiB上限は共有します。送金額は整数sats×1000で安全にmillisatsへ変換し、最新min/max範囲を署名前に検査します。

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

第3段階当初は50件・256KiB・最大7日を請求書期限で短縮していましたが、第4段階で短縮を廃止しました。現在は支払期限と独立した最大7日を、アカウント初期化と記録更新時に検査します。期限切れのlocalStorageレコードは次のアクセス時に整理します。秘密鍵・ウォレット接続情報・残高は保存しません。第4段階では保存内容自体を信用せず、9735と署名・hash・amount・受取人等を再検証する必要があります。

### 第3段階の検証と制約

- 模擬Signer（NIP-07／NossKeyの同じ共通経路）・モックHTTP・ローカル生成の署名済みBOLT11のみで検証。公開Lightningサービスへのテスト請求書発行・実送金は行っていません。
- 設定／アカウント分離／警告1000・1001／取消／鮮度確認／受取先変更／金額範囲／署名拒否／CORS／タイムアウト／中止／履歴上限／重複防止／明示的な複数回Zap／BOLT11改変拒否を自動テスト。
- Safari 1025px・320pxの両方で短押し・長押し・Shift+Enter・警告取消・モック請求書検証・フォーカス復元・通常／こたつ・横はみ出しなしを確認。詳細モーダルとの重なり、Zapだけ終了後の詳細ヘッダー位置・スクロール固定・操作元フォーカスも確認。
- iPhone実機の外部ウォレット起動、Safari PWAのOS連携、NIP-07／NossKeyの実署名、公開サービスのCORSは未確認です。ウォレットURIの実起動はテストしていません。
- 第3段階時点ではkind:9735取得・レシート確認・Zap済み着色は対象外でした（第4段階で後述の対応を追加）。NIP-47、WebLN、アプリ内送金は引き続き対象外です。

参照：[NIP-57 Appendix A/B/E/F](https://github.com/nostr-protocol/nips/blob/master/57.md)、[BOLT11](https://github.com/lightning/bolts/blob/master/11-payment-encoding.md)、[bitcoinjs/bolt11](https://github.com/bitcoinjs/bolt11)。

最終確認：`npm test` 458件成功、`npm run build`成功（既存の大きいメインチャンク警告あり）、`git diff --check`成功。旧版・Wayne's Noteは変更せず、作業ブランチはfeature/zap-supportのままです。commit・push・mergeは行っていません。


## 第3段階の送信エラー調査・修正

### Coinos：原因確認済み

利用者が指定したCoinosアドレスの`/.well-known/lnurlp/{user}`を2回GETして比較しました。初期エンドポイントは同じで、応答の差分はcallbackのみでした。callbackは`https://coinos.io/api/lnurl/{UUID}`形式で取得ごとにUUIDが変わり、nostrPubkey、allowsNostr、metadata、金額範囲などは同じでした。これを送金先変更と扱う完全一致チェックが、署名前の停止原因です。

同じ受取人の検証済みkind:0・同じHTTPS初期エンドポイント・同じ有効なnostrPubkeyを引き続き要求し、その初期応答が指定する最新callbackを利用するよう`checkedZapRefresh`へ整理しました。初期応答全体の既存検証を再利用し、安全でないcallbackは拒否します。別ホストへのcallbackもLNURLの委譲として扱いますが、HTTPS・公開DNS等の制限は変えません。endpoint／nostrPubkeyが変わった場合には、値そのものを出さず不一致フィールド名をエラーに表示します。

実際にGETしたCoinos応答2件を修正後の純粋な検証関数へ渡し、両方の妥当性・callbackのみの変更・最新callbackの選択を確認しました。実サービスのcallbackは呼んでいないため、Coinosの請求書取得・Wallet of Satoshiでの支払いの実成功は未確認です。

### Primal：停止条件確認済み、根本原因は未確定

エラーは`verifyInvoice`のpurpose_commit_hash比較から発生します。BOLT11 decodeと再構築、mainnet、金額、payment hashの形式等を通過した後、送った9734のJSONのUTF-8 SHA-256と請求書のhが異なる場合に停止します。このエラーで停止した処理では、その後の期限検査までは到達していないため、エラーメッセージだけから期限が有効だったとは判断しません。

NIP-57は9734のJSON自体をdescriptionとし、LNURL metadataを追加しない仕様です。BOLT11のhは対応するdescriptionのSHA-256です。このルールと既存の照合方法は一致します。bitcoinjs/bolt11はhをpurpose_commit_hashとして16進文字列に復号し、ローカル署名済み請求書でその対応を確認しました。指定Primalアドレスの初期情報GETは成功しましたが、それだけでは失敗した請求書と送信JSONの組を確認できません。

調査中に既存の公開Primalレシート3件も有限の単発REQで読み取り、イベントと含まれる9734の署名を検証しました。ただし、レシート内descriptionは元のcallback送信バイト列を保証する証拠ではなく、利用者が失敗したリクエストでもありません。これらを根拠に実サービスのハッシュ生成方法を断定したり、受理条件を変更したりしていません。この調査用読み取りはアプリ機能に追加していません。

キー順・空白・エスケープ・URIエンコード・metadata付加などのどれが実際の不一致原因かは、失敗した実データなしでは確定できません。推測によるキー並び替えや、複数のハッシュ候補のどれかが合えば受理する処理は追加していません。

### 安全な追加診断

callback用に署名済みイベントをスナップショット化し、実際のURLのnostrパラメーターをURL APIで1回復号したJSON文字列を照合に使います。検証対象イベントとの一致も確認し、通信待ち中の参照元オブジェクト変更や別JSONの取り違えを防ぎます。通常の送信JSON・署名・タグ順は変更しません。

ハッシュ不一致時だけ、エラー画面の「Zap検証情報」に選択・コピー可能な読み取り専用欄を表示します。出力は以下だけです。

- エラーコードと使用したハッシュルール
- 送信JSONのSHA-256、請求書のdescription hash
- UTF-8バイト数と既知のJSONフィールド名の順序（未知フィールドは`<other>`）
- URIエンコードJSON、LNURL metadata単体、metadata＋JSONのハッシュに一致するかの真偽値

これら代替ハッシュは診断専用で、真の場合でも請求書は拒否します。本文・公開鍵の値・署名・callback URL・署名済みJSON・請求書本体は出力せず、通常時のログや通信も増やしません。閉じる／アカウント変更で診断を破棄し、自動リトライは行いません。

Primalの追加調査には、次回ユーザー自身が行った操作で失敗した際の「Zap検証情報」が必要です。そこで原因が確定しなければ、元のJSONとBOLT11、またはサービス側のハッシュ生成処理の確認が必要になります。現時点ではPrimalを修正済みと扱いません。

### 回帰検証・未確認事項

動的callbackの採用、endpoint／サーバー公開鍵変更の拒否、危険なcallback拒否、最新金額範囲、URLエンコードの往復、送信JSONスナップショット、ハッシュ不一致の安全な診断、URI／metadataハッシュを受理しないこと、診断中のウォレットリンク非表示をモックで検証しました。金額・network・署名・期限・対象・受取人・二重発行防止の既存テストも維持します。

実サービスの初期GET以外に、請求書発行callback・外部ウォレット起動・送金は実施していません。Safari用UIテストにも動的callbackと診断ケースを追加しましたが、今回はブラウザー操作ツールが`Sky Computer Use native pipe startup failed`で接続できず、更新後のSafari／iPhone PWA表示の再検証は未実施です。モックのコンポーネント描画テストで診断欄と無効請求書の引き渡し拒否を確認しています。

今回の最終確認：`npm test` 462件成功、`npm run build`成功（チャンクサイズ警告あり）、`git diff --check`成功。実サービスcallback・送金、commit・push・mergeは実施していません。


## 第4段階：有効なZapレシート確認と金色表示

### 調査結果と共通化

既存ZapControllerは共有Signerで署名し、支払前に検証済みBOLT11を記録します。問題だったのは、履歴のdeadlineをinvoice.expiresAtへ短縮していたことと、終了・復帰時にレシートを調べる仕組みがなかったことです。

`src/zap/history.ts`に既存の記録形式・保持処理を共通化し、Controllerと新しいZapReceiptStoreの双方が同じ履歴を更新します。現在の未コミットのCoinos動的callback修正とPrimal用の安全なハッシュ診断は保持しました。Primal用の例外・別候補ハッシュによる受理はありません。

### 検証方式

`src/zap/receipt.ts`は通常の`verifiedEvent`／公式crypto verifierと共通のBOLT11デコーダーを利用します。

- 保存した9734のkind・ID・署名・本人公開鍵・空content・タグを再検証し、対象ID／kind、受取人、millisats、lnurl、relaysを履歴と照合します。重要タグの重複・不完全形式を拒否します。
- 新しい記録にはcallbackへ渡す元のJSON文字列も保存します。古い記録は保存オブジェクトのJSON表現を使い、同じ検証を通過した場合のみ利用します。元JSONの表現を失ってハッシュが一致しない場合、別候補を推測して受理しません。
- 9735のkind・ID・署名・サイズ・時刻・期限と、記録したnostrPubkeyによる発行を確認します。現在のプロフィールやLNURL公開鍵へ読み替えず、当時の記録を用います。
- p/eをそれぞれ1件要求し、任意のP・k・amount・lnurl・relaysにも矛盾がないことを確認します。description／bolt11／preimageなどの重要タグの重複を拒否します。
- descriptionは既存のJSONオブジェクト検査でトップレベルの重複キーも拒否します。解析された9734は、保存イベントのIDだけでなく公開鍵・時刻・kind・content・tags・署名の全値と一致させます。オブジェクトのキー順や空白はイベントの同一性には用いません。
- description原文のUTF-8 SHA-256を請求書のhと比較します。再シリアライズした文字列やmetadataは代用しません。保存した元JSONとその請求書のハッシュも照合します。保存オブジェクトとdescriptionのキー順が異なっていても、保存した送信原文・署名済みイベント・請求書が整合するケースだけ受理します。
- 保存済みBOLT11とレシートのBOLT11は同じ文字列を要求します。Bech32仕様の全体大文字／小文字の違いだけを許容し、混在はデコーダーが拒否します。payment hashだけが一致する別の請求書は受理しません。
- Bitcoin mainnet、金額、署名、payment hash／payment secret／description hash、必須フィールド、異常な重複、未知の必須featureを共通検証します。第4段階でBOLT11の必須payment_secretと、nがある場合のlow-S条件を明示検査に加え、既存のテスト請求書も更新しました。
- preimageは任意ですが、存在する場合は64桁のhexとSHA-256(preimage)一致を必須にします。

NIP-57の信頼モデルは「当時記録したLNURLサービスの鍵が支払いを表明した」ことです。サービスの虚偽を排除する第三者向けの完全な支払証明ではありません。また、過去のLNURL初期応答の鍵とドメインとの対応自体は署名された証拠ではなく、HTTPS取得時のアプリ内スナップショットに依存します。ローカルストレージ内の任意のpaidフラグは使用せず、保存した署名・請求書・レシートを毎回検証しますが、アプリ実行環境とその記録全体を攻撃者が一貫して書き換える脅威まで証明できる仕組みではありません。

### 履歴の保持と復元

- 50件・256KiB・作成から最大7日。支払用BOLT11のexpiresAtは別の値のままで、期限切れの請求書をウォレットへ渡すことは引き続き禁止します。
- 旧形式のdeadlineが請求書期限だった場合も、元記録のcreatedAtから7日へ移行します。既に旧版で削除された履歴は復元できません。
- 保存素材は元9734、送信JSON、受取先・サービス公開鍵・リレー、検証済み請求書、確認した9735本体とIDです。paid:trueのような真偽値は状態判定に使いません。
- 起動／アカウント復元時、履歴の形式・アカウント・保持期限と暗号学的な整合性を検証します。保存済みレシートも再検証してからメモリ上の「有効なレシート確認済み」索引を作ります。
- 新しいレシートを保存できなければ新たな金色表示にしません。保存失敗を自動ループで再試行せず、次の明確な復帰契機まで待ちます。
- 確認済みの証拠を未確認の試行より優先して保持します。上限内に新しい試行を保存できなければ、過去の証拠を削除して請求書を発行するのではなく、callback前に停止します。期限切れの証拠は削除し、金色表示も終了します。
- 同じrequest IDへの後続のコピー・ウォレット操作更新でレシートを消さないようマージします。非同期復元中に履歴が更新された場合も、古いスナップショットで上書きしないよう再読込します。別タブとの更新はstorageイベントで再検証しますが、localStorageはトランザクションDBではないため、複数タブによる完全に同時の書込みを原子的に保証するものではありません。

### 取得・ライフサイクル

mainの既存pageshow／pagehide／visibilitychangeから単一Storeへ通知します。隠れたときは中止、表示復帰時は復元と1回の有限照会を行います。重複するpageshowとvisibilitychangeはactive状態でまとめ、同時確認は1つだけです。アカウント・認証方式・readリレー変更では古い要求を中止します。bfcache復帰では既存の通信クライアント再作成後に照会します。通常タイムラインの購読はレシート確認のために再構築しません。

問い合わせは`src/nostr/zapReceipts.ts`で既存rx-nostrプールを利用し、以下に制限します。

- 1回最大4リレー。元9734に保存した安全なWSSリレーと現在のreadリレーを併用し、一時宛先は最大2件。既存の共有一時ヒント枠（累計8宛先）を使い、設定へ追加しません。
- kinds:[9735]、記録した発行元authors、対象#e、受取人#p、開始時刻からのsinceをまとめます。Pがない正当なレシートを除外しないため、#Pは要求条件にしません。
- 1リレー最大2 REQ、1 REQ最大25イベント・64KiB、合計最大100イベント・512KiB。待機は各REQ 4秒／全体10秒です。
- 既存NIP-11キャッシュのmax_subscriptions／max_message_length／max_limit／max_subid_lengthを参照し、フォロー購読・受信ストリーム・既存の個別取得枠を優先します。余裕がないリレーでは照会を省略して未確認を維持します。
- EOSE・CLOSED・タイムアウト・中止で購読を解除し、同一レシートIDを重複排除します。接続管理・一時ソケット解放は既存rx-nostrの機構を使います。
- 制限内で全リレーや全対象を確認できなければcomplete:falseとし、未確認を未払いと断定しません。次の復帰時にはリレー候補と未確認対象の順番をずらし、同じ先頭だけを調べ続けないようにします。

ポーリング・常時レシート購読・自動請求書再発行・自動送金はありません。署名途中やcallback結果が不確実で検証済み請求書が残らなかった履歴は、レシートだけで支払確認することはできないため金色にしません。

### 表示

ZapReceiptContextを通して同じ元投稿IDとkindの状態を共有します。通常投稿・取得済みRepost元・詳細・ユーザーページは同じ索引を参照し、Quoteは外側の投稿です。アカウントをまたいで共有しません。1件の有効なレシートがあれば金色とし、新しい未確認・失敗Zapで過去の確認を取り消しません。

既存のdata-stateにconfirmedを追加し、通常は淡いゴールド、こたつは明るいクリームゴールドの共通トークンを使います。幅・高さ・グリッド・右端🎭との余白は変更しません。アクセシブルネームは「Zap済み・追加でZapする」、状態説明は「有効なZapレシートを確認済み」です。追加Zapの操作は引き続き有効です。

### 検証と未確認事項

自動テストは模擬Signer・署名済みモック9734/9735・ローカルWebSocketとHTTPだけで行います。Primalのdescription hash不一致は拒否を維持し、Coinosの動的callback対応も既存回帰テストで維持します。

Safari用に`tests/zap-receipt-ui.html`と320pxの`tests/zap-receipt-narrow.html`を追加しました。金色になる条件、テーマ、同一投稿の共有、追加失敗後の保持、詳細・ユーザーページ・永続復元をモックで確認できるページです。ただし今回はSafari操作ツールが`Sky Computer Use native pipe startup failed`となり、1025px／320pxの実ブラウザー検証を実施できませんでした。CSSとReactの状態バインディングは静的描画テストで確認していますが、ブラウザー表示やiPhone実機の確認に置き換えるものではありません。

iPhone Safari／PWAでの外部ウォレット復帰・アドレスバー・bfcacheの実挙動、実NIP-07／NossKey署名、実サービスのレシート配信遅延は未確認です。公開サービスへの請求書発行・実送金・新しい本番Zap操作は行っていません。

第4段階の最終確認：`npm test`は488件すべて成功（失敗・スキップなし）、`npm run build`成功、`git diff --check`成功。ビルドには既存の500kB超チャンク警告があります。ブランチは`feature/zap-support`を維持し、commit・push・mergeは行っていません。

## betoneto@nokakoi.comの必須フィールドエラー調査（2026-11-12）

現在のmain・クリーンな作業ツリーから調査。実サービスへ行ったのは`https://nokakoi.com/.well-known/lnurlp/betoneto`の初期GETのみで、請求書callback・署名・送金は実施していない。

取得した初期応答：

- callback：`https://names.coinos.io/lnurlp/betoneto/cb?domain=coinos.io`
- `allowsNostr: true`
- `nostrPubkey: e0c0ab7eb126bd4bd7168219c3dd195eb5ad92b7d7807ed2dda57f69c7c5d20d`
- min/maxSendable：1000／500000000 millisats（1〜500000 sats）
- metadata：text/plain「Paying betoneto@coinos.io」、text/identifier「betoneto@coinos.io」
- commentAllowed：200

既存`zapResponse`で受理される形式・公開鍵であることをモック回帰テストでも確認。外部ドメインの安全なHTTPS callbackは元から許可されている。初期応答の別アドレス表記は観測事実であり、請求書エラーの原因と断定しない。

### callback構築

`src/zap/payment.ts`の`callbackUrl`はすでに`new URL()`と`searchParams.set()`を使用し、既存のdomainクエリを保持してamount／nostr／lnurlを1回エンコードして設定する。既存の同名送信パラメーターのみ置換する。`?`を無条件連結する実装ではない。実際のcallback構造を入力し、domain保持・3パラメーターの内容・模擬callback1回だけを検証した。Coinosの動的callback再確認は変更していない。

### エラーの正確な経路

`invoiceRequest` → `verifyInvoice` → `verifyDescriptionInvoice`内の`one(name)`が、デコード済みtags中の対象フィールド数が1でない場合に「請求書の必須フィールドが不正です。」を投げる。呼出順はpayment_secret（s）、payment_hash（p）、purpose_commit_hash（h）。その前にdecodeとencodeによる形式・署名・金額の検査がある。payment_hash欠落などはライブラリ側で先に別エラーとなる場合もある。

この日本語エラーは「欠落または重複」の件数チェックであり、secretの値形式が不正な場合の「請求書のpayment secretが不正です。」や、description hashの値不一致とは別経路。Controllerがcallbackフェーズの例外へ「請求書が発行されている可能性があります。自動再試行はしません。」を付加する。

使用中のbitcoinjs/bolt11 1.4.2はタグコード16をpayment_secretへマッピングし、デコード後も配列内のタグを保持する。模擬署名請求書でsの正常な認識、s欠落・hの代わりに通常descriptionだけがあるケース・s/p/hの重複について同じエラーを再現した。一般的なタグ名の解釈違いは再現しなかった。

### 仕様と結論

- [LUD-06](https://github.com/lnurl/luds/blob/luds/06.md)は`<callback><?|&>amount=...`を規定する。既存URL APIの利用はこれに対応している。
- [BOLT11 Tagged Fields Requirements](https://github.com/lightning/bolts/blob/master/11-payment-encoding.md#tagged-fields)はwriter/reader双方でpとsを各1件要求し、readerは有効なsがなければ失敗とする。第4段階で追加したpayment_secret必須チェックを削除する根拠は確認できない。
- [NIP-57 Protocol flow](https://github.com/nostr-protocol/nips/blob/master/57.md#protocol-flow)はZap要求そのものをdescriptionとしたdescription hash請求書を要求するため、Zapでhの代わりに通常のdだけを受理する変更も行わない。

失敗時の実BOLT11（callback応答のpr）が未提供のため、この受取先で具体的にどのタグが欠落／重複したかは未確定。payment_secret欠落を断定していない。請求書callbackを禁止された範囲で新規発行せず、受理条件・本番コードは一切変更しない。特定に必要な最小情報は、失敗時に既に発行されたprの原文1件（新規発行不要）。オフラインでタグ数・デコード結果と検証経路を確認できる。公開する場合は請求書に金額・宛先ノード・payment hashなどが含まれる点に注意する。

Wallet of Satoshi／Coinosの実請求書や支払成功は今回再検証していない。Primalのハッシュ不一致拒否、署名・金額・description hash・期限などの検証は維持し、公開サービスへの自動テストは追加していない。

今回の検証結果：`npm test` 491件すべて成功（失敗・スキップなし）、`npm run build`成功（既存のチャンクサイズ警告あり）、`git diff --check`成功。変更は本調査記録と`tests/zap-payment.test.ts`のみ。mainを維持し、commit・push・mergeなし。

## Zap額設定の自動保存・入力時ズーム対策（2026-11-12）

Zap設定欄は14pxのラベルのfontを継承していた。リレーURL・画像アップロード先／返信フィルターのselect・プロフィール編集にも小さい継承値があり、共通の`--font-input-size`を既存フォームのfont指定へ追加した。タッチ入力がある端末（any-pointer:coarse）、または600px以下で`max(16px,1em)`とし、それ以外は従来の1emを維持する。投稿textareaは元から通常16pxだが同じ最低サイズ指定を共有し、Zapモーダルの金額入力・請求書／診断のreadonly textareaにも適用する。range／checkbox／fileには文字入力によるズームを想定せず、寸法変更はしていない。絵文字ピッカーのShadow DOM検索欄はライブラリ既定が1rem（root既定16px）であり、変更していない。viewportによるズーム禁止・transformによる見かけの縮小は追加していない。

設定UIの独立した保存ボタンを撤去。blurまたはIME変換中でないEnterで、既存sats検証を通った値だけを既存`ZapController.saveSettings`と同期Preferences APIへ渡す。保存時の最新snapshotに1項目だけをマージし、同じ有効値の再確定は書込みを省略する。同期保存なので完了順序の異なる非同期ジョブや保存キューは追加しない。既存の保存失敗処理は有効なsnapshotと保存値を維持し、エラーを表示する。新しい署名・LNURLアクセスはない。

各欄の下書きは別々に保持し、別欄の設定保存ではリセットしない。不正値は入力欄に残してエラーを表示し、勝手な補正・保存をしない。保存失敗後も再編集・再確定できる。アカウント単位のkeyで入力欄を再作成し、古いアカウントのblurはowner照合で拒否する。ログアウト・離脱時にcleanupで未確定値を保存する処理は設けない。通常の画面操作でblurした有効値はその場で同期保存されるが、blurしないまま画面が破棄された入力途中の値は未保存として破棄する。

`tests/zap-settings.test.ts`で独立更新・重複抑止・不正値・保存失敗・再編集・復元・アカウント分離・保存ボタン撤去・CSS／viewportを検証。`tests/zap-settings-ui.html?run=1`と`tests/zap-settings-narrow.html`は全通信なし・模擬PreferencesのSafari用ページで、1025px／320pxともPASSを確認した。Enter後blurの1回保存、他欄下書き保持、通常／こたつ、320pxで全テスト用フォーム要素のcomputed font-sizeが16px以上、横はみ出しなしを確認。iPhone Safari/PWA実機の自動ズームとキーボード表示は未確認であり、デスクトップSafariの結果で実機解消を断言しない。

今回の最終確認：`npm test` 497件すべて成功、`npm run build`成功（既存のチャンクサイズ警告あり）、`git diff --check`成功。前回のLightningアドレス調査に関する未コミット差分は保持した。今回の保存処理変更は設定UIのみで、Zapの送信・署名・請求書検証・レシート処理は変更していない。ブランチはmainを維持し、commit・push・mergeなし。
