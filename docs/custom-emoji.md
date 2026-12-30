# カスタム絵文字の読み込み・投稿・Reaction

## 受信リアクションと設定一覧の拡大表示

ReactionBody は reactionContent で表示に変換した ❤️ と 👎、unicodeEmoji で判定した単一絵文字、kind:7 自身の有効な NIP-30 タグから描画した画像に対応する。ZWJ や肌色などを含む文字列は分割しない。kind:1・1111 等の本文と記事の Markdown 本文でも Unicode と NIP-30 の絵文字を拡大できる。Markdown のコードとリンク、プロフィール、フッターの送信ボタンには適用しない。設定は CustomEmojiGrid の既存の閲覧用セルを使う。

EmojiPreview.tsx はピッカー、kind:30030、設定一覧、受信 Reaction で位置計算と ReactionPress を共有する。マウスはホバー、タッチは500ms長押しで開き、8px超の移動、スクロール、pointercancel、離脱で解除する。長押し後のクリックを抑止し、短いタップを維持する。プレビューは同時に1つで、操作中だけスクロール等のリスナーを登録する。

画像は短辺128pxを目安に長辺を比例して伸ばし、表示領域に収まるまで等比縮小する。背景枠は画像の各辺に8pxの余白を加える。ピッカーは従来のパネル内配置を維持し、カードと設定一覧は手動 Popover で上端・左右端と安全領域を考慮する。リレー取得は追加せず、読み込み済み画像の currentSrc とブラウザの画像キャッシュを利用する。画像配信元のキャッシュ条件によっては HTTP 再照会があり得る。失敗した画像は拡大せず、拡大側だけで失敗した場合も同じ画像要素では繰り返し読み込まない。

## セットカードと本人リストへの追加

