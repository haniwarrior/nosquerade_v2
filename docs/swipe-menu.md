# 投稿カード左スワイプメニュー：第1段階

以下は初回実装の記録。コピー・移動は「第2段階」、現在の低評価追加仕様は末尾「低評価の追加」を参照。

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

## 第2段階：コピー・移動と全画面対応（2026-12-05）

### メニューと対象

外側イベント原本をSwipeMenuCardのnoteへ明示して渡す。PostFooterがRepost先を解決していても、操作対象はラッパー自身であり、参照先へ置き換えない。ホーム／自分宛てTL、PostDetailModal（Reference一覧を含む）、UserPageの投稿、EventPageの取得済みカードに同じwrapperを使用する。プロフィールカード、取得中／未発見の案内、内側プレビューには設けない。

MENU_WIDTHを120pxへ変更。44pxの円形2個＋8px gap＋左右約12pxの余白で、コピー⧉／移動↗を順に並べる。移動も既存と同じUnicode記号によるアイコン表示を使い、画像・ライブラリは追加しない。CSSとWAAPIは同じ定数を使い、反動8px、260ms、開く判定32px、タッチ開始28px、PC右端12pxは維持する。

### コピー

swipeCopyValueは既存npubとencodeEventLinkを使用。neventには実IDとkindだけを含め、author／relay／nostr:は付けない。JSONは保持中のイベント原本をJSON.stringify(event,null,2)で整形し、7基本フィールドと原本の追加フィールドを保持する。原本は変更せず、表示用本文やWeakMapに保存された埋め込み証拠を混入させない。新しい取得・署名はない。

Clipboard APIの肯定的完了後だけ成功通知を3秒表示して選択を閉じる。API不在・権限拒否・エンコード失敗はrole=alertで案内し、hexへのフォールバックはしない。選択を開く時に前回通知を消し、失敗後は同じモーダルで再試行できる。連打は抑止し、キャンセル後の遅い結果は通知・画面状態へ反映しない。コピー値やイベントをログ出力しない。詳細の成功通知はnative dialog内に配置してtop layerに隠れないようにする。

### 共通選択モーダルと遷移

SwipeActionModalをコピー／移動で共用し、項目だけ切り替える。compose-modal、modal-titlebar（14px／400／上下8px）、button-neutral、共通影、useSwipeDismiss、watchComposeViewport、modalFocusInput／focusForInputを再利用。説明・プレビュー・飾りは付けない。×／Escape／背景／タイトルから下スワイプでは選択だけを閉じ、メニューを維持する。背景固定は所有者だけが解除し、詳細から開く場合は詳細の固定を引き継ぐ。キャンセル時は押した円形ボタンへ戻し、成功時は閉じるカードの右端ボタンへ戻す。

移動はAppの既存ユーザーページ処理を共有し、イベントには既存useUserRoute.openEventを使用。ページ全体の再ロード、新規タブは作らない。同一パスへのpushを抑止し、note／neventで同じイベントを指す場合も重複履歴を作らない。移動を確定したら選択を閉じ、元メニューの閉じるアニメーション完了後に詳細を閉じて遷移する。画面破棄時は予約した移動も取り消す。ブラウザー戻る／進む、アプリ内戻る、保存済みスクロール位置は既存ルーターで処理する。

### 保留と破棄

選択モーダルはcontroller.protectDismissを使い、自動クローズだけを保護する。選択表示によるcloseAllと追加リースは撤去し、開いたメニューが持つ既存holdUpdatesリースをそのまま維持する。キャンセルではリースを解放せず、成功後の最後のclosing完了で解放する。新しいバッファは作らない。詳細・ユーザーページ・イベントページのcontrollerはno-opリースであり、各画面の既存pauseを取得／解除しない。画面・アカウント・タブ・詳細対象の変更でAppの選択を破棄する。各ページのメニューもキー変更・アンマウントでresetする。

### 検証方法と制約

既存swipe-menu.htmlの通常試験で指追従、方向判定、文字選択、開閉・反動、更新保留、詳細履歴、CW等を確認。?width=320&actions（375／1280、kotatsu併用可）は同じ実Appと署名済みfixtureで、3種類のコピー、拒否後の再試行、各終了操作、5画面、同一ページ履歴抑止、戻る／進む、実スクロール位置、詳細との重なりを試験する。Clipboard APIは模擬し、公開リレーへの投稿・実アカウント署名は行わない。

iPhone Safari実機の指操作、慣性スクロール、ネイティブClipboard権限は未確認。非対応・非HTTPS等でClipboard APIが利用できない場合はエラー案内とし、旧式コピーへは切り替えない。

第2段階の最終結果：`npm test` 778件成功、`npm run build`成功（既存のZap dynamic importと500kB超チャンクの警告のみ）、`git diff --check`成功。コピー・移動のUI試験と既存ジェスチャー試験は、それぞれ320/375/1280px×通常/こたつの6条件で成功。5画面、Clipboard拒否後の再試行、選択中の新着保留、各キャンセル操作、タイトルの実測中央配置、戻る／進む・実scroll位置・フォーカス復元を確認。マウスでの2ボタン・共通モーダル外観も確認した。Clipboardは模擬、タッチは合成イベントである。commit・push・デプロイは実施していない。

## 選択モーダル中のメニュー維持

原因はSwipeActionModal開始時のcloseAll、および共通dismissの別dialog監視と外側操作監視だった。controllerにリースとは独立した有界なdismiss保護を追加し、選択中のpointer／click／Escape／scroll／resize／別dialog検知を背景メニューの操作として処理しない。native dialogのinertで背景操作を遮断し、カード側でも保護中のジェスチャー・右端・円形ボタン操作を拒否する。本文・デザイン・コピー内容・遷移先は変更しない。

