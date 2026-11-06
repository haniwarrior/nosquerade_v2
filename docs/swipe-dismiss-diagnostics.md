# iOS Safari PWA：下スワイプ不動作の調査（2026-11-06）

## 現在の状態（2026-11-07）

利用者の実機ログにより、画像・詳細・ユーザー情報すべてでstartと方向判定は成功し、方向確定moveのcancelable=falseで中断する経路が確認された。押さえてから動かすと方向確定前にtrueへ変わり成功した。以下の初期調査は0ba3931までの旧実装の記録であり、現在は登録方式を修正済み。

現在の順序はhook.attach → listeners.added（reason=prebound-before-touchstart）→ start.adopted → gesture.adopted → moveである。touchmove/endはdialogへ事前登録し、gesture.releasedは指の追跡解除、listeners.removedはHook終了時の解除を表す。touchstart中にdocumentへ追加する処理はない。画像専用surface全体にtouch-actionを指定する。cancelable=falseの強制継続は行わない。

実機再確認：診断ONで同じ画像の中央と白枠から即座／約1秒後の下スワイプを各3回、詳細の日時帯、ユーザー情報のタイトル帯でも比較する。最初の方向確定moveのcancelable、preventDefaultのattempted/prevented、paint、end.decision、dismissを確認する。本文スクロール、動画操作、重ねたモーダル、診断OFFでも比較する。診断ONだけで成功する場合はその差も記録する。

npm test 408件・本番ビルド成功。SafariのPC／320pxの共通モーダルテスト成功。診断ページではタッチ前の一度だけの登録、非対象操作のdefault非抑制、Hook終了後の解除も検証する。これらは合成イベントでありiPhone実機PWAでの改善確認は未完了。

## 初期調査範囲（履歴）

feature/swipe-dismiss-modal（調査前d6c95db）で実施。今回は診断追加だけであり、不具合の根本修正は行わない。120pxの確定距離、10pxの方向判定、250/200msのアニメーション、既存の終了用fallback、touch-action、passive／capture設定、リスナーの登録タイミング、top layerの判定方法、モーダルの終了条件は維持した。新しい強制終了・再試行・位置補正は追加していない。

iPhone実機／PWAを操作できる環境はない。利用者からの「画像によって不動作、触れて少し待つと反応する場合がある」「詳細・ユーザー情報は反応しない」を観測事実として扱う。再デプロイで解消しなかったことだけを根拠に、キャッシュや配信の問題とは判断しない。

## コードで確認した事実

### 開始領域とDOM

| モーダル | Hookのselector | DOM・除外 |
| --- | --- | --- |
| 画像 | .media-modal__surface | div内にfigure.media-modal__photo、その中にimg。白枠はfigure。外側dialog自体からは開始しない |
| 動画 | .media-modal__surface | 上側の24px余白のみ。video全体は操作要素として除外 |
| 詳細 | .post-modal__toolbar, .post-card--detail > .post-top | toolbarには戻るbutton・h2・閉じるbutton。日時帯内のバッジbuttonは除外。本文は対象外 |
| ユーザー情報 | .user-info__header | div内にh2・閉じるbutton。プロフィール行と画像は対象外 |
| 投稿フォーム | .compose-modal__header | headerの閉じるbuttonは除外。編集フォーカス・viewport差・送信等の条件も評価 |

根拠はsrc/components/MediaModal.tsx、PostDetailModal.tsx、UserInfoModal.tsx、Composer.tsx。selectorと現在のDOMの静的な不一致は見つからなかった。ただし実際に触れた要素が開始領域かは別で、モーダル本体全体からの開始ではない。e.targetがElementでない場合は現在の実装では採用しない。

### イベントの流れ

src/modal/useSwipeDismiss.ts：

