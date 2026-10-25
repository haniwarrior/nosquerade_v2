# Blossom画像・動画アップロードと設定画面（2026-10-25）

## 参照・仕様

Wayne's Noteは読み取りのみ。参照した現行ソースは `/Users/haniwar/Wayne's Note/src/adapters/blossom.ts`、`src/domain/photos.ts`、`src/application/notebook.ts`の署名・アカウント検証、および `docs/blossom-compatibility-investigation.md`・`docs/blossom-servers.md`。画像ハッシュ、kind24242、署名検証、認証期限、サーバー別エンコード、JPEG0.86/PNG出力、EXIF対応、リソース解放を確認した。Wayne's Noteの枚数上限や自動署名再試行、通信・状態管理は持ち込んでいない。

[BUD-11](https://github.com/hzrd149/blossom/blob/master/buds/11.md)、[BUD-02](https://github.com/hzrd149/blossom/blob/master/buds/02.md)、[BUD-01](https://github.com/hzrd149/blossom/blob/master/buds/01.md)、[NIP-92](https://github.com/nostr-protocol/nips/blob/master/92.md)を公式原文で確認。

### 3サーバーと互換性

| 選択先 | Authorizationの転送形式 |
|---|---|
| https://cdn.nostrcheck.me（初期値） | UTF-8 JSON → Base64url、パディングなし（BUD-11） |
| https://nostr.download | UTF-8 JSON → 通常Base64、パディングあり |
| https://blossom.primal.net | UTF-8 JSON → 通常Base64、パディングあり |

後2件はWayne's Noteの実ログ・公開実装照合記録を根拠にした互換例外。署名イベントの内容・署名・検証は同じ。厳密な固定3オリジンだけを選択肢にし、任意URL入力・自動フォールバック・認証形式の自動変更や再送は行わない。配備先での受理・上限・CORSは今回実測していない。

## 設定

設定トップにはリレー設定・フォローリストの遷移項目と画像設定を表示する。リレー編集・保存・拡張から再選択・kind10002候補確認/明示適用・接続診断は従来の専用画面に表示し、設定トップへ戻れる。`home / settings / follows` の構成を維持する。画像機能追加時に一度統合したリレーUIは、配置・遷移だけ専用画面へ戻した。

AccountContentの公開鍵別draft/preview状態は引き続き画面遷移をまたいで保持する。移動だけではリレー保存・適用・再取得をしない。ログアウト/アカウント切替時の破棄とタイムライン位置復元は既存どおり。

画像設定は同じPreferencesを拡張し、`localStorage['nosquerade:images:'+pubkey]` に `{server,quality}` を自動保存する。読み込み例外・不正な保存値は対応する項目を初期値に戻す。アカウント切替時に読込み直し、別アカウントと混在させない。保存失敗時は現在値を変更せずエラーを表示する。未ログイン時はアカウント設定を操作しない。

| スライダー | 表示 | 長辺 |
|---|---|---|
| 1 | 軽量 | 最大960px |
| 2（初期値） | 標準 | 最大1920px |
| 3 | 高画質 | 最大2560px |
| 4 | オリジナル | ピクセル/ファイル変更なし |

整数step1、選択中の文字・サイズを表示。キューのサーバーと品質は**ファイル選択時**に固定し、処理中の設定変更は次の選択から適用する。

## 画像処理・アップロード

🖼️は複数選択可能なOS標準file inputを開く。空選択は無処理、同じファイルの再選択も可能。選択後は確認画面を挟まず処理する。選択開始後にアカウントが変わった場合は結果を登録しない。

画像枚数の固定上限はない。選択順のforループで1枚ずつprepare→hash→sign→PUT→応答検証→追記を行う。処理中は両フォームの📮と🖼️を無効にし、重複選択・同時送信を防止する。本文編集は可能。オーバーレイを閉じてもControllerのキューは継続する。完了したBlob・ImageBitmap・canvasは解放し、Object URLは作成しない。

対応形式はJPEG/PNG/WebP/GIF/AVIF（実際のデコード可否はブラウザー依存）。1枚32MiB、4000万画素まで。新しい画像ライブラリは追加しない。`createImageBitmap({imageOrientation:'from-image'})`でEXIF方向を反映し、拡大せずアスペクト比を維持してCanvas変換。JPEGはJPEG品質0.86、それ以外は透過を保つPNG。GIF等のアニメーションは縮小時に静止画になる。オリジナルもデコード/上限を確認するが、元Blobをそのまま送る（EXIF等も残る）。初回デコード前に画素数を完全に判別する独自パーサーは設けず、ファイルサイズとブラウザーのデコーダー制約も利用する。

変換後の実BlobからSHA-256を計算。認証はkind24242、created_at=現在秒−1、t=upload、x=hash、server=選択先ドメイン、expiration=現在秒+300、人間が読めるcontent。NIP-07の前後で公開鍵を照合し、返された全templateフィールド、ID、署名、期限を確認する。共通の未決署名ガードにより、タイムアウトした拡張プロンプトを残したまま署名を増殖させない。

同一Blobを1回だけ `PUT /upload` に送り、Authorization/Content-Type/X-SHA-256を設定する。ブラウザーがContent-Lengthを管理する。HTTPは60秒、署名アクセスは既存15秒。Cookieなし、リダイレクト拒否。HTTP成功、最大64KiBの応答JSON、HTTP/HTTPS URL（認証情報・制御文字等なし）、任意sha256/size/typeフィールドの一致を検証する。hash形式のパスがあればローカルhashとの一致も確認。HTTP401/403、他HTTP拒否、ネットワーク/CORS、期限、署名、不正応答を区別し、認証トークンや応答本文をログ/UIへ漏らさない。

キュー内の1枚失敗は対象ファイル名付きで表示し、成功URLは残し、通常は次の画像を続行。未決の署名要求が残った場合は残りを停止する。成功ごとの通知なし。中止してもサーバー側ですでに保存された可能性は否定しない。ログアウト・アカウント切替・終了はabortとowner確認で未完了応答を破棄する。中止前のデコードが未決なら新しい画像処理を重ねない。

## 本文・拡張子なしURL

成功時点の最新の下書きへURLを追記し、空欄/改行終わり以外だけ直前に改行を1つ入れる。元の空白や改行をtrimしない。投稿サイズ超過時も切り捨てず警告し、📮署名前にJSON（本文とタグ）のサイズを再確認する。アップロードだけではkind1を作成・送信しない。

BUD-02は拡張子付きURLを要求するが、実サービスの拡張子なしURLにも備える。検証した成功URL/MIME/hashのみを下書きに関連付け、📮で通常kind1の `imeta`（url/m/x）タグに含める。本文解析では**イベント自身の有効なimetaの完全一致URLと画像MIME**だけを追加の画像分類根拠にする。これによりページ再読み込みや他リレーからの再取得後も認識でき、メディアモーダルを利用できる。URLへのHEAD/fetchでの先読み、ホスト/ハッシュだけからの画像推定はしない。通常投稿に画像がなければ従来どおりtags[]。編集で消したURLの添付情報は除外する。

## 変更箇所

- 追加: `src/upload/settings.ts`（固定設定/サイズ/追記）、`image.ts`（画像処理）、`blossom.ts`（署名・HTTP・応答検証）、`src/components/ImageSettings.tsx`。
- 更新: `src/compose/controller.ts`（共有キュー・署名・下書き・imeta）、`src/components/Composer.tsx`とCSS（実画像選択・進捗/エラー）、`src/account/preferences.ts`と`src/main.tsx`（公開鍵別保存の共有）、`src/components/AccountPanel.tsx`・`src/App.tsx`・account.css（画像設定追加・リレー専用画面の維持）、`src/post/body.ts`（imetaの画像分類）。
- テスト: `tests/blossom.test.ts`、`tests/upload-queue.test.ts`、`tests/blossom-ui.html/tsx`、既存settings-ui/compose UI fixtureの更新。READMEと本記録を更新。

旧nosquerade・Wayne's Noteの変更なし。新しいNostr購読・参照取得・リレー探索、パッケージ追加なし。commit/pushなし。

## 検証・制約

ローカルHTTPと模擬NIP-07で3種の転送形式、hash/署名/Blob一致、拒否、不正応答、ネットワーク/CORS、timeout/abort、1回のみ送信を検証。キューは220枚、逐次1件、選択順、部分失敗、処理中編集、設定凍結、アカウント切替の遅延応答破棄、サイズ超過で本文を保持、kind1自動送信なしを確認。

SafariのPC幅1017×792・320×500で、設定の画面遷移/選択肢/保存/フォロー往復/はみ出し、実Canvasで960/1920/2560pxと原本維持・縦横比、共有進捗・本文編集・オーバーレイ終了後の継続を検証。OS標準選択画面でテストPNG2枚を同時選択し、確認画面なしで2件の認証・模擬アップロードと2行追記が行われ、kind1送信0件であることも確認した。

公開3サービスへの実アップロードは行っていない。配備版の認証/CORS/容量/支払制限、実拡張の署名画面、実機iOSのファイル選択やEXIF付き実写真は未実測。EXIFはAPIオプションのテストに加え、Orientation=6の合成JPEGがSafariで40×80pxへ正しく回転して変換されることを確認した。あらゆるOrientation/カメラ/ブラウザーの保証はしない。アップロード済みBlobの保存/削除管理、ギャラリーは対象外。動画は下記の追加仕様に対応する。

画像アップロード追加時の検証: `npm test` 137件成功、`npm run build` 成功、`git diff --check` 成功。PC/320pxのUIでは、未保存リレー編集の画面往復保持、明示保存、kind10002の候補確認・明示適用、read/write維持、画像設定による不要な接続変更がないことも確認した。

### リレー設定の専用画面復元

画像アップロード実装後、リレーUIの配置・遷移だけを画像対応前のAccountPanel構造へ復元。設定トップの画像ドロップダウン/縮小スライダーはそのまま。リレー編集と候補のstate・保存形式・Controller・通信・画像処理は変更せず、専用画面をhiddenで維持するため編集内容とページ位置を保つ。設定トップ→リレー→戻る、およびフォロー画面との往復をテストに反映した。

専用画面復元後の検証: `npm test` 138件成功、`npm run build`・`git diff --check` 成功。Safari 1017×792/320×500でリレー専用画面への往復、未保存編集保持、保存、kind10002の確認・適用、画像設定のトップ配置、フォロー遷移、画像処理と共有下書きの回帰が成功。画像設定コンポーネントはサーバー描画テストでも同じsnapshotを参照できるようにし、トップに画像設定・専用画面にリレー編集だけがあることを自動検証した。

## 動画対応（現在の仕様）

🖼️は画像とMP4/WebM/MOVを混在して複数選択し、同じ逐次キューで処理する。動画は拡張子/MIMEと先頭コンテナーを確認し、最大200MiB、無変換の元Fileをハッシュ・署名・PUTする。画像の32MiB/4000万画素・縮小品質/EXIFはそのまま。動画には画像コンバーターも画像スライダーも適用しない。進行表示は「件目」に統一した。

ハッシュは既存crypto依存の@noble/hashes 2.4.0を直接依存として固定し、1MiBずつSHA-256へ渡す。HTTPは画像60秒・動画180秒、認証5分、3サーバーとBase64url/通常Base64の方式を維持。動画成功URLのimetaもURL/MIME/hashの共通処理で投稿し、本文から消したURLのタグを除く。拡張子のない動画も🎥として既存モーダルで表示する。先読み・新しい購読・自動投稿・サーバー自動切替なし。

実サーバーの受理/CORS/容量、200MiB実動画のメモリと通信時間、全MOV/WebMコーデック・実機の再生は未確認。安全側のコンテナー検証で、特殊なブランド/先頭構造の有効ファイルも拒否される場合がある。詳細・変更ファイル・検証は [focus-history-video.md](focus-history-video.md)。