キャンセルは保護のみ解除する。bodyの復元scrollとフォーカス移動が終わる2フレームまで保護を残し、同じ背景クリックをメニュー側で二重処理しない。押したコピー／移動ボタンにフォーカスを戻して再操作できるようにする。コピー失敗時は選択・メニューの両方を維持する。

成功時だけcloseAllで既存WAAPIのclosingを開始する。移動はcontroller.afterClosedから実際の完了通知に接続し、固定時間の別タイマーは使わない。reset／forgetでは完了コールバックを取り消し、選択の破棄も通知する。詳細終了、画面遷移、アカウント変更、pagehide等ではキャンセルと区別して両方を破棄する。

TLは選択用の追加リースを取得しない。開く→選択→キャンセル→再選択の間は同じメニューリースを維持する。最後のclosing完了でのみ通常の保留制御へ戻り、body固定中の強制終了でも固定前の論理scroll位置で先頭かどうかを判定する。詳細・各ページのno-opリースは維持する。

維持仕様の検証：全780件の自動テスト、ビルド、差分チェックが成功。5画面を含む選択UI試験は320/375/1280px×通常/こたつの6条件で成功。選択中の実transform維持、各キャンセル後の再操作・同じ円形ボタンへのfocus、コピー失敗後の維持、成功時の8px反動、閉じる完了後のSPA遷移、単一リース、pagehide／詳細終了／アカウント変更時の両状態破棄を確認した。実ブラウザー操作でも1回目のEscapeは選択のみ、2回目はメニューが閉じることを確認。実機iPhoneの指操作・慣性スクロールは未確認。

## 低評価の追加（2026-12-05）

ログイン中の他者の外側カードには👎／⧉／↗の3ボタンを配置する。44px円形・gap8pxは共通で、RATING_MENU_WIDTH=172、既存の2ボタンはMENU_WIDTH=120。各MenuEntryがwidthを保持し、指追従・WAAPIの到達位置・CSSを同じ値にする。28pxのタッチ開始領域、32px確定、260ms・8px反動、reduced-motionは変更しない。RatingViewerContextとApp、永続ストレージの各層で自分への評価を拒否する。

対象はホーム、自分宛て、詳細、Reference一覧、ユーザーページ、イベントページの既存外側カード。Repostは外側の投稿者が対象であり、内側の著者へ変更しない。選択は既存SwipeActionModalを共用し、キャンセルはメニュー維持、成功は既存アニメーションで閉じる。コピー・移動の形式や経路は変更しない。

黄色5点または赤で共通RatingWarningModalへ移行する。警告開始前に元controllerのretainで保留リースを確保し、元メニューのclosingと重なるよう引き継ぐ。Appが警告のリースを所有し、最後の警告終了・画面破棄で一度だけ解放する。詳細等のno-opリースと既存pauseはそのまま。新しい受信バッファは作らない。

警告は×・背景・Escape・native cancel・下スワイプで終了しない。明示操作の成功後だけポイントを消去し、保存失敗なら警告を維持する。フォロー解除は既存FollowControllerと確認／再試行ダイアログ、ミュートは既存MuteUpdateControllerのNIP-44非公開追加を利用する。アカウント・画面切替時はUIと保留を破棄し、遅い結果を別アカウントに反映しない。

保存・解除・通信の詳細、試験手順と実機未確認事項は[downrating.md](downrating.md)を参照。

## naddrコピー・移動（2026-12-07）

コピー項目は「投稿者のnpub」「イベントID (nevent)」「イベントアドレス (naddr)」（生成可能時のみ）「イベントJSON」の順。通常は3件、座標参照可能なら4件。半角括弧と前の半角空白を使用する。neventは従来どおり原本ID+kind、naddrは原本kind/pubkey/identifierで、author・relayの推測付加やnostr:接頭辞、Web URLは加えない。

swipeAddressが既存replaceableKind/addressableKind/validCoordinate/encodeCoordinate/decodeAddressReferenceを共用する。通常Replaceableは空identifier、Addressableは最初のdタグ（省略時はNIP-01の空identifier）を保持する。不正dタグ・公開鍵・UTF-8、TLVの255バイト超過等で生成できない場合は項目を出さない。日本語・空白・コロンは正規化しない。コピー要求時の生成失敗はエラーとし、別形式へ黙って変更しない。

swipeEventDestinationも同じ生成判定を使い、生成可能なら/naddr、不可なら従来/neventへSPA移動する。同じ座標への移動で履歴を重複追加せず、固定ID参照と座標参照は区別する。成功通知はneventが「イベントIDをコピーしました」、naddrが「イベントアドレスをコピーしました」。Clipboard成功後だけ閉じて通知する。失敗再試行、キャンセル、フォーカス、スワイプ終了、更新保留と低評価機能は変更しない。生成/コピーだけではREQを発行しない。

検証結果（2026-12-07）：`npm test` 804件成功、`npm run build`成功、`git diff --check`成功。既存の大きなchunk/静的・動的import混在警告は残る。実App＋署名済みローカル模擬リレーでnaddr直接ページ・再読み込み、ログイン/ゲスト/認証失敗、30023記事/30078未対応、320/375/1280px、通常/こたつ、4項目のコピー失敗再試行・成功通知・同一座標移動を確認した。既存nevent起動の座標取得試験はpreview1回・起動中破棄0回。既存5画面メニュー試験（320pxこたつ）も成功。ローカルViteでroot/note/nevent/naddrのHTTP 200・同じHTMLを確認。これらは模擬環境の結果であり、公開リレーの最新版保証・本番Cloudflare・iPhone Safari実機の確認ではない。公開イベント投稿/実Signer/デプロイは実施しない。