1. dialogにtouchstartを**bubble・passive:true**で常設。
2. top()、canStart、単指、target.closest(handle)、操作要素除外を通過すると候補にする。
3. そのtouchstart内でdocumentへtouchmove/endを**capture:true・passive:false**で追加。touchcancelと二本目検出も追加。
4. 最初の有意な移動で方向を固定。下方向でなければreset。
5. 下方向が成立しても**touchmove.cancelable=falseなら即座にabort(false)**。終了判定には進まない。
6. cancelableならpreventDefault()を呼び、claimしてrAFでCSS変数を更新する。現状はpreventDefault後のdefaultPreventedを採用条件にはしていない。
7. touchendで直近のmove距離を判定。settle後、既存callbackへ進む。

document capture moveは子要素のbubbleハンドラーより前に実行される。ただし候補採用まで登録されていないため、開始前のdocument moveは元実装では観測できない。診断用の常設**passive**観測によって、この区間と本体ハンドラー受信区間を区別する。

reset／settle／Hook cleanupで同じ関数・capture:trueを指定してremoveする。静的調査で解除条件の不一致や明らかな無制限増殖は見つからなかった。候補破棄後は本体のtouchendリスナーもなくなるため、「documentのendはあるがend.receivedがない」は既に候補が破棄された場合にも発生する。

### touch-action・標準ジェスチャー

src/styles/modal-swipe.cssでpan-x pinch-zoomを固定ヘッダーと画像figureへ指定している。media-modal__surface全体や外側dialogには指定しない。画像の縦横比・余白によって実際の起点がimg／figure／surface／dialogへ変わり得る。全画像の不一致をこれだけで説明できるとは断定しない。

標準スクロール判定とイベントキャンセルの可否はブラウザーが決める。passive:falseを渡したこと自体は、受信イベントのcancelable=trueを保証しない。

### top layer・中断

現在のtop()は、**innerWidth/2・innerHeight/2のelementFromPoint().closest('dialog')が対象dialogと一致するか**で判定する。実際のタッチ位置やvisualViewport中心を使っていない。iOSのビューポート／backdropヒットテストでもこの前提が成立するかは未確認。これがfalseなら、開始時だけでなくmove・end・observer・終了時にも拒否／リセットされる。

単指でない、方向拒否、追跡中Touch消失、noncancelable、touchcancel、blur、非表示、resize／orientation、viewport変化、キーボード条件、top()不一致等で中断する。MutationObserverはbody配下のchildListとopen属性を監視するが、**DOM変更そのものではなく、その後のtop()不一致で中断**する。

Reactの通常再レンダリングだけでHookが再登録される依存関係ではない（refとenabled）。onDismiss等はlatest refを使う。enabled変更・アンマウント・StrictMode probe等ではcleanupが実行される。実機で何が起きたかはhook.attach/cleanup/detachで識別する。

### CSS描画

paint()は--swipe-y、--swipe-opacity、--swipe-dimを更新し、data-swipeで個別translateとopacityを適用する。フォームの既存transformは維持する。iPhoneでCSSの計算値は正しいが画面描画だけ追従しない可能性はまだ除外できない。診断では指定値・inline値・computed translate/transform/opacity・backdrop opacity・矩形を記録する。**計算済み矩形の変化は実際の画素描画を証明するものではない**。

## 仮説と優先順位

### A：動的なdocument touchmove登録とキャンセル可否（最優先）

現在の登録方式は、WebKitの過去の報告と一致する。

