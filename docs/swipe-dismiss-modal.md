# モーダルの下スワイプ終了（2026-11-06）

## 調査と対象

既存のMediaModal、PostDetailModal、UserInfoModal、ComposeOverlayはnative dialogを使い、各コンポーネントの既存cleanupでclose、body固定解除、フォーカス・スクロール復元を行う。詳細の上にメディア／ユーザー情報／投稿フォームを重ねた場合、上のモーダルはbody固定を所有しない。投稿詳細は固定ツールバー・固定投稿ヘッダー・本文スクロール・固定フッター。NossKeyの承認もnative top layerにあり、最前面を優先する必要がある。

| 対象 | 開始領域・制約 |
| --- | --- |
| 画像 | media-modal__surface。画像と白枠を一緒に移動 |
| 動画 | 同じsurfaceの上側24pxの透明な余白。video本体・標準コントロールはすべて除外 |
| ユーザー情報 | user-info__headerのみ。プロフィール・画像・本文リンクは対象外 |
| 投稿詳細／返信履歴 | post-modal__toolbar、および詳細カードの固定post-top。本文・フッターは対象外 |
| 投稿オーバーレイ | compose-modal__headerのみ。キーボードの可能性、送信／アップロード中、OSファイル選択中は無効 |

button/link/input/textarea/select/video/audio/summary、role=button/slider、contenteditable等を指の起点にした場合は開始しない。日時帯のReply/Quote等も通常のボタン操作を維持する。絵文字ピッカー、フォロー確認、NossKey承認画面にスワイプ機能は追加しない。

## 共通処理と判定

src/modal/swipe.tsに方向・距離・透明度・終了距離・キーボード判定、useSwipeDismiss.tsに共通HookとDOMイベント／アニメーション制御を配置。各モーダルは開始セレクター、終了callback、必要な開始条件だけを渡す。

Touch Eventsを使用する。単指で10px以上、下移動が横移動の1.25倍以上なら方向を確定する。最初の有意な移動が上／横／曖昧な斜めなら、その指では開始し直さない。小さな移動はタップのまま。移動中に上へ戻した場合もtranslateを負値にしない。離した時の最後のmove距離が120px以上なら終了、未満なら復帰する。速度だけでの終了は行わない。

開始候補になる前の本文スクロール・コントロール操作にはpreventDefaultしない。touchstartはpassive。各dialogのHook初期化時（touchstartより前）にcapture touchmove/endを非passiveで一度だけ登録し、終了時に解除する。採用中の指がないイベントは即座に処理を抜ける。下方向が成立してcancelableな場合だけpreventDefaultする。途中で非cancelableとなった場合は終了せずキャンセルする。全画面にtouch-action:noneは付けない。固定ヘッダー／画像に限りpan-x pinch-zoomと選択抑制を適用し、動画には適用しない。画像はネイティブドラッグと画像長押しUIとの競合を抑える。

Touch Eventsのcancel、複数指、blur/非表示、resize/orientationchange、viewportの変化で復帰／リセットする。次の操作が来ても古い候補やobserverを残さない。Pointer Eventsを併用して二重処理する構成にはしない。

