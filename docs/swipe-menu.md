# 投稿カード左スワイプメニュー：第1段階

以下は初回実装の記録。現在の追加仕様は末尾「操作性・表示構造の改善」を参照。

2026-12-04。mainの0ac77ba、クリーンな作業ツリーからfeature/swipe-menuを作成。コピー機能・追加メニュー・Nostr送受信変更は実装しない。

## 第1段階の記録：対象と構造

Appの#home-feedに並ぶ外側カード（ホーム／自分宛て）だけをSwipeMenuCardで囲む。既存PostCard、本文、フッター、QuotePreview、Reference、Repost、記事・Poll・CWはそのまま使用する。内側プレビュー、詳細モーダル、ユーザーページ、単独イベントページはメニュー対象外。

元カードのpaddingは12pxであり、本文・フッターと重ならない右端12pxを操作領域とした。カード右端はmainのpadding16pxより内側にあり、ブラウザの画面端ジェスチャーには依存しない。PCは右端のクリック（キーボード操作も可）で開き、‹はfine pointerのhover時だけ表示する。タッチは目印を出さず、タップだけでは開かない。マウスドラッグ処理は追加しない。

ラッパーはflow-rootで内部の負marginが親と相殺されるのを防ぎ、元のカードmargin 10pxを引き継ぎ、カード自体のmarginだけをラッパー内で0にする。裏側のメニューはabsolute、カードのsurfaceをtranslateXで移動する。12pxの描画余白を持つクリップ層により、通常の影・角丸・フォーカス枠と8pxの反動用余白を確保し、横スクロールを作らない。開閉でカードや後続カードの高さ・位置は変えない。

## 操作とアニメーション

MenuGestureは10px未満を保留し、左移動が縦移動の1.25倍以上のときだけ方向を確定する。縦／右方向はそのジェスチャーを拒否し、本文領域のイベントは受け取らない。既存bindSwipeTouchesを右端だけに接続し、touch-action:pan-y pinch-zoomと、事前登録したnon-passive touchmoveを使う。左操作を確定した後だけpreventDefaultする。指を離すまでsurfaceが追従し、32px以上で開く。touchcancel／複数指／中断は戻す。スワイプ後の互換clickは抑止する。

ブラウザ標準Web Animations APIで、現在の描画位置→定位置を8px超える→反対側2px→定位置の4キーフレームを約260msで実行する。MENU_WIDTH=72、MENU_EDGE=12、MENU_DURATION=260、MENU_OVERSHOOT=8、MENU_THRESHOLD=32をcontroller.tsに集約。途中の再操作では現在のtransformを引き継ぎ、古いsequenceの完了通知は無視する。reduced-motionではオーバーシュートと開閉アニメーションを省略する。新しいライブラリ・フルスクリーンモーダル・独立ポーリングはない。

メニューはEsc、TLのscroll、外側pointer/clickで閉じる。外側操作はそのクリックを消費し、閉じるアニメーション完了後に指を離しても背後リンクを実行しない。次の独立した操作は通常どおり扱う。別カードの右端操作は切替用に許可し、旧カードのclosingと新カードのopeningを同時進行させる。旧カードの表示状態は終了まで保持する。画面／タブ／アカウントの切替、非表示・離脱、モーダル開始では残存状態を破棄する。

ダミーボタンは既存⧉、共通button-neutral、--shadow-buttonを使う44px円形。アクセシブル名は「コピー（未実装）」で、クリック・Enterでも何もコピーせず、成功通知・署名・公開も実行しない。将来はこの操作箇所へ外側イベントIDを接続できる。今回、既存kindバッジの実コピーは変更しない。

## TLの更新保留

TimelineStoreに有界なUI理由のholdUpdatesリースを追加し、既存pausedと合わせて新着の表示投入を判定する。ホームpending／inboxPendingと既存上限をそのまま使い、イベント受信・参照取得・プロフィール・Reaction状態などを停止しない。新しいイベント用バッファは作らない。通常TL90+10、自分宛て100候補、Reaction独立100、取得・保存上限も変更しない。

最初のドラッグ／openで1つだけリースを取得し、最後のclosing完了で解除する。A→B切替では旧closingが残るため一瞬も解除しない。既存pause(false)ではこの理由を解除できない。メニュー中はrevealPendingとAppの新着ボタン操作も抑止する。閉じ終わって先頭なら通常のsetAtTopによって反映し、先頭以外や既存モーダルのpause中なら保留を継続する。フィルターやCW、非同期プレビューなど既存の状態更新すべてを凍結する仕様ではない。

## 検証と未確認事項

swipe-menu.test.tsの8件で方向判定、反動キーフレーム、切替中の単一リース、旧アニメーション完了の無視、unmount/reset、ホーム／inboxの保留、明示反映の抑止、モーダルpauseとの共存を検証する。