- [184251](https://bugs.webkit.org/show_bug.cgi?id=184251)：touchstart内でdocumentへ追加する非passive touchmoveがキャンセル不能になる報告。
- [185656](https://bugs.webkit.org/show_bug.cgi?id=185656)：動的リスナーの最初の1～2イベントがキャンセル不能となり、DOMへのアクセスで差が出るという報告。
- [184250](https://bugs.webkit.org/show_bug.cgi?id=184250)：関連の修正済み報告。関連する185656は別に残されている。
- [Touch Events Level 2：cancelability](https://w3c.github.io/touch-events/#cancelability)：非passiveリスナーの有無とキャンセル不能イベントの関係。

これらは主に2018年の報告で、利用者の現在のiOSが同じ不具合を持つという証明ではない。ただし、アプリには「少し押さえてから開始する」タイマーがないため、押さえる時間で結果が変わる症状はネイティブのジェスチャー判定・イベント領域更新の仮説と整合する。

確認条件：同じ画像・同じ起点で、すぐ動かした場合だけmove-not-cancelable、待った場合はpreventDefault attempted=true / prevented=trueとなるか。firstMoveMsと最初のcapture moveを比較する。

### B：top()が本来の最前面モーダルを拒否する

詳細・ユーザー情報が全く反応しないこと、および大きさ／viewport状態で差が出ることを説明し得る。現時点では実測なし。

確認条件：start.rejected reason=center-hit-not-this-dialogとtop.rejectedのprobeX/Y・hit・hitDialog・viewport寸法。NossKey等がない状態で、実際に見える対象dialogが拒否されるか。viewport offsetTopとタッチ座標も比較する。

### C：実際の起点・CSS・中断条件の差

起点がボタン、本文、外側dialogなら仕様どおり拒否される。ヘッダーのh2／帯の余白からも拒否されるかを分ける。start.adoptedの後にviewport.changed、observer-top-lost、hook.cleanupがある場合は別の中断経路。paintがないか、あるが値が反映されないかも分ける。

## 診断モードの使い方

調査コードを含むビルドへ反映後、プレビューのホームURLへ **?swipeDiagnostics=1** を付けて開く。DEV専用にはしていないため、Cloudflareのビルド済みプレビューでも使える。既存の別queryがある場合は&で追加する。

例：プレビューのホストをそのまま使い、末尾を `/?swipeDiagnostics=1` とする。今回はcommit・push・デプロイを行っていないため、既に公開されているd6c95dbのプレビューへqueryを付けるだけでは診断コードは追加されない。

1. iPhone Safariで診断付きURLを開き、「スワイプ診断 ON」を確認する。
2. PWAの比較は、必要ならその診断付きURLをホーム画面へ追加して起動する。既存のPWA開始URLは自動変更しない。起動後にON表示がなければ診断は有効ではない。
3. 画面左下の診断を開き「クリア」。ケースごとに記録を分ける。
4. 画像Aで「触れた直後に下へ」「同じ起点で約0.5秒待って下へ」をそれぞれ3回。次に反応しない画像Bでも同じ操作。画像の中央と白枠も分ける。
5. 詳細は固定タイトル中央／日時帯のボタンでない所、ユーザー情報は上部タイトル中央から試す。×やバッジからは試さない。
6. Safari通常タブとPWA、アドレスバー状態、縦横回転を分けて比較する。動画は後回しでよい。
7. 指を離すとモーダル内に短い結果が出る。失敗しても×で閉じ、左下の「診断をコピー」からJSONを取得する。Web Inspectorは不要。
8. queryを除いて完全に再読み込みすると診断は無効になる。SPA遷移だけではそのページの診断状態は変わらない。

### 読み取り表

| 記録 | 意味／次に確認すること |
| --- | --- |
| document.capture.touchstartだけ | Hook未登録、伝播中断等を調べる。hook.attachと対象modal番号を確認 |
| start.rejected / handle-not-matched | 実際のtargetと指定selectorを比較 |
| start.rejected / control-target | 操作ボタンからの起点。帯の空き部分で再試行 |
| target-not-element | 非Elementが渡っている。start.receivedの#text等を見る |
| center-hit-not-this-dialog | 中央点によるtop判定に失敗。hit/hitDialog/viewportを比較 |
| start.adopted → listeners.added → move-not-cancelable | 動的登録・UAジェスチャー判定の有力な証拠。document capture moveとfirstMoveMsを比較 |
| preventDefault.skipped / attempted=false | cancelable=falseのため、現行コードが呼び出していない |
| preventDefault / attempted=true / prevented=false | 呼び出したがキャンセル効果なし。UA側の扱いを調べる |
| viewport.changed → cancel | viewport変化による明示中断 |
| observer.check → top.rejected → observer-top-lost | DOM変更後のtop判定で中断。DOM変更だけが理由ではない |
| hook.cleanup / detach | Hook終了。通常の再描画と区別する |
| paintのrequestedY>0、translate=noneやcomputedOpacity=1 | CSS適用／上書きの疑い。inline値とtranslateSupportedも確認 |
| end.decision / closing=false | 終了判定には到達したが閾値未満 |
| end.decision / closing=true → dismiss | 終了経路まで進んでいる。実表示・既存cleanupとの関係を調べる |

## 診断による影響と個人情報

通常時は診断UI、診断用documentリスナー、style計測、記録を初期化しない。URLで明示的に有効にしたページだけ、上限240件のメモリリングへ保存する。move系は最初の3件と最大約10Hzへ間引く。永続保存・外部送信・追加REQはない。

記録するのは静的allowlistのタグ／クラス、指の相対座標、イベントのtrusted/cancelable/defaultPrevented、処理分岐、CSS・viewport数値。ID、任意のクラス、aria-label、textContent、data属性、src/href、投稿本文、公開鍵、秘密鍵、署名・イベント・ストレージは記録しない。NossKey承認内部は観測しない。スキーマ外フィールド、URL、64桁hex等も除外する。

**観測がタイミングを変える可能性は残る。** WebKitの報告にDOM操作で差が出る記述があるため、診断表示とhandleのcomputed styleプローブは指が離れるまで更新しない。documentの診断観測は全てpassiveで、preventDefaultや強制終了を行わない。本体が移動をclaimした後のpaint計測だけは間引いて行う。パネルは既存dialogの絶対配置の小さな表示で、別のtop layerを追加しない。診断ありだけ成功する場合も、その事実を報告する必要がある。

## 変更と検証

- src/modal/useSwipeDismiss.ts：既存の判定と終了経路へ理由付きの観測を追加。登録方式・可否判定は変更しない。
- src/modal/swipeDiagnostics.ts：URL opt-in、passive観測、指を離してからの表示、コピー、遅延CSSプローブ。
- src/modal/swipeDiagnosticData.ts：有効化条件、有限バッファ、記録フィールドとDOMラベルの制限。
- src/main.tsx：明示診断モードの初期化。
- tests/swipe-diagnostics.test.ts：opt-in、上限、機密情報除外、正常時無効の契約。
- tests/swipe-diagnostics-ui.html / .ts / swipe-diagnostics-ui-narrow.html：人工的なcancelable=false、起点拒否、中央hit不一致、paint、cleanupを確認する自己検証。実機の不具合再現とは扱わない。

修正候補は、A/Bが確定すればuseSwipeDismiss.tsのリスナーライフサイクル／top()、CのCSS不一致が確認されればmodal-swipe.css。selectorの実不一致が確認されたモーダルだけ各コンポーネントを検討する。現時点ではそれらの修正は行わない。

npm testは404件成功。npm run build（tsc -b含む）成功、既存の500kB超チャンク警告のみ。独立のlint/typecheckスクリプトはない。git diff --check成功。Safariで診断ON/OFFの自己検証、PC幅で診断ONの既存モーダル検証、320px幅の診断自己検証がPASS。cancelable=false等を人工的に指定したテストであり、実機の問題の再現ではない。PC Safariの合成イベントだけでiPhone PWAの原因確定・改善とは判断しない。

最終確認：`git diff --check`成功。Safari診断自己検証はPC幅でON/OFF、320pxでONがPASS。診断用事前登録・対象外moveの非抑制・全リスナー解除も成功した。
