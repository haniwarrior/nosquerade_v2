# 投稿カード左スワイプメニュー：第1段階

2026-12-04。mainの0ac77ba、クリーンな作業ツリーからfeature/swipe-menuを作成。コピー機能・追加メニュー・Nostr送受信変更は実装しない。

## 対象と構造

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
