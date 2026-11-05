# NossKeyログイン（2026-11-05）

## 資料と依存

`nosskey-iframe` **0.2.0**を完全固定して導入。npm公開バージョン、インストール済み型定義・source map内のclient実装を確認した。クライアント側に追加runtime依存はなく、optional peerのnosskey-sdkは導入しない。添付英語ガイドと現行の英語ガイドは末尾改行以外同じで、利用APIの差異はなかった。

確認資料：

- [llms.txt](https://nosskey.app/llms.txt)
- [英語AI統合ガイド（正本）](https://raw.githubusercontent.com/ocknamo/nosskey-sdk/main/docs/llms/nosskey-iframe-login.md)
- [日本語AI統合ガイド（補助）](https://raw.githubusercontent.com/ocknamo/nosskey-sdk/main/docs/llms/nosskey-iframe-login.ja.md)
- [人向け英語統合ガイド](https://raw.githubusercontent.com/ocknamo/nosskey-sdk/main/docs/en/iframe-integration.en.md)
- [パッケージREADME](https://raw.githubusercontent.com/ocknamo/nosskey-sdk/main/packages/nosskey-iframe/README.md)
- [SDKリポジトリ](https://github.com/ocknamo/nosskey-sdk)

Web閲覧ツールではllms.txtとREADMEの取得に失敗したが、通常のHTTPS取得ではどちらも取得でき、添付資料と併せて確認した。参考アプリのwindow.nostr上書き、復帰時の公開鍵照会、ログアウト時のiframe破棄は採用しない。

## 現状調査・共存

直接のwindow.nostr参照は以前main.tsxの3箇所（AccountControllerへの認証provider、ComposerControllerへの署名provider、FollowControllerへの署名provider）だった。現在は**main.tsxのNIP-07認証provider取得の1箇所だけ**。window.nostrへの代入・置換はない。

AccountControllerが公開鍵・method（nip07/nosskey）・pendingMethodを管理する。NIP-07のログイン時公開鍵確認、getRelays、手動操作時のアカウント確認は従来どおり。NossKeyログインは拡張なしでも利用できる。方式ごとにタイムライン・送信機構を複製しない。

共通Signerはaccount/signer.ts。既存のExtension互換の最小APIを使い、getPublicKeyとsignEventを公開する。getRelaysは既存のNIP-07認証処理だけで必要時に利用する。NossKeyのgetPublicKeyは**明示的なログイン時に1回だけ**SDKへ照会する。ログイン後のSigner.getPublicKeyはセッション公開鍵を返す。NIP-04/NIP-44は追加しない。

## セッションと整合性

既存キーnosquerade:sessionとcontinueLoginを維持し、methodを追加する。旧保存形式のmethod欠落はnip07と解釈し、拡張の公開鍵再確認後に新形式で保存する。不正な方式・公開鍵・復元希望なしのデータは復元しない。保存するのは公開鍵・方式・復元希望だけで、秘密鍵は保存しない。

NossKey復元は保存公開鍵を検証してアカウントを復元し、既存のIndexedDBタイムライン／フォロー復元とオンライン確認を進める。復元・メタデータ更新・タブ復帰・bfcache復帰のためにiframeを生成したり、SDKのgetPublicKey/getRelaysを呼んだりしない。初めて署名が必要なユーザー操作でSignerのiframeを準備する。

保存公開鍵は署名能力の保証ではない。返された署名の公開鍵が異なれば拒否し、再ログインを案内する。新しい公開鍵を自動採用しない。epoch、AbortSignalとSignerのsession検査により中止後の応答を破棄する。同じ公開鍵でも方式変更をComposer/FollowControllerの処理世代に含め、未完了処理・署名済み再送キャッシュを切り替え時に無効化する。公開鍵別設定・閲覧キャッシュの保存方式は維持する。

## iframeの生成・保持・表示

account/nosskey.tsのモジュール単位のhostを1つ使用する。生成はNossKeyログインまたは復元後の最初の署名時のみ。Promiseも共有するため初期化が重ならない。

- iframe URLはhttps://nosskey.app/#/iframe。neutral-light/auto言語のオプションを指定し、白いiframe背景と整合させる。
- ready()は15秒の初期化制限。初期化失敗時はobserverを解除し、SDKをdestroyしてDOMを除去する。次の明示操作で再試行できる。
- 通常要求のSDKタイムアウトは既定**60秒を維持**。既存の15秒NIP-07用ラッパーで短縮しないよう、NossKey側の外側制限は初期化込み80秒とした。
- ログアウト・画面遷移・visibilitychange・pagehide/bfcacheでdestroyしない。HMRによるアプリ全体の破棄時だけ終了する。ページ破棄はブラウザーに任せる。
- iframeのstyle.displayをMutationObserverで監視する。独自messageリスナー／postMessageプロトコルは実装せず、SDKのorigin/source検査を使う。

既存の詳細・投稿・メディア等はnative dialogのtop layerにある。通常DOMの高いz-indexだけではiframeを前に出せないため、**署名iframeの常設コンテナーだけを全画面native dialog**とした。ログイン用のnative dialogは追加しない。SDKがiframeを表示したときだけshowModalし、非表示になったらcloseする。iframeは移動・再マウントしないので同じドキュメントのストレージ許可を維持する。

承認用dialogは既存dialogより後にtop layerへ入り、承認ボタンがヒットテスト上も最前面になる。背後のdialogは閉じない。Escapeのcancelを承認用dialog内で止め、背後の詳細や投稿フォームを閉じない。SDK側の許可・拒否・閉じる操作で処理する。表示中はnative dialogによるフォーカス隔離を利用し、終了時に元のフォーカスをスクロールなしで復元する。

背景固定は既存body固定の所有権を尊重する。詳細等が所有していれば変更せず、直接のログイン等だけ固定・復元を所有する。固定前のbodyスタイル・scrollYを保存し、解除時に復元する。既存モーダルの本文scrollTop・履歴には触れない。safe-areaのpaddingと100dvh（fallback 100%）で画面に収める。

## 署名経路

main.tsxからComposerControllerとFollowControllerへaccount.getSignerを渡す。AccountController自身のリレー公開も同じSignerを使う。

| 呼び出し元 | 対象 |
| --- | --- |
| ComposerController.send | kind:1通常／返信／Quote、kind:1111返信、client/imeta/emoji等の既存タグ |
| ComposerController.signProtocol | kind:6 Repost、kind:7 Reaction、成功後のkind:5削除 |
| ComposerController.signUpload | Blossom認証kind:24242 |
| FollowController.commit | kind:3更新 |
| AccountController.saveRelaySettings | kind:10002公開 |

Signerはkind/content/tags/created_atだけの新しい未署名オブジェクトを渡し、pubkey/id/sigを持ち込まない。テンプレートのコピーを保持し、返された公開鍵、kind、content、tags、created_at、ID再計算、署名、有効期限を検証する。既存の各送信経路の検証も残す。署名結果・イベントの元データは変更しない。

既存の肯定的OK、write先選択、Reaction成功後の削除順、署名済み再送を維持。同じ投稿の再試行では再署名せず、元のID/署名/タグを使う。設定を変えても署名済みイベントは作り直さない。アカウント／方式を変えた場合は古い要求を引き継がない。

## リレー・配信設定

NIP-07の手動設定→拡張→デフォルト、および現在のapp/nip65ソース選択・検証済みkind:10002キャッシュを維持する。NossKeyはSDKのgetRelaysを呼ばず、公開鍵別アプリ設定・kind:10002・デフォルトを利用する。承認が必要な照会を復元時に追加しない。空のSDKリレー結果を「リレーなし」として適用する処理もない。

wrangler.jsoncは既存assets＋SPAフォールバック。配信用CSP/Permissions-Policyヘッダー、meta CSP、Workerスクリプト、public/_headersは存在しない（tests/profile-identity.htmlのテスト専用img-srcは対象外）。不要な制限ヘッダーは新設しない。SDKのiframe allow属性はpublickey-credentials-get/publickey-credentials-create。運用側で後からCSPやPermissions-Policyを追加する場合はnosskey.appを許可すること。運用側独自の応答ヘッダーはこのリポジトリからは保証できない。

## UI・エラー

未ログインホームの旧NIP-07案内文を削除し、NIP-07でログイン／NossKeyでログインを同幅・縦並び・水平中央に配置する。共通色・影・角丸・フォーカスを継承。両ボタンは処理中disabled、statusは処理中の方式を表示する。既存の中止を残し、キャンセル後の遅い応答は採用しない。SDKの要求がまだ残る間は次のNossKeyログインを重ねない。ヘッダー⚙️と設定末尾ログアウト、ユーザーページにホームのログイン欄を追加しない方針は維持する。

NO_KEYはストレージ許可不足も含めた案内とnosskey.appの新規タブリンクを表示する。USER_REJECTED、RATE_LIMITED、NOT_AUTHORIZED、UNKNOWN_METHOD、INVALID_REQUEST、INTERNAL、初期化失敗、SDKタイムアウトを区別する。SDKエラーをNIP-07の汎用拒否に置き換えない。再試行・ポーリングは追加しない。SDKタイムアウト後にもホストの承認が残る場合があり、先にホスト内で閉じるよう案内する。

パスキーのRPはnosskey.appであり、ログイン・署名は同サイトの稼働に依存する。復元された閲覧セッションとは区別する。保持済みiframeはキーが見つからない際にホスト自身の状態カードを表示することがある（公式仕様）。アプリが復帰時に承認要求を発行するものではない。

## 変更ファイルと検証

- package.json / package-lock.json：公式0.2.0
- src/account/signer.ts / nosskey.ts：共通SignerとSDKライフサイクル・エラー
- src/account/controller.ts / preferences.ts / nip07.ts：方式、セッション移行、選択、キャンセルと待機時間
- src/main.tsx：署名providerの共通選択、SDKの全体破棄
- src/compose/controller.ts / src/follow/controller.ts：共通Signer待機と方式変更時の処理世代
- src/components/AccountPanel.tsx / src/App.tsx：ホームの2ボタン、旧案内削除
- src/styles/account.css / nosskey.css：中央配置と承認レイヤー
- tests/nosskey.test.ts / settings-ui.test.ts：移行、復元、競合、署名の全kind、UIの回帰
- tests/nosskey-ui*.html / nosskey-ui.tsx / nosskey-host.html / nosskey-host.ts / nosskey-unready.html：ローカルの実SDK Client/Host検証（本番ビルドに含まない）
- README、auth-ui、settings-navigation、当記録

`npm test` **392件成功**。追加テストは両方式の通常/Reply/Quote/1111/Repost/Reaction/削除/フォロー/リレー公開/Blossom署名、未署名形状、改変拒否、同一ID再送、方式切替、旧形式移行、拡張なし、復元時無照会、NO_KEY等、待機上限を検証する。既存のローカルWebSocket・HTTP・IndexedDB・キャッシュ・スクロール関連テストも成功した。

`npm run build`（tsc -bを含む）成功。既存の500kB超チャンク警告のみ。独立のlint/typecheckスクリプトはない。`git diff --check`成功。

Safariで1025pxと320px iframeの両方にて**PASS**。実SDK Client/Hostをローカルで使い、承認往復、初期化失敗時除去、復元無iframe、2ボタン縦並び・同寸法、拡張provider不変、署名、詳細dialog上のヒットテスト、Escapeの隔離、本文scrollTop/body固定保持、ログアウト再ログインの同じiframe、アカウント不一致拒否、NO_KEYリンク、拒否、中止後の遅い応答破棄、復帰時無照会を確認した。模擬鍵の署名結果はローカルpublishポートへ渡すだけで公開しない。

## 実機で未検証の項目

ローカルの同一origin iframe試験はクロスオリジンのStorage Access API、WebAuthn PRF、OSのパスキーUIを代替しない。実NossKeyパスキーや公開リレーへの投稿は実行していない。ChromiumのUI試験とiPhone Safari実機／ホーム画面PWAは未検証。

実環境では、HTTPS上での初回接続承認→ストレージ許可→パスキー、表示npubの一致、明示操作でのkind:1署名・公開、PWA終了再起動後の無承認復元、復帰時の無要求、ログアウト再ログイン時の許可保持、キーボード・safe-area・アドレスバー変化、各既存モーダル上の承認と復元を確認する。ユーザーの明示操作で実行すること。

本番で動作確認後、公式の対応アプリ一覧へ登録するPRを提案できる。今回そのPRは作成しない。現在の作業ブランチを維持し、commit/push/mainへのマージは行わない。
