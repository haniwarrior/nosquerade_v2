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

- src/modal/swipe.ts、useSwipeDismiss.ts：共通処理
- src/styles/modal-swipe.css：追従・背景・終了／復帰・reduced-motion
- src/components/MediaModal.tsx、PostDetailModal.tsx、UserInfoModal.tsx、Composer.tsx：Hook接続とフォームの対象保持
- src/styles/media-modal.css：動画の安全領域と画面内最大高さ
- tests/swipe-dismiss.test.ts：方向・閾値・復帰・幾何計算・キーボード・対象範囲の回帰
- tests/swipe-modal.html、swipe-modal-narrow.html、swipe-modal.tsx：通信なしの実コンポーネント検証ページ
- README、当記録

## 検証結果と制約

`npm test` 399件成功。既存のNIP-07/NossKey署名、通信、アップロード、キャッシュ、モーダル関連テストも実行。`npm run build`（tsc -b含む）成功、既存の500kB超チャンク警告のみ。独立したlint/typecheckスクリプトはない。`git diff --check`成功。

Safariの1025pxと320px iframeで専用ページがPASS。通常／こたつの両テーマで画像の白枠ごとの移動、本体とbackdropの実際のopacity、短いスワイプの復帰、方向除外、複数指、touchcancel、resize、終了前のdialog/body固定保持、スクロール復元を検証した。動画はローカルMP4を実際に再生し、video要素の除外、キャンセル時の再生継続、確定後の停止とsrc解放を確認した。詳細の本文除外・途中scrollTop・参照履歴の戻る、詳細→メディア／ユーザー情報→詳細、前面承認優先、投稿フォームの編集フォーカス時の無効化と下書き／対象保持を確認した。transitionend不発fallback、disposeでの遅いcallback破棄、reduced-motionの即時終了も確認した。

ブラウザー検証は合成したTouch形状のイベントを実際のイベントリスナーへ渡す方式。使用可能なPCの操作ツールはマウス／キー入力のため、**実際の指・trusted Touch入力・iPhone実機・iOS Safari PWAは未確認**。PC Safariの幅変更だけで実機のジェスチャー競合が解消したとは断言しない。合成イベントはOSの動画コントロール、スクロール判定、キーボード、Storage Access／WebAuthn UIを再現しない。公開リレーへの投稿はしていない。

実機では、低速／速い下スワイプの追従、上横斜め・ピンチ・複数指・指の中断、本文の通常スクロール、iOS動画の再生／シーク／全画面と透明余白での終了、キーボード表示／閉じた後／フローティング状態、PWAの回転・アドレスバー・safe area、モーダルを重ねた連続開閉、NossKeyの実承認中の操作隔離、終了後のタイムライン位置とフォーカスを確認する。

作業ブランチを維持し、mainへのマージは行わない。旧版とWayne's Noteは変更しない。

## iPhone PWAの不動作調査

実機で画像の反応差・待ってからのスワイプだけ反応する場合、および詳細／ユーザー情報の不動作が報告された。根本修正を行う前の診断モードと仮説の切り分けは [swipe-dismiss-diagnostics.md](swipe-dismiss-diagnostics.md) を参照。前述の合成イベントPASSは実機の正常動作を保証しない。

## 実機ログに基づく登録方式の修正（2026-11-07）

利用者の実機ログでは、画像・詳細・ユーザー情報で開始と方向判定には成功し、方向確定時のcancelable=falseでmove-not-cancelableとなっていた。touchstart中にdocumentへ非passiveリスナーを追加する方式を廃止し、src/modal/swipeListeners.tsでdialogへ事前登録する。対象外の本文・操作要素ではpreventDefaultしない。touchの対象は開始要素に保持されるため、指が領域外に出てもdialogで追跡できる。ジェスチャー終了時は追跡だけを解除し、リスナー自体はHook終了時に同じ関数とcapture指定で確実に解除する。画像は専用surface全体へtouch-actionを適用し、白枠・読み込み領域でも起点条件を揃えた。動画には適用しない。

cancelable=falseの安全側中断、距離・速度条件、既存cleanup、top layer判定は変更していない。診断は事前登録とジェスチャー解放を別記録にし、既存の明示的opt-inを維持した。

npm testは408件成功。npm run build成功（既存チャンクサイズ警告のみ）。Safariの1025px／320pxで通常・こたつ両テーマの合成Touchテストが成功。縦長・横長画像、動画再生と解放、詳細履歴、前面承認優先、下書き保持を確認した。tests/swipe-listeners.test.tsでタッチ前の登録、非対象イベント非干渉、20回の登録解除と独立した複数dialogの寿命を検証する。診断用UIテストでも実dialogの登録数と解除を検査する。

iPhone実機／PWAのtrusted Touch入力は未確認。即座のスワイプで方向確定moveがcancelable=trueとなること、本文慣性スクロールと動画の標準操作を実機で再確認する。WebKitの過去の報告との一致は、現行OSの同一内部バグの証明ではない。

最終確認：`git diff --check`成功。Safari診断自己検証はPC幅でON/OFF、320pxでONがPASS。診断用事前登録・対象外moveの非抑制・全リスナー解除も成功した。

## 投稿フォーム終了時の対象解除（2026-11-07）

以前のonClose(preserveTarget)によるスワイプ専用の対象保持を撤去した。ComposeOverlayのonCloseを引数なしに統一し、useSwipeDismissへ直接渡す。アニメーション完了後の既存終了経路・スクロール／フォーカス復元はそのまま使用する。署名・送信やアップロード処理には変更なし。

回帰UIテストでは返信・引用それぞれで、短いスワイプの対象保持、確定とアニメーション中の保持、終了callback一回、終了後の対象解除、再表示での通常モード、下書きと添付URL保持、スクロール復元を確認する。

検証結果：npm test 408件成功、npm run build成功（既存チャンクサイズ警告のみ）、git diff --check成功。PC Safariの1025px／320px合成Touchテストで返信・引用の解除と下書きURL保持・中断時保持・一回終了を確認。既存投稿UIページでも×／Escape／背景、成功／失敗、フォーカスとスクロール復元が成功。iPhone実機の指操作は今回未確認。公開リレーへの実投稿なし。
