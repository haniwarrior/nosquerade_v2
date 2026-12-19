# 通常投稿・フローティング投稿UI・モーダル（2026-10-25）

## ＋メニュー

通常フォームとオーバーレイの項目は共通の ComposerMenuItem に icon と label を別々に渡す。記号は装飾として読み上げから除外し、幅1.25emの列で中央揃えにする。ラベルとの間隔は CSS Grid の column-gap（0.375em）で指定する。項目を追加するときも空白で位置を調整せず、この部品を使う。tests/poll-compose.html で全項目の記号幅、間隔、ラベルの左端を比較する。

## メンション投稿

「＋」の「@ メンション」でフォロー一覧を開く。CWと共通の ComposeDialog がスクロール固定、表示領域、Escape、下スワイプ、フォーカス復帰を扱う。選択時は開く前の選択範囲を置き換え、挿入直後にカーソルを戻す。キャンセル時は変更しない。

- MentionPicker はフォロー中の公開鍵と共有プロフィールの peek を使う。名前検索が一部に限られる場合は明示し、未取得でもnpubで検索・選択できる。ProfileUser を1ページ15件まで表示し、ページ切替・終了で不要な要求を解放する。専用の通信・キャッシュ・永続化はない。
- ComposerState.mentions は挿入ごとのID、公開鍵、挿入時点の表示文字列、textareaのUTF-16開始位置と終了位置（末尾を含まない）を持つ。表示名の再取得で本文を書き換えない。beforeinput の置換範囲を確認し、重なる項目を解除して後続の位置をずらす。IMEや履歴操作で位置が曖昧なら、共通の接頭辞と接尾辞から安全に維持できる範囲だけを残す。Undoで文字が戻っても宛先を文字列から再構築しない。
- 英数字や隣のMentionなどと識別子がつながる箇所には半角スペースを挿入する。後から境界が変わった場合は送信開始時にも入力欄に反映する。×は対応する文字列だけを削除し、空白は本文として維持する。
- [NIP-27](https://github.com/nostr-protocol/nips/blob/master/27.md) に合わせ、送信用本文の有効範囲だけを nostr:npub に変換する。既存の本文解析で位置と公開鍵を再確認する。[NIP-10](https://github.com/nostr-protocol/nips/blob/master/10.md) の返信や引用で既に付いた小文字pは維持し、不足分を本文順に追加する。[NIP-22](https://github.com/nostr-protocol/nips/blob/master/22.md) のkind:1111では従来の明示参照処理に変換済み本文を渡し、ルートのPと親のpを区別する。
- 署名拒否・配信失敗で下書きを保持し、表示文字列が同じでも宛先の変更で署名キャッシュを破棄する。肯定的OK、ログアウト、アカウント変更で初期化する。設定同期の対象外。

開発サーバーの /tests/mention-compose.html で320・375・1280pxの両テーマを検証できる。模擬プロフィールを使い、署名・公開は行わない。

## 調査とデザイン

旧版は読み取りのみ。`~/nosquerade/src/ui/components/Composer.js`、`~/nosquerade/src/style.css:398–458` を参考に、textarea高さ70px、padding10px 12px、radius8px、内側影、右側60px幅の縦2ボタン・間隔8pxを再構築した。🖼️はaria-label付きspanでフォーカスや操作なし。旧版`src/services/eventTx.js`の署名・送信も確認したが通信コードはコピーしていない。

「こたつ」は`~/nosquerade/index.html:27`と`src/style.css:484–538`では円形ボタンではなくラベル付きトグル。円形の直径という定義はないため、既存sliderの幅44pxを今回の直径に採用した。右/下12px、背景rgba(255,0,0,.032)、blur6px、影2px 2px 4px rgba(0,0,0,.25)、opacity未指定（計算値1）を参照。safe area分の距離を確保する。

## 送信

- `ComposerController`がアカウント/現在のwrite設定を参照し、共通下書き・busy・エラー・成功連番を保持。未ログインではフォームを描画しない。空白だけ・write0件・過大本文は署名前に拒否する。
- kind1・現在秒・tags[]・元本文でNIP-07 signEventを1回要求。pubkey・kind・created_at・content・tags一致、ハッシュIDとSchnorr署名を既存validatorで検証する。送信直前にも拡張の公開鍵を確認。秘密鍵は受け取らず保存しない。
- rx-nostr **3.7.8** の既存プールでsendし、明示的なwrite URL一覧と、検証済みイベントだけを返す送信単位のsignerを渡す。read購読・既定のAUTH禁止signerは変更しない。全writeに同一イベントを送り、肯定的OKが1件あれば成功。呼び出せたことだけでは成功にしない。
- 最長8秒、全拒否・エラー・timeoutで失敗。最初の肯定的OK/全拒否/完了/timeout/abortで待機を解除。内部lastResultは各URLのaccepted/rejected/timeout/network/unconfirmedを保持する。成功時に残りのOKを待たないので、未確定リレーの受理・失敗は断定しない。独自リトライ・ポーリング・追加REQなし。
- 成功/部分失敗通知なし。成功は下書き消去とオーバーレイ終了だけ。全失敗・署名拒否・writeなしはエラー、下書き保持。busyは二重送信を防止する。同じ下書きの送信失敗後は署名済み1件をメモリに保持し、明示再試行時は同じIDで再送する。編集・アカウント/write変更・終了で破棄する。
- アカウント変更/ログアウト/終了は世代とabortで旧応答を無視する。write変更も旧待機を止める。署名拡張のプロンプト自体は取り消せないため、未決の署名中に新しい署名要求を増やさない。拡張15秒timeout後もそのプロンプトが未決なら再署名を保留する。
- 閉じるだけなら下書きと実行中送信は継続する。送信開始後の中止は配信済みの可能性があるため「確実に取り消し」としない。送信成功投稿をローカルタイムラインへ無条件追加しない。

公式API: [rx-nostr publish](https://penpenpng.github.io/rx-nostr/en/v3/publish-event.html)、[NIP-07](https://github.com/nostr-protocol/nips/blob/master/07.md)。インストール済み`rx-nostr/dist/rx-nostr/interface.d.ts`と実装のsend/teardownも確認した。

## UI・フォーカス

`ComposerForm`を上部とnative dialog内で共用。下書き入力の購読はComposerSurface内に閉じ、App全体をキー入力で再描画しない。浮動ボタンはフォーム上端とstickyヘッダー下端の差をフォーム高さで割った隠れ率を0–1にclampし、`基本opacity(1) × 隠れ率`をDOMのCSS変数に反映する。下方向に画面外なら0。15%未満はdisabled/tabIndex=-1。passive scroll、rAF集約、ResizeObserver/visualViewport、終了時解除を実施。

オーバーレイは×/範囲外クリック/Escape終了、背景スクロール固定と位置復元、native dialogのtop layer/背景inertを利用。visualViewportの高さとoffsetTopでキーボード表示時の領域に追従する。閉じた後の浮動ボタンへの復元は表示・操作可能状態の再計測後に行う。詳細/メディア/ユーザー情報/設定表示中は浮動投稿を抑制する。

小さな共通`detail/focus.ts`で初期/復元フォーカスをpreventScroll付きで実行。ポインター時だけ個別要素へ一時マーカーを付けoutlineを抑制し、Tab等のキー/blurで解除する。キーボード時は既存focus-visibleを維持。全ボタンのoutlineを無条件に消さない。従来user/focusは互換re-exportとした。

ユーザー情報起点はcontextの明示的author/mentionで管理し、🎭は「投稿者」、Mentionは「宛先」。3列の固定ヘッダー（左右28px、中央タイトル）で左右のバランスを保ち、一覧だけスクロールする。名前・52pxアイコン・プロフィール取得は変更しない。

## 検証

- `tests/compose.test.ts`: 正常署名・write限定・同時送信防止・失敗保持・同一ID再送・署名拒否/改ざん・アカウント変更/遅延署名・write切替abort・表示率計算。
- `tests/publish-network.test.ts`: 模擬NIP-07 + 実rx-nostr + ローカルWebSocketでread専用へEVENTなし、write同一EVENT、既存readソケット共有、部分成功、全拒否、timeout、abort、追加REQ/AUTHなしを検証。公開リレーへのテスト投稿なし。
- `tests/composer.html?run`: 外部送信のないUI fixture。PC/320px幅で表示率0/.5/1、透明時非操作、下書き共有、失敗保持/成功終了、×/背景/Escape、フォーカス/位置復元、はみ出しを検証。
- `tests/users.html?run=1`と`tests/user-focus.html?run=1`: 起点別タイトル・中央配置・一覧のみスクロール・重なり・履歴・初期/復元フォーカスの回帰。

実機iOSのソフトキーボード・拡張固有の署名画面・公開リレーへの本投稿は未実測。Safariのレスポンシブ表示は実機iOSの完全な代替ではない。署名/受理後の投稿撤回、返信/引用/リアクション送信、画像投稿、下書き永続保存は対象外。

### 今回の結果と変更ファイル

`npm test`: 129件成功。`npm run build`: 成功。`git diff --check`: 成功。Safari 1016×746と320×500で投稿UI・ユーザー情報・フォーカスの各fixtureが成功。write専用のソケットは送信待機解除後に解放され、readソケットは維持されることもローカルリレーで確認した。

主な追加は `src/compose/controller.ts`、`src/compose/floating.ts`、`src/nostr/publish.ts`、`src/components/Composer.tsx`、`src/styles/composer.css`、`src/detail/focus.ts`。接続点は `src/main.tsx`、`src/App.tsx`、`src/account/nip07.ts`、`src/nostr/client.ts`。起点・フォーカス・タイトルに伴いPostCard/PostFooter/PostDetailModal/UserInfoModal/MediaModal、user/context・focus、base.css・user-info.cssを変更した。README、本記録、新規投稿テスト/fixtureと既存users/user-focus fixtureを更新。旧版・Wayne's Noteには変更なし。commit/pushは未実施。

2026-10-25追記: 🖼️はBlossom画像アップロードへ拡張し、成功画像のimetaを通常投稿に含める。現在の仕様は [blossom-upload.md](blossom-upload.md) を参照。上記のダミー・tags[]固定は画像対応前の記録。