[NIP-51](https://github.com/nostr-protocol/nips/blob/master/51.md) のkind:30030を、通常カードと埋め込み共通のEmojiSetBodyで表示する。単一のdと著者から座標を検査し、titleが空・不正ならdを使う。本文や暗号文は描画しない。[NIP-30](https://github.com/nostr-protocol/nips/blob/master/30.md) のemojiタグは既存のeventEmojisで順序を維持し、重複・無効URL・別座標を除外する。CWとミュートの内側に置き、共通グリッドの表示領域へ入ったセルのみ画像を生成する。画像失敗時はカード上にshortcodeを残す。最大256件で長い一覧は内部スクロールとし、追加ボタンは一覧の外に置く。外側の本文省略では埋め込み単位で扱う。

- カード上の拡大表示は共通グリッドから手動Popoverで開く。画面の安全領域とセルの上下の空きを比較し、上に収まらない場合は下に配置する。親のスクロール・省略領域を変更せず、スクロール時には閉じる。
- note/neventは固定版、naddrは共有EventRepositoryの座標取得を使用する。返信はkind:1111のA/K/Pとa/e/k/p、引用は固定版のIDまたは座標をqに指定する。kind:16の固定版は署名済み原本を埋め込み、最新版はaと空contentを使う。NIP-70保護時は固定版の埋め込みと元イベント再送を禁止する。Reactionはkind:7のe/p/k/a、Zapは対象IDと座標を共通の検証経路で扱う。
- 表示中は保持済みの本人リストだけで公開aタグを確認する。追加操作では共有の署名ロックを取り、read先に有限照会する。既存リストは一部リレーが未応答でも、署名前後の両方で同じ検証済み原本が取得でき、保持済み原本より古くない場合に更新する。新規作成は両照会とも取得先の省略や不正応答がなく、全read先で未登録を確認し、保持済み原本もない場合だけ。既登録なら署名・公開しない。
- contentは復号せず保存し、タグの順序や追加情報を保持して末尾にaを1件足す。署名結果の内容・本人・日時・ID・署名を照合し、原本を再照会する。変化時は再操作を求める。最終照会後に他端末が書き込む競合やread先で観測できない更新は防ぎきれない。公開失敗後の再利用は同一セッション・同じ原本IDと座標の署名済みイベント1件に限定する。
- write先から1件以上の肯定OKを得た後、表示中の検証済みセットと既存キャッシュで再構成する。未取得の他セットや12セット・256件上限による部分反映、256KiB超過や保存失敗は公開結果と分けて知らせる。端末保存に失敗した場合もセッション中は確認済みの原本で登録判定する。不足分は設定から再読込できる。設定同期は読み込み済みフラグだけを扱う。

検証には tests/emoji-set.test.ts、tests/custom-emoji-network.test.ts、tests/emoji-set.html?width=320&kotatsu を使用する。以下は既存機能の開発記録。

2026-11-15。feature/custom-emojiで実装。NIP-30 / NIP-51の公開タグのみを扱い、リストの編集・公開やprivate contentの復号は行わない。

## 既存処理と役割

- 表示・画像URL検証はsrc/post/body.tsのsafeEmojiUrl / emojiTagsとPostBodyを再利用。HTTPSの公開ホストのみで、認証情報・IP/ローカル宛先・危険なスキームは拒否する。
- src/emoji/data.tsはshortcode、正規化したURL、任意の30030座標、タイトル・元イベントIDを保持する。投稿とReactionで共用する。
- 通信は既存replaceableQueryとrx-nostr接続を拡張。既存のlatestEvent（created_at降順、同時刻はIDの辞書順）と署名/ID/時刻/サイズ検証を利用する。追加の常時購読・ポーリング・リレーヒント探索は行わない。
- 投稿フォームは共通ComposerForm/Controller、Reactionは既存の署名・公開・肯定的OK・変更後の旧イベント削除・状態保存を使用する。本文の既存NIPタグや添付を再構築しない。

## 手動取得と上限

設定トップの「カスタム絵文字を読み込む」から、自分のkind:10030を取得する。直接emojiタグと、有効な30030:pubkey:d座標のaタグを解析する。参照先は他人の作成セットにも対応し、authors/kinds/#dで有限取得する。dは1件で座標と一致する必要がある。無効な参照・shortcode・URLは除外する。

- 現在のreadリレー最大8。NIP-11のlimit/購読数/メッセージサイズ/ID長を尊重する。
- リスト1回＋セット最大12回、1セットずつ取得。全体45秒、各取得8秒、各リレーの候補limit最大3。最初の検証済み候補から10030は最大1.2秒、30030は最大0.5秒で締め切る。全リレーが完了すれば即終了する。すべての候補がすぐ届く場合、無応答先が混じっても追加待ちは最大約7.2秒。購読枠を増やさず、候補なしの要求には元の期限を使う。
- 利用定義最大256件、署名済み原本はリスト＋セット合計最大13イベント/256KiB。タイムラインの履歴90＋10と保持枠は変更しない。
- 画像グリッドは検索/ページ切替式で1ページ24件。カスタムタブ・設定の一覧が閉じているときは絵文字画像を生成しない。表示ページの画像はloading=lazy、失敗時はshortcodeを表示する。

EOSEによる未登録、取得未完了、拒否、タイムアウト、上限適用を区別する。リストが未登録と正常に確認できた場合は0件になる。有効な原本はEOSE不足でも採用し、保持済みの新しい原本を古い応答で上書きしない。参照セットが届かなければ同座標の有効な保持分を利用し、保持分を使ったことを通知する。設定復元では部分反映となる。代替もない場合や署名・座標が不正な場合は全体の更新を停止して保存済みデータを維持する。上限で省略したセット/定義がある場合は「件数上限まで」の状態を表示する。

## 保存・アカウント・期限

既存PreferencesのlocalStorage方式で、公開鍵別に署名済み10030/30030原本を保存する。取得件数・容量が小さいため新しいIndexedDBやスキーマは追加しない。最大3アカウント、各256KiBで、保存順が古いアカウントから除外する。設定値とは別のnosquerade:custom-emoji:名前空間を使用する。

起動時は保存済み原本のID・署名・著者・kind・日時・サイズ・期限、リストからの参照とセットの座標を再検証する。新規ネットワーク取得は手動のみ。期限切れ原本は利用しない。アカウント/リレー変更やページ離脱で取得を中止し、古い応答・下書き選択情報を別アカウントへ反映しない。保存失敗時は成功状態を表示せず、現在の有効な定義を維持する。

## 重複・競合と投稿

shortcode/URL/座標が同じ定義は重複排除し、どれかが異なる同名定義は別の選択肢とする。セット名と座標はaria-labelに保持し、titleは:shortcode:のみとする。取得上限によって一方の競合定義が落ちる場合も、残ったものを誤って「一意」と扱わない。

本文には:shortcode:を挿入し、選択した正確な定義をControllerで保持する。1つの本文に同名の異なる定義を混在させる挿入は拒否し、既存のコードを削除してから再選択するよう表示する。リネームはしない。選択範囲を置換する場合も、残りの本文に競合する同名コードがないことを確認する。

手入力は、読み込み済み定義の中で一意に決定できる場合だけemojiタグを付ける。未知/曖昧なコードは原文を保ち、URLを推測しない。送信時の実際の本文から必要なタグだけを生成する。同じコードの繰り返しは1タグ。コードを削除すると選択対応も破棄する。明示的に選択した有効な定義は、読み込み直し後も下書き内ではその定義を保持する。

kind:1通常/Reply/Quoteとkind:1111は共通生成処理で、署名前にemojiタグを追加する。client/imeta/e/p/q/E/K/P/k等を維持し、署名済み再試行は元のID/タグを使用する。Unicode選択にはemojiタグを付けない。

## ＋メニューと共通ピッカー

下段の🖼️を＋に置換し、既存と同じ2ボタン/textareaの配置・寸法・配色・影を維持する。非表示のラッパーをレイアウトに参加させず、上下のボタンを同じ高さにする。

＋はnative popoverを開く。左側に配置し、可能なら本文/他ボタンと重ならない上下位置を選び、画面端では位置を調整する。visualViewportの表示領域変化に追随する。Escapeはメニューだけを閉じ、背景操作ではnative light-dismissを利用する。添付項目は同じユーザー操作内で既存input.clickとFilePickerGuardを呼ぶ。

ピッカーは既存native dialog、emoji-picker-elementと同梱日本語Unicodeデータを維持し、独立したカスタムタブを追加した。タブはTab/Enterと矢印/Home/Endに対応し、カスタム項目は通常のbuttonで選択できる。デフォルトReaction設定も同じUnicode/カスタムピッカーを使用する。

textareaのselectionStart/Endをフォーカス移動前に保存し、同じ下書きであることを確認して置換する。挿入後はtextareaへフォーカスとカーソルを戻す。ピッカー表示中に下書きが変わった場合は古い選択位置で上書きしない。通常フォームと投稿オーバーレイで同じ処理。ピッカーもvisualViewport寸法に合わせ、本文/モーダルのスクロール・フォーカス復元は既存処理を再利用する。

## Reaction

選択結果はUnicode文字列または正確なCustomEmojiオブジェクトで共通ピッカーから返す。カスタムReactionはcontent=:shortcode:とemojiタグ（任意の第4要素のセット座標を含む）を付ける。shortcodeだけでURLを引き直さない。同名/同URLでも座標が異なれば別の選択として扱う。

対象1/7/1111、Repostの検証済み元イベント、短押しデフォルト、約500ms長押し/Shift+Enter、成功後の旧Reaction削除、失敗時保持、同一ID再送、kind+ID/アカウント別復元を維持する。対象イベント/現在の自分のReactionに含まれる既存候補も最大16件を維持し、読み込み済み定義と併合する。

## 設定文言

「kind:1にkind:1111で返信」「返信先がkind:1以外の場合は、この設定に関わらずkind:1111で返信します。」へ変更した。保存キー、初期値、Reply送信処理は変更していない。

## 検証と制約

custom-emoji.test.tsは安全性・重複/競合・上限・保存復元・アカウント分離・選択位置・手入力・投稿タグ/添付/client共存・再送・Reaction変更/削除/復元を検証する。custom-emoji-network.test.tsはローカルWebSocketと実際の共通接続で、手動REQ、他人のセットのauthors/#d、最新判定、有限CLOSE、拒否/タイムアウト/キャンセル、公開なしを確認する。

custom-emoji-ui.htmlは模擬Signer/リレー取得/送信を使うブラウザー検証。設定の手動ロード、画像を生成しない閉じた一覧、メニュー位置/ボタン寸法、Escape、Unicode/カスタム挿入とカーソル、投稿/Reactionタグ、通常/オーバーレイの重なり、添付キャンセル、横はみ出しを確認する。OSファイル選択部分はモックであり、実際のiPhoneソフトウェアキーボード・実機Safari/PWA・実リレー/実Signer・外部画像サーバーでの動作は未確認。古いSafariのpopover未対応版は対象外。

参照仕様：
- https://github.com/nostr-protocol/nips/blob/master/30.md
- https://github.com/nostr-protocol/nips/blob/master/51.md

## 最終結果

- `npm test`：606/606成功（既存590＋追加16）。
- `npm run build`：成功。既存のチャンク容量/静的・動的import併用警告は残る。
- `git diff --check`：成功。
- ブラウザー：1280px/320px × 通常/こたつの4条件で上記UIシナリオ成功。ソフトウェアキーボードは実機未確認。
- 公開リレーへの自動投稿、kind:10030/30030の署名・公開、commit/push/mergeは行っていない。

主な変更ファイル：

- 新規：src/emoji/data.ts・store.ts、src/components/CustomEmojiGrid.tsx・CustomEmojiSettings.tsx、src/styles/custom-emoji.css。
- 連携：src/main.tsx、src/App.tsx、src/account/preferences.ts、src/nostr/client.ts・replaceable.ts。
- 投稿/リアクションUI：src/components/Composer.tsx・EmojiPickerModal.tsx・ReactionAction.tsx・RepostSettings.tsx・AccountPanel.tsx、src/compose/controller.ts、src/reaction/events.ts・context.ts。
- テスト：tests/custom-emoji.test.ts・custom-emoji-network.test.ts・custom-emoji-ui.tsx/html・custom-emoji-narrow.html。既存の返信設定文言テストと添付UI検証ページも更新。
- ドキュメント：README.md、本書。

## UI改善・カスタムデフォルトReaction

一覧セルは画像だけの正方形とし、shortcode・セット名・座標はaria-label/titleに保持する。検索とキーボード操作を維持し、24件単位のページ移動は連続スクロールへ変更。幅に応じて列数を増減し、検証画面ではPC8列、320px幅6列。画像は縦横比と小さい原寸を維持する。

デフォルトは既存のアカウント別保存キーを利用し、従来のUnicode文字列と、shortcode/URL/任意のセット座標を持つオブジェクトに対応する。初期値は❤️。保存成功後だけ設定状態を更新する。保存済みカスタム定義はリストが消えても正確なURL/座標で使用し、同名の別定義へ置換しない。カスタムと判別できる不正な保存値は未設定扱いとし、短押し送信を停止して再選択を案内する。

中央配置は共通inline-flexスロットとobject-fitで統一した。従来の本文画像の負のvertical-alignを撤去。画像一覧では自然サイズの大きい縦長画像が内部の暗黙グリッド行を押し広げることも確認し、行・列をminmax(0,1fr)で制約した。文字・カード全体の中央寄せや個別の移動補正は行わない。画像原本内の透明余白自体は補正しない。

追加のcustom-default-reaction.test.tsで、保存互換・アカウント切替・保存失敗・対象1/7/1111/Repost・不正定義拒否・同一ID再試行・旧Reaction削除・画像専用セルを検証。UI検証はローカル画像（横長・縦長・正方形・8px画像）を模擬配信し、本文・プレビュー・Reaction・設定・プロフィールの実際の矩形中心を比較する。連続スクロール・検索・タブ操作も確認する。実機iPhone Safari/PWAは未確認。

## 連続スクロール式ピッカー

従来はCustomEmojiGridが検索結果を24件でsliceし、ページ状態と前へ/次へを表示していた。今回はページ状態とsliceを撤去し、既存上限256件までのセルを連続配置する。＋メニューは「絵文字を挿入」に変更した。

セルの通常背景・枠線・影をなくし、正方形・28px以内の画像・中央配置を維持する。hover/activeはテーマ文字色を薄く混ぜた背景、キーボードフォーカスは既存共通リングを使う。titleは:shortcode:だけにし、登録元・座標と同名競合の識別はaria-labelと内部定義に維持する。

モーダルの最大高さとカスタムパネルの既存高さmin(380px,100dvh - 180px)を維持。パネルを縦flexに分け、検索欄を固定し、残る高さだけcustom-emoji-scrollがoverflow-y:autoでスクロールする。overscroll-behavior:containと既存dialogのbody固定を利用し、新しい背景スクロール制御は追加しない。検索変更時は一覧先頭へ戻す。Unicodeタブには変更しない。

セル要素は最大256件だが、画像要素は一覧をrootとしたIntersectionObserverで表示領域へ入ったときだけ生成する。生成済み画像は同じ一覧内で再利用し、loading=lazy/async/no-referrerも維持。非表示タブと閉じたピッカーは一覧ごと破棄する。新しいライブラリ、REQ、取得・保存上限の変更はない。

単体テストは0/1/256件、ページ操作なし、shortcode限定title、アクセシブルな競合情報、初期画像未生成を確認。ブラウザーUIは256件、末尾選択、clientHeight/scrollHeight、一覧だけのスクロール、検索欄の位置固定、検索で先頭復帰、画面外画像の生成抑制、装飾撤去、中央配置、既存投稿・Reaction・添付を検証する。実機iPhoneのタッチ/慣性スクロールは未確認。

今回の最終検証：npm test 606/606、npm run build成功（既存のチャンク容量・静的/動的import警告あり）、git diff --check成功。ブラウザーUIは1280px/320px × 通常/こたつの4条件で成功。320px幅では一覧clientHeight=316px、scrollHeight=1838px、初期画像48/256件を確認。ブラウザーのスクロール入力でscrollTop=700pxへ移動し、画像96件へ増加、背景scrollY=0・body固定・検索欄位置維持を確認した。OSのタッチ入力や実機Safariの慣性スクロール検証ではない。

今回の変更ファイル：src/components/Composer.tsx、CustomEmojiGrid.tsx、src/styles/custom-emoji.css、tests/custom-default-reaction.test.ts、tests/custom-emoji-ui.tsx、README.md、本書。イベント生成・署名・送信処理は変更していない。

## ホバー・長押し拡大プレビュー

CustomEmojiGridの選択可能なbuttonに、マウスhover・キーボードfocus・タッチ/ペンの長押しプレビューを追加した。従来のshortcode titleは撤去。shortcode・セット名・座標はaria-labelに保持し、プレビューは画像のみ・aria-hidden・Tab停止なし。

長押しには既存ReactionPressを再利用し、500msで表示、8pxを超える移動・pointercancel・スクロールで候補を破棄する。指を離すと閉じ、長押し/移動後のポインター由来clickを抑止。短いタップと通常クリック、Enter/Spaceのネイティブbutton選択を維持する。pointerup後のpointerleaveで短いタップを誤って抑止しないよう、離脱時は進行中のタッチだけキャンセルする。preventDefaultによるスクロール抑止は追加しない。セルだけpan-y・touch-calloutなし・選択なし・画像dragなしとし、contextmenuもセル内だけ抑止する。

プレビューは同じdialog内の一覧を基準にしたabsolute表示面で、別モーダル/portalを追加しない。正方形で最大144px（8px余白+画像128px）、containで縦横比を保ち中央配置。pointer-events:noneで一覧操作を奪わず、セルの配置を変えない。原則セル上側、空き不足時は下側へ移し、一覧の矩形とvisualViewportの内側へclampする。検索・タブ切替・ピッカー終了・スクロール・viewport変更で閉じ、タイマーとviewportリスナーも解除する。位置決めの境界は既存モーダルのsafe-area/動的viewport制約内にある一覧領域を使う。

画像は既存の検証済み定義とEmojiImageを再利用し、表示した1件だけ追加生成する。失敗時は既存の空の失敗表示へ置換する。画像cacheはブラウザー標準。Nostr REQ・セット再取得・独自プリロード・送信処理変更はなく、IntersectionObserverの一覧画像生成も維持する。

変更ファイルはsrc/components/CustomEmojiGrid.tsx、src/styles/custom-emoji.css、tests/custom-default-reaction.test.ts、tests/custom-emoji-ui.tsx、README.md、本書。ブラウザーUIで合成PointerEventによるmouse/touch・500ms長押し・短押し・移動・cancel・誤click防止・hover対象切替・scroll/search/tab終了・keyboard focus・端の位置補正・画像エラーを確認する。実機iPhone Safari/PWAの長押しと慣性スクロールは未確認。

最終結果：npm test 606/606成功、npm run build成功（既存警告のみ）、git diff --check成功。1280px/320px × 通常/こたつの4条件で拡大プレビューを含むUIシナリオ成功。safe-area-insetの四辺もCSS変数から取得し、visualViewportとの境界計算へ反映する。タッチはブラウザー上の合成PointerEvent検証であり、実機検証済みとはしない。

## タッチ長押しの位置補正

位置計算が入力種別を区別せず「上側が不足したらセル下側へ切替」していたため、長押し画像が指の下に隠れる原因となっていた。長押しコールバックからのみtouchPreviewを指定し、上側候補(cell.top - size - 8)を表示領域の上端/下端でclampする。上側が不足するとプレビュー上端が表示領域上端へ揃い、セル下側への切替はしない。マウスhoverとキーボードfocusは従来どおり上側不足時に下側へ切り替える。

座標はgetBoundingClientRectによるviewport座標で統一し、一覧とvisualViewport/safe-areaの共通範囲で計算後、プレビュー親の矩形原点を引いてabsolute座標へ変換する。スクロール量の足し引きや本文位置補正は追加しない。左右のclamp、正方形の最大144px枠/128px画像、500ms/8pxの長押し、誤click抑止、スクロール、画像生成・通信・送信処理に変更はない。極端に上端へ近いセルでは指との重なりが残り得るが、表示領域内への収まりを優先する。

UI回帰で最上段/上半分/中央/下半分と一覧をスクロールした後の上端行の実描画矩形を確認する。PC hoverの下側切替も別に確認する。

検証結果：npm test 606/606、npm run build成功（既存警告のみ）、git diff --check成功。1280px/320px × 通常/こたつの4条件で、上端補正・上側配置・PCの下側切替を実描画矩形で確認。短いタップ、長押し後の誤click防止、scroll/search/tab終了、画像遅延生成などの既存UI回帰も成功。タッチは合成PointerEventであり、iPhone実機Safari/PWAでの長押し・慣性スクロールは未確認。変更対象はCustomEmojiGrid.tsx、custom-emoji-ui.tsx、本書のみ。

## タッチプレビューの画面上端への拡張

調査結果：JavaScriptのtop=Math.max(list.top, visualViewport.top + safeArea)が一覧上端で位置を制限していた。また、プレビューは一覧コンテナ内のabsolute要素で、上位のカスタムパネルとnative dialogにoverflow:hiddenがあり、座標制限だけ外しても上側が切り取られる構造だった。関連祖先にはtransform/filter/containによるfixed包含ブロックはない。

実現可能と判断し、タッチプレビューだけ同じdialog内のposition:fixedへ変更した。上端はvisualViewport.offsetTop + max(8px,safe-area-inset-top)とし、getBoundingClientRectのviewport座標を直接使う。PC/キーボードは従来のabsolute配置と親原点の差し引きを維持。左右・下端の既存制約とサイズ、500ms/8px判定、誤click抑止・スクロール・viewport変更時の終了は維持する。新しいdialog・portal・イベント管理や、既存overflowの変更は追加していない。将来祖先にtransform等を追加する場合はfixed包含ブロックの再確認が必要。

ブラウザーの320px幅で、一覧上端199.5pxに対しプレビュー上端59.5px・下端203.5pxを確認。検索欄とタブの上へ画像が切り取られず描画されることをスクリーンショットでも確認した。回帰テストは最上段/上半分/中央/下半分、スクロール後の上端行、PCの下側切替、短押し・長押し・検索・タブ・画像生成を検証する。iPhone実機Safari/PWAの長押し・慣性スクロールは未確認であり、タッチ検証は合成PointerEventによる。

npm testは初回に既存reply-filterの20ms固定待機テストが1件失敗（プロフィール/絵文字コードに依存しない非同期署名検証待ち）。該当11テストの単独実行と全606テストの再実行はいずれも成功し、関連しないテストやResolverは変更していない。npm run build成功（既存警告のみ）、git diff --check成功。

最終UI検証：1280px/320px × 通常/こたつの4条件すべて成功。変更ファイルはCustomEmojiGrid.tsx、custom-emoji.css、custom-emoji-ui.tsx、README.md、本書のみ。実機確認は未実施。

## Unicode候補の端末間統一

Unicodeピッカーはemoji-picker-element 1.29.1の公開オプション`emojiVersion: 17`を指定する。同梱の日本語CLDR（emoji-picker-element-data 1.8.0）を使い、OSの描画判定によるバージョン・ZWJ候補の自動除外を行わない。カテゴリ・検索・肌色・使用履歴の仕組みは維持する。描画できない新しい絵文字が端末によって分解・未対応記号になる可能性はある。

カテゴリの基本候補は1,914件（部品カテゴリ9件を除く）。肌色バリエーションは混合肌色を含め2,030件で、合計3,944文字列を選択検証する。これは一覧に同時表示するボタン数ではなく、既存ライブラリの肌色UIの範囲も変更しない。emoji-regex 11.0.0が末尾のU+FE0Fまで完全一致しない121件だけを、同梱CLDR原文の小さな厳密一致セットで補完する。任意文字列・複数絵文字の拒否と64 UTF-16コード単位の上限を維持し、VS16・ZWJ・肌色を削除／正規化しない。データ更新時は互換セットと全件テストを合わせて見直す。

`unicode-emoji.test.ts`で全候補、拒否すべき入力、通常/Reply/Quote挿入、署名済み模擬Reaction、アカウント別保存復元を検証する。実機Mac/iPhoneでの候補一致・OSフォント描画は別途最終確認が必要。