swipe-menu.htmlは通信しない署名済みfixture・模擬Signerと実App/PostCardを使う。320/375/1280px×通常/こたつで、12pxの本文外エリア、実transformの追従、260msと±8pxキーフレーム、開閉時の矩形、44px円形、マウス／合成TouchEvent、タップ・縦方向・中断、外側操作の消費、スクロール、Esc、同時切替、新着保留、reduced-motion、CW/Quote/Reference/Repost/Pollを確認する。clipboardと公開の呼び出しは0件を検証する。

`?width=320&manual`（375/1280、kotatsuも指定可）は自動試験を行わず、ローカルの操作感確認に使用できる。

既存UI fixtureの外側カード取得セレクターはラッパー階層へ合わせた。kind7 fixtureの旧フッター5項目期待値は現行Zapを含む6項目へ、Repost fixtureの先頭switch指定はbroadcast-label指定へ合わせた（本体仕様を変更する修正ではない）。

実機iPhone Safari/PWAの指操作、慣性スクロール、OS標準画面端操作、ハイブリッド入力機器での最終的な操作感は未確認。合成TouchEventで通常の縦スクロールや本文選択の体感を完全には検証できない。公開リレーへのテスト投稿・実Signer承認は使用しない。

### 実施結果（2026-12-05）

- `npm test`: 773件成功。スワイプ専用8件を含む。途中の再実行で既存Blossomアップロード試験の100msタイムアウトが1度発生したが、対象外コードは変更せず、最終の全件再実行は成功。
- `npm run build`: 成功。既存のZap dynamic importと500kB超チャンクの警告あり。
- `git diff --check`: 成功。
- ブラウザーUI: 320/375/1280px × 通常/こたつの6条件で成功。最終のカード間隔修正後も320px通常・375px通常/こたつで再確認し、カード高さ110px、カード間隔10pxを実矩形で確認。
- 既存の返信・引用、Reaction、Repost、こたつ、kind:7、自分宛てタブのUI試験も成功。タッチ検証は合成TouchEventであり、iPhone実機検証ではない。
- mainからfeature/swipe-menuを作成。commit・push・mergeは実施していない。

## 操作性・表示構造の改善（2026-12-05）

背面が72px幅の独立した枠だったため、縦長カードが隣に出たように見えていた。背面をdeckと同じ全幅・全高（inset:0）のカードへ変更し、共通color-card／border／radius-card／shadow-cardを適用。コピーだけ右端72px内に置く。左枠と左角丸は上側カードの下に隠れ、露出領域には独立した境界を設けない。描画余白12pxと既存の反動は維持する。

PC用の透明buttonは12pxのまま。open/openingでは›と「投稿カードのメニューを閉じる」、それ以外は‹と「投稿カードのメニューを開く」に切り替え、同じボタンでトグルする。

タッチは透明button上だけでなくsurfaceに既存bindSwipeTouchesを登録する。開始点を実矩形の右端28px以内・上端〜下端で判定し、リンク、ボタン、画像、動画、入力部品、編集可能要素と、Range矩形に当たる文字上を除外する。領域を覆う透明要素は広げず、文字選択と既存操作を優先する。長文展開にも実矩形で追従する。10px方向判定、左方向1.25倍、32px開く判定、指追従、中断・複数指の既存規則は変更しない。互換click抑止はsurfaceに付け、次の独立したpointerdownで解除する。

PostDetailModalの単独詳細・Reference一覧の外側PostCardを同じSwipeMenuCardで包む。内側には追加しない。詳細のcontrollerは取得／解放がno-opで、dialogが元から管理するstore.pauseを変更しない。ページキー・対象・アカウント・開閉でresetする。共通dismissにdialogの範囲を渡し、独自モーダルを開いたと誤判定しない。scrollはcaptureで本文の内部スクロールも検知する。詳細のflex縮小経路をwrapper各層に継承し、元の本文スクロールと固定ヘッダー／フッターを維持する。

TLのholdUpdates・最終closingまでの単一リース、260ms／8px反動、reduced-motion、ダミーコピーは維持。Nostr取得・送信処理は変更しない。

### 改善後の検証結果

320/375/1280px×通常/こたつの6条件でUI試験が成功。背面とカードの実矩形一致、PCの矢印／名前／開閉、28px内の上／中／下での開始、リンク・本文操作の除外、詳細の開閉・内部scroll・固定footer・対象切替・戻る・scroll復元・タイトルからの下スワイプ終了、更新保留と既存反動・reduced-motionを確認。実ブラウザーのマウスクリックと画面撮影でも背面外形と開閉を確認。タッチは合成TouchEventであり、実機iPhoneの操作感・慣性スクロール・選択は未確認。

最終チェック：`npm test` 775件成功、`npm run build`成功（既存のZap dynamic import／大きいチャンクの警告のみ）、`git diff --check`成功。広い領域内の実際の文字矩形から開始した選択操作と、全文展開後の高さ追従も6条件で成功。