参考：[TouchEvent](https://developer.mozilla.org/en-US/docs/Web/API/TouchEvent)、[touch-action仕様](https://www.w3.org/TR/pointerevents3/#the-touch-action-css-property)、[VisualViewport](https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport)。

## 描画と終了

指の移動はReact stateへ入れず、requestAnimationFrameでdialogのCSS変数を更新する。CSSの個別translateとopacityを使うため、投稿フォームの既存transform:translateY(-50%)やレイアウトを上書きしない。ドラッグ中はtransitionなし。本体と::backdropのopacityを距離に応じて下げる。

- 確定：指を離した位置から約250msで下へ移動・透明化。
- キャンセル：約200msで移動量0・本体／背景のopacity 1へ復帰。
- 終了位置：離した時のgetBoundingClientRect（現在位置・高さ）とinnerHeight、visualViewportの高さ＋offsetTopから画面下へ抜ける距離を計算する。固定pxの移動量ではない。
- transitionendのtranslate完了時に既存の終了callbackを1回だけ呼ぶ。イベントが来ない場合はduration+80msの有限なアニメーション終了用fallbackを使う。これはスクロール位置補正のタイマーではない。
- アニメーション中もdialogをopenのまま保持する。body固定・動画・詳細履歴を先に解放しない。
- 終了／復帰中はクリック・キー・cancelを抑制し、子要素のヒット操作を無効化する。重複終了しない。
- コンポーネント終了・強制画面遷移時はframe/timer/listener/observerを解除し、遅いcallbackを呼ばない。
- reduced-motionでは終了／復帰アニメーションを省略。ドラッグ操作自体は利用可能。

## 重なり・スクロール・フォーカス

native top layerのヒットテストで最前面のdialogだけを開始対象にする。別dialogが開けばopen属性／DOMの監視で進行中のジェスチャーをリセットする。NossKey承認中に背後の詳細を動かしたり、承認画面をスワイプで閉じたりしない。

スワイプ共通処理はbody固定やscrollTo、フォーカス復元を再実装しない。終了callbackが既存のアンマウント／close処理へ進み、各モーダルの所有権に応じたcleanupが元の画面を復元する。本文のscrollTop、詳細参照履歴、新着保留の既存処理は維持する。背景タップ・Escape・×は従来の処理を維持し、スワイプの途中や終了前に外部から強制終了した場合もcleanupで解放する。

## 動画

video要素全体を起点から除外する。ネイティブShadow DOM内のシーク・音量・全画面ボタンを座標で推測して避ける方式は採用しない。透明な上余白だけが開始領域で、動画もsurfaceもdialogと一体で移動する。画面内に収めるため動画の最大高さからその24pxを差し引く。白枠は追加しない。

document.fullscreenElement／iOSのwebkitDisplayingFullscreenを確認する。再生中も安全領域で開始可能。キャンセルでpause/loadを呼ばず、確定後の既存MediaModal cleanupで停止・src除去・loadする。

## 投稿フォーム

フォーカス中の編集要素、layout viewportとvisual viewport／初期寸法との差、ピンチ倍率を組み合わせる。textarea等にフォーカスがあれば、フローティング／ハードウェアキーボードでも安全側で無効化する。viewport情報なし・不正値・倍率差・大きな高さ差も無効。アドレスバー程度の小さな差だけではキーボードと判定しない。フォーカスやviewportがドラッグ途中で変わればキャンセルする。キーボードの厳密な可視状態を公開する共通ブラウザーAPIではないため、実機確認を要する。

投稿フォームはスワイプ確定時にも×／背景終了と同じonCloseを実行し、clearTargetで返信・引用対象を解除して通常投稿モードへ戻る。本文・添付URLは保持する。Escapeによる対象解除、送信成功、ファイル選択キャンセルの処理は変更しない。スワイプ中断・復帰ではonCloseを呼ばず、対象も保持する。

## 変更ファイル

- src/modal/swipe.ts、swipeListeners.ts、useSwipeDismiss.ts：共通処理と事前登録
- src/styles/modal-swipe.css：追従・背景・終了／復帰・reduced-motion
- src/components/MediaModal.tsx、PostDetailModal.tsx、UserInfoModal.tsx、Composer.tsx：Hook接続とフォーム終了処理
- src/styles/media-modal.css：動画の安全領域と画面内最大高さ
- tests/swipe-dismiss.test.ts：方向・閾値・復帰・幾何計算・キーボード・対象範囲の回帰
- tests/swipe-modal.html、swipe-modal-narrow.html、swipe-modal.tsx：通信なしの実コンポーネント検証ページ
- README、当記録

## 最終仕様と検証（2026-11-07）

一時的な診断機能は完全撤去した。src/main.tsxの既存の通信診断・通信エラー履歴は維持する。タッチ前のdialogリスナー登録、cancelable=false時の中断、最前面判定、既存終了callbackは変えていない。調査の経緯は[swipe-dismiss-diagnostics.md](swipe-dismiss-diagnostics.md)に記録する。

投稿フォームのスワイプ専用preserveTarget引数は撤去済み。×／背景と共通のonCloseをアニメーション完了後に一度だけ実行し、返信・引用対象を解除する。下書き本文・添付URLは保持し、中断／復帰時には対象を解除しない。Escapeの既存対象解除、送信成功、ファイル選択キャンセルは変更していない。

利用者のiPhone Safari実機では画像・投稿詳細の即座の下スワイプ、cancelable=true、preventDefault成功、dismiss、Hook／リスナー解放を確認済み。以下のPC Safari検証は合成Touchイベントであり、実機確認とは区別する。

ブラウザー検証ページtests/swipe-modal.html／swipe-modal-narrow.htmlでは通常・こたつ両テーマで縦長／横長画像、白枠ごとの移動、本体／背景opacity、短いスワイプの復帰、方向除外、複数指、touchcancel、resize、終了前のdialog/body固定保持とスクロール復元を確認する。ローカルMP4を再生してvideo本体の除外、キャンセル時の再生継続、確定後の停止／src解放を確認する。詳細本文の除外・scrollTop・履歴、重なり、模擬NossKey承認優先、編集フォーカスでの無効化、返信／引用対象解除・下書きURL保持、一回終了、fallback・dispose・reduced-motionも確認する。

tests/swipe-listeners.test.tsは事前登録、passive/capture指定、非対象操作非干渉、反復登録解除、複数dialogの独立した寿命を検証する。共通UIテストでも実Hookのタッチ前登録、登録数、非対象move、キャンセル不能move、解除を確認する。

iPhone実機で未確認：ユーザー情報、動画の安全領域と標準シーク／全画面、投稿フォームのキーボード／ファイル選択／下書き、ピンチ、回転・safe area、NossKeyの実承認、今回の診断撤去後の再確認。PCの合成イベントはtrusted Touch入力、OS動画コントロール、ソフトキーボード、実際のWebAuthn承認を再現しない。公開リレーへのテスト投稿は行わない。

最終検証：npm test 403件成功（診断専用5件を撤去）、npm run build成功（既存の500kB超チャンク警告のみ）、git diff --check成功。Safariの1025px／320pxで共通モーダルUIテストがPASS。通常の投稿UIテストも×／Escape／背景・送信成功／失敗・フォーカス／スクロール復元で成功。src・tests・distを検索し、一時診断の識別子・パネル・起動コードが残っていないことを確認した。
