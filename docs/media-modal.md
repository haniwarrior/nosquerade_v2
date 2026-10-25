# 画像・動画の共通メディアモーダル（2026-10-25）

## 構成

- `src/media/context.ts`：現在の1件の `{kind, url}` と起点要素をAppへ渡すcontext。URL配列・ギャラリー・新しい通信状態は持たない。
- `src/components/PostBody.tsx`：既存HTTP/HTTPS URL分類を利用し、画像・動画を本文と同じサイズのbuttonで表示する。元URLをそのまま使う。Webページは従来の安全な外部リンク、Nostrユーザー参照は表示専用。Reactionにはメディア操作を追加しない。
- `src/components/MediaModal.tsx`：単一のnative dialog。画像／動画と状態表示のみを置き、クローズボタンは置かない。背景の直接クリックで閉じ、メディア・白枠・プレイヤーのクリックは閉じる処理へ伝えない。cancelイベントはpreventDefault／stopPropagationしてメディアだけ閉じる。
- `src/App.tsx`：共通PostBodyが使うcontextと1つの選択状態を配置。通常、Reply、Quote外側／内側、Repost内側、詳細から同じモーダルを使う。アカウント切替・ログアウト時は詳細とメディアを終了する。

## native dialog・スクロールとフォーカス

既存詳細dialogを閉じず、メディアdialogのshowModal()を後から呼ぶ。z-indexで重なりを再現せず、ブラウザーのtop layerと背景inert／フォーカス制御を利用する。メディアのcancelはそのdialog内で処理する。根拠：[HTML Standard dialog](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-dialog-element)。

ページから開いた場合はbodyを固定し、元のスクロール位置・inline styleを復元する。詳細が既にbodyを固定している場合は、そのロックを上書き・解除しない。詳細の本文scrollTopと履歴は変更しない。開くときにメディア領域へフォーカスし、閉じたら起点のURLボタンへpreventScrollで戻す。タイムラインは表示中の新着を保留する。既存のNostrプレビューやプロフィール購読はメディアの開閉だけで再構築しない。

## 表示と読み込み

- 画像：img、上左右10px／下30pxの白枠と控えめな影。原寸を超えて拡大せず、白枠込みで縦横の上限を設定する。
- 動画：videoのみ、白枠なし。controls／playsInline／preload=metadata、autoplay／loopなし。開いた直後は停止し、再生は標準プレイヤーからユーザー操作で行う。閉じるとpause、src解除、loadによって再生・読み込み状態を解放する。仕様：[HTML Standard video](https://html.spec.whatwg.org/multipage/media.html#the-video-element)。
- 外側の余白は四辺24px以上とsafe-area-insetを使う。100vhのフォールバックと100dvhで動的な画面高に対応し、アスペクト比を維持する。モーダル全体はスクロールさせない。
- 読み込み中の簡潔な表示、画像／動画それぞれの失敗文言を表示する。失敗時も背景・Escapeで閉じられる。

HTTP/HTTPS検証と拡張子分類は既存処理のまま。Content-Type調査、HEAD／fetch、先読み、HTML挿入、Nostr REQ・署名・送信は追加しない。外部メディアはクリック後だけブラウザーが通常の画像／動画通信として読み込む。テスト用画像は独自SVG、動画はMDNのCC0素材をローカル保存し、由来を `tests/assets/README.md` に記録する。これらは本番ビルドへ含めない。

## 検証結果

- `npm test`：115件成功、失敗・スキップなし。既存の通信統合・キャッシュ・Reply／Quote／Repost／Reaction・本文関連テストを含む。
- `npm run build`：TypeScript／Vite本番ビルド成功。`git diff --check`：成功。
- `tests/media.test.ts`：共通本文のメディアbutton、既存外部リンク属性、不正スキーム／URLとNostr参照の非操作、Reaction対象外、クリック前のimg／video／src／dialogなし、元イベント不変を確認。
- Safari `tests/media.html?run=1`：963×630／320×500で成功。縦横画像の白枠と比率・上限・拡大抑制、横長／縦長動画の比率・画面内配置・標準controls／playsInline／初期停止・明示的な再生／一時停止／シーク・終了時の停止とsrc解除、クリック前のメディア通信なし、読み込み失敗、単一メディアdialog、背景クリックとcancel、フォーカス／タイムライン位置復元、Quote／Repost内側、長文中間URLのDOM除外と展開後の操作、詳細との二重dialogと本文位置・固定領域・戻る履歴の維持を確認。
- ネイティブ操作でも確認：画像の白枠クリックでは閉じず、暗い背景ではメディアだけ閉じる。実際のEscapeキーでも背後の投稿詳細は閉じず、起点の画像URLへフォーカスが戻る。
- 既存 `tests/bodies.html?run=1` と `tests/layout.html?run=1` も320×500で成功。プロフィール名、URL短縮とWebリンク、カスタム絵文字、Mention、内側カード、長文省略／独立展開、詳細の固定領域／スクロール復元に回帰なし。

変更ファイル：`src/App.tsx`、`src/components/{PostBody,MediaModal}.tsx`、`src/media/context.ts`、`src/styles/{post-body,media-modal}.css`、`tests/bodies.tsx`、`tests/media.{html,tsx,test.ts}`、`tests/assets/{README.md,media-portrait.svg,media-landscape.svg,media-video.mp4,media-video-portrait.mp4}`、`README.md`、`docs/{body-display,web-page-links,media-modal}.md`。

## 未確認事項・制約

iOS実機のsafe area／アドレスバー伸縮、Chrome・Firefoxでの実表示、あらゆる動画形式・コーデックの実再生は未確認。動画コントロール・全画面表示・対応形式・metadataの読み込み量はブラウザーに依存する。HTTPメディアのmixed content制限や配信側の制限による失敗はアプリから回避せず、失敗表示にする。通信が終わらない接続にはブラウザー標準の待機が続く場合があるが、背景クリック／Escapeで閉じられる。独自の再取得・HEAD・fetch・再接続ループは追加していない。

旧nosquerade・Wayne's Noteは変更せず、commit・pushは行わない。
