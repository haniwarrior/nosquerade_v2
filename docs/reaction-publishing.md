# Reaction送信・変更・復元とUI（2026-10-27）

2026-11-15更新：kind:7自身への4操作と参照表示を追加しました。以下には初期実装の記録も含みます。現在の対象範囲・制約は[kind:7操作の開発記録](reaction-event-actions.md)を参照してください。

## 構成と公式仕様

既存のComposerControllerのbusy／signing／AbortSignal／writeリレー送信を拡張した。`signProtocol`はRepost・Reaction・削除要求で共有し、NIP-07の前後の公開鍵、kind・content・tags・created_at、ID・署名を検証する。通常投稿・Reply／Quoteの下書き、添付、完了回数をReaction操作で変更しない。

参照した公式仕様：

- [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)：署名・ID・タグの基本形式。
- [NIP-25](https://github.com/nostr-protocol/nips/blob/master/25.md)：対象eタグがMUST、対象著者pとリレーヒントはSHOULD、kはMAY。送信時はe/p/kを各1つ付与する。復元時は従来のp/kなしの有効な自分のイベントも受け入れ、存在する著者ヒントが矛盾すれば除外する。
- [NIP-09](https://github.com/nostr-protocol/nips/blob/master/09.md)：eで削除対象を指定、k指定はSHOULD。削除要求と対象の著者一致を確認することがMUST。kind:5の受理は全リレー／クライアントからの完全な消去を保証しない。
- [NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)：kind:6は元kind:1を参照。既存の元投稿解決を共有し、ラッパー自身にリアクションしない。
- [NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md)：取得は現在のread、送信は現在のwriteだけを利用。新しい著者リレー探索や通知先拡張は行わない。

## 絵文字とピッカー

`emoji-picker-element` 1.29.1（Apache-2.0）を遅延importし、同じコンポーネントを設定と長押しで共有する。検索・カテゴリ・肌の色・OSフォント描画・キーボード選択を利用し、customEmojiは空。`emoji-picker-element-data` 1.8.0の日本語CLDRデータ（Apache-2.0、Emoji 17由来）をViteアセットとして同一オリジンから配信する。外部CDNや絵文字画像配信へ依存しない。

ピッカーを開くまで本体・日本語UI・JSONを読み込まない。ビルド時の分割サイズは本体37.66KB（gzip13.42KB）、日本語UI1.07KB、JSON436.76KB（gzip77.28KB）。起動用JSにJSONを埋め込まない。アセット読み込み／IndexedDBの失敗・10秒以内の初期化未完了ではエラーと閉じる操作を提供する。既取得データはライブラリのIndexedDBキャッシュを利用。OSで未対応の絵文字はライブラリのフォント検出に従う。

送信と設定保存の境界では`emoji-regex` 11.0.0（MIT、Unicodeデータから生成）の完全一致で、1つのUnicode絵文字シーケンスだけを許可する。VS／ZWJ／肌色／旗をそのまま保持し、文章・複数絵文字・空・ショートコード・壊れたサロゲートを拒否する。選択候補のデータと検証規則はアプリに固定したパッケージを使用する。

設定トップの「デフォルトのリアクション」は初期値❤️。`nosquerade:reaction-default:<pubkey>`へ切替時に保存し、保存例外では選択値を更新せずエラー表示。Repostブロードキャスト設定や画像設定とは独立する。

## ボタン操作と送信順序

フッターの♡は通常クリックでデフォルトを送信する。左マウス／主タッチを約500ms押すとピッカーを開く。長押し後のclick、8pxを超える移動、ボタン外への移動、pointercancelを抑止し、通常スクロールは妨げない。タイマーはボタン単位で、アンマウント／アカウント変更時に解除。text選択・touch callout・context menuの抑止は対象ボタンだけ。Shift+EnterまたはContextMenuキーでも選択可能。ピッカーを閉じるだけでは送信しない。

`resolveComposeTarget`で検証済みkind:1を解決する。kind:6では埋め込み／保持・保留／共有LRU／既存のID取得を利用。元投稿が検証不能・期限切れなら送信しない。実受信元eventSourceを優先し、次に参照の安全なヒントを使用。不明は空文字とし、ヒントを送信先設定へ追加しない。

生成するkind:7：contentは選択された絵文字そのまま、tagsは`e(target id, hint, target author)`、`p(target author, hint)`、`k(1)`。通常投稿とRepost・詳細は元kind:1のIDに紐づく同じ状態を使う。既存の同一絵文字なら何も送らない。従来の+／空は❤️、-は👎として同一判定する。

変更時の順序を固定する：

1. 既存の確認済み自分のkind:7を保持し、新しいkind:7を署名・write先へ送信。
2. 1件以上の肯定OKを確認してから新しい絵文字と淡い赤系背景へ更新。
3. 新イベントを除いた、自分自身の確認済み旧kind:7のIDだけをeタグへ並べ、k=7・content空のkind:5を署名・同じwrite先へ送信。

新kind:7が全失敗・署名拒否なら旧状態を保ち、kind:5は送信しない。署名済みの失敗イベントは同じアカウント・対象・絵文字・タグで再利用する。ただし、確認済みの新しい状態より古くなった署名キャッシュは再利用しない。

新kind:7成功後のkind:5失敗・署名拒否・中止では、新しい表示を維持して警告を出さない。削除中も新絵文字を表示する。削除結果は`lastDeletionResult`で診断可能。削除完了まで共有busyで直列化し、同一投稿・別投稿・通常投稿・Repost・アップロードとの署名競合を防ぐ。アカウント／write変更は世代とAbortSignalで旧結果を無視する。成功時の通知、タイムライン再購読、人工的な投稿挿入はない。

新旧が同秒になって旧表示へ戻るのを防ぐため、新しいkind:7のcreated_atは現在秒と確認済み旧イベント最大秒+1の大きい方を使う。署名検証の既存の未来時刻許容範囲（600秒）は維持する。

## ローカル復元とリレー取得

`OwnReactionStore`を受信タイムラインとは別に設け、自分の署名済みkind:7とkind:5を証拠として統合する。`nosquerade:own-reactions:<pubkey>`へ保存し、起動後もID・署名・著者・kind・対象・期限を検証して復元。別アカウントの証拠は採用しない。ローカル情報はリレーの真実を保証せず、取得結果と統合する。古いデータが遅着してもcreated_at降順・同時刻ID昇順で最新を選ぶ。IDで重複排除する。

自分の署名済みkind:5が参照する、自分の既知kind:7だけを表示から除く。削除要求が先に到着しても後に到着しても同じ結果になる。他人のkind:5、不正署名、明示的に別kindを指定する削除要求は適用しない。削除状態不明なら推測で削除扱いしない。

AppにIntersectionObserverを1つ設け、実際の表示範囲＋100pxの元投稿IDを120msでまとめる。カードごとの個別REQを作らない。設定表示中のhiddenなタイムラインは対象外。詳細の表示対象も同じ仕組みに含める。リレーからの自分のkind:7はauthors=[現在の公開鍵]・#e=[必要な投稿ID]で取得し、通常の自分宛Reaction（#p）購読と混同しない。

kind:7の全リレー結果を統合した後、その既知IDを#eにして自分のkind:5を全read先へ照会する。片方のリレーにkind:7、別のリレーに削除要求があるケースにも対応する。EOSE／CLOSED／タイムアウト／中止で必ず購読を解除。CLOSEDに自動再試行しない。ネットワーク用のプール、署名検証、指数バックオフ、NIP-11キャッシュは既存rx-nostrを使用する。

### 上限と負荷

- 状態証拠：アカウントごとに最大512イベント・512KiB（kind:7とkind:5の合計）。保存も同じ上限。古い証拠を先に除く。メモリとlocalStorageへ無制限に蓄積しない。
- 復元待ち対象は最大200件、1処理50対象。処理中の同じIDを重ねて問い合わせず、確認済みIDキャッシュは最大512件。正常取得は5分、不完全・失敗時は30秒、可視範囲変更などの契機で再利用する。タイマーによる定期再取得やポーリングはない。
- 復元用同時REQは各リレー最大1、最大4リレーを並列に処理。kind:7／kind:5は順番に照会する。1処理の受信証拠は合計最大512件・512KiB。
- 各REQのlimitは最大200、NIP-11 max_limitで縮小。UTF-8サイズは公表max_message_length、未公表時64KiB、アプリ上限512KiBを守ってID群を分割。削除照会IDは最大512。同一処理のREQは各リレー最大16回で止め、上限・拒否・タイムアウトをnoticeに残す。1REQの待機は8秒、NIP-11待ちは最大1.5秒。
- フォロー購読の既存32枠上限・分割・REQ予算は変更しない。公表max_subscriptionsに対し、既存フォロー分割＋自分宛Reaction＋既存の個別取得用3枠に加え、復元用1枠を確保できる場合だけ実行する。空きがなければ復元を省略し、設定内で理由を確認できる。追加の常時購読や接続先探索はない。

履歴制限・削除要求未配信・古い証拠の上限によって全履歴を発見できる保証はない。既知の新しい反応は補助削除が失敗しても優先するが、全ての過去反応を消せるとは保証しない。ローカル保存失敗は診断noticeとして保持し、リレー取得を利用する。

## 3件のUI改修

- ReactionバッジはU+2661の`♡ Reaction`。色・サイズ・既存の対象詳細操作は変更しない。
- 🖋️フローティングボタンはfixed＋left:50%＋translateX(-50%)で画面下部中央へ。既存の大きさ・safe-area-inset-bottom・opacity・表示判定を維持する。
- 投稿オーバーレイの×／背景／終了Escapeは共通clearTargetで返信・引用対象だけを解除し、本文・添付URL・imetaを保持する。最初のEscapeがモード解除、次が終了という動作も維持。OSファイル選択のcancelは終了ではなく、既存のFilePickerGuardをそのまま使う。

ピッカーはnative dialogを最前面にし、背景固定を所有している場合だけ解除する。詳細モーダルの本文位置・履歴とタイムラインの位置を保持。キーボード／ポインターの既存フォーカス制御を使い、ピッカーのShadow DOM内にも入力方法に応じたoutlineサイズを適用する。

## 変更ファイル

- `src/reaction/events.ts`：Unicode検証、NIP-25／NIP-09生成・解析
- `src/reaction/store.ts`：自己Reaction証拠、保存・統合・取得待ち制御
- `src/reaction/press.ts`：長押しと取消
- `src/reaction/context.ts`、`visible.ts`：共通ピッカー入口・可視範囲の一括取得
- `src/components/ReactionAction.tsx`、`EmojiPickerModal.tsx`：ボタン状態と遅延ピッカー
- `src/styles/emoji-picker.css`：ピッカー・リアクション済み表示
- `src/nostr/ownReactions.ts`：既存rx-nostrプールを使う有限の状態取得
- `src/compose/controller.ts`、`src/nostr/publish.ts`：共有署名・送信、成功後の削除要求
- `src/account/preferences.ts`、`src/components/RepostSettings.tsx`：独立した公開鍵別設定と保存
- `src/main.tsx`、`src/nostr/client.ts`、`src/App.tsx`：接続・状態・モーダル連携
- `src/components/PostCard.tsx`、`PostFooter.tsx`：対象IDと共通ボタン、バッジ文字列
- `src/components/Composer.tsx`、`src/styles/composer.css`：終了時モード解除・中央配置
- `package.json`／`package-lock.json`：ピッカー・データ・Unicode正規表現のバージョン固定
- `tests/reaction-publishing.test.ts`、`own-reaction.test.ts`、`own-reaction-network.test.ts`：署名・成否・変更・保存・競合・ローカルWebSocket
- `tests/reaction-publish-ui.html`／`.tsx`：外部送信しないSafari操作・再読み込み検証
- `tests/directed-reaction.test.ts`、`reaction-detail.test.ts`：白ハート表記へ更新
- README、関連開発記録、本記録

## 検証と未確認事項

自動テストはUnicodeシーケンス、正しいe/p/k、Repost元への操作、新7→表示→旧5、補助削除失敗、署名拒否・改変・再試行、アカウント／write切替、署名済みローカル復元、重複・最新・到着順・不正署名／他人削除、200対象4バッチ、NIP-11空き枠・サイズ・CLOSED・実WebSocketのREQ数／接続数を含む。

Safari 1017pxと320×500相当で短クリック・長押し・取消・同一絵文字抑止・変更と削除順序・設定保存・通常/Repost/詳細の状態共有・中央🖋️・モード解除・OSピッカーガードをローカル模擬UIで検証。実マウス650ms長押し、日本語検索「うさぎ」、矢印＋Enterでの選択を確認した。320pxでピッカーの全カテゴリと検索欄・絵文字一覧が収まり、内部だけスクロールすることを視覚確認。PC幅と320px幅でページ再読み込み後の署名済みローカル状態とデフォルト復元を確認。タッチの移動／pointercancelは模擬PointerEventと単体テストで確認する。

公開リレーへの実リアクション・kind:5送信、実NIP-07拡張の承認、実iOS/Androidでの長押し・スクロール・キーボードは未確認。OSが未対応の絵文字は表示できない場合がある。署名拡張の未決プロンプトはキャンセルできず、既存の仕組みで遅延結果を破棄する。古いブラウザーのIndexedDB／emoji-picker-element非対応時はエラー表示になる。

2026-10-28 最終確認：`npm test` 194件成功、`npm run build` 成功、`git diff --check` 成功。Safariの実OSファイル選択をキャンセルした後もオーバーレイ・返信先・下書きが維持され、その後の×終了では返信モードだけ解除され本文が残ることを確認した。公開リレーへの送信は行っていない。

## 2026-10-30：デフォルトリアクションの短押し修正

### 調査と確認できた原因

通常クリックはControllerのdefaultReactionを渡し、ピッカーは選択したUnicode文字列を渡して、いずれも同じreact()で署名・検証・公開していた。Preferencesは公開鍵別に保存し、不正値・JSON破損・読込失敗は❤️へ戻す。🌱（報告された設定値）・❤️・🐰・☀️・👩‍💻を設定変更直後とアカウント復元後に試し、送信前の設定読み込み自体が処理を中断する問題は再現しなかった。文字列を分割・正規化せずVS/ZWJを保持し、異なる絵文字を同じと扱わない。

一方、短いタッチに伴う `pointerdown → pointerup → pointerout/pointerleave → click` では送信停止を再現した。従来のonPointerLeaveは押下終了後もcancel()を呼び、suppress=trueを設定していた。このためclickは発生しても、デフォルトを読む前・NIP-07署名より前に戻っていた。長押し後のピッカー選択はこのクリック抑制分岐を通らずreact()を直接呼ぶため送信できる。修正前の判定で回帰テストが失敗し、修正後に成功することを確認した。

この非hoverポインターのup後の境界イベントは[Pointer Events仕様](https://www.w3.org/TR/pointerevents/#the-pointerup-event)に定義されている。実際の報告端末で同じイベント列が発生したかは未計測であり、実機原因を断定するものではない。PCマウスの通常クリックは修正前もローカルSafariで成功していた。

### 最小修正

- ReactionPress.leave()は押下中だけキャンセルする。up後の境界通知では抑制しない。押下中の離脱・8px超移動・pointercancel、500ms長押し後の抑制は維持する。
- ReactionActionのonPointerLeaveだけをこの処理へ接続する。短押し・ピッカー共通の署名／公開、成功後のkind:5削除順序、署名済みイベント再試行は変更しない。
- 通常クリックはreactDefault()で操作時点のController設定を取得し、検証済み文字列を既存react()へ渡す。万一無効な状態値が渡った場合も❤️を使用する。本文・tags・絵文字の正規化は追加しない。
- reactionErrorはControllerに保持されていたがPostFooterで描画していなかった。操作したカードのrole=alertに表示し、署名拒否・送信失敗が無言で終わらないようにした。バックグラウンド警告は追加しない。

### 開発時限定診断

既存の開発サーバー `?diagnostics=1` に統合し、通常ビルド／通常起動では出力しない。既存createDiagnosticsの最大500レコードを共有する。イベント名と固定理由のみで、絵文字、公開鍵、イベントID、本文、タグ、署名、例外全文をログへ出さない。

- reaction.pointer-down / click：押下とclick到達。clickがなければ送信経路へ入っていない。
- reaction.click-suppressed：長押し・移動・キャンセルによりclickを抑制。
- reaction.default：validまたはfallback。設定読み込み後にstartが続く。
- reaction.blocked：busy、uploading、relay-settings、logged-out、no-write-relay、invalid-emoji、signing等。
- reaction.same：同一リアクションが既にあるため正常に送信省略。既存の+／空文字＝❤️、-＝👎の扱いも維持。
- reaction.sign / signed：共通signProtocolの開始と署名・整合検証完了。
- reaction.publish / accepted：公開開始と肯定的OK確認。
- reaction.failureのreason：resolve／sign／publishで失敗箇所を区別。cancelledはアカウント等の切替中止。

### 変更ファイル・検証

src/reaction/press.ts、components/ReactionAction.tsx・PostFooter.tsx、compose/controller.ts、main.tsx、tests/reaction-publishing.test.ts・footer.test.ts・reaction-publish-ui.tsx、本記録を変更した。

`npm test`：275件成功。既存ローカルWebSocket・模擬NIP-07・模擬publisherで署名／公開、失敗時の状態保持、kind:7受理後kind:5、同一イベント再試行、全既存機能を確認。追加テストで🌱を含む単一コードポイント、VS、ZWJ、設定復元、不正保存値、タッチのup後離脱、診断の段階と秘密情報非出力、操作元カードだけの失敗表示を確認した。

PC Safariの `/tests/reaction-publish-ui.html?run=1`（1097px）で実マウスクリックと合成タッチイベント、長押し、Shift+Enter、ピッカー選択、設定🌱、Quote外側・Repost元・通常投稿・詳細からの操作、二重送信抑止を確認した。`?restore=1`でリロード後の保存済み🌱とリアクション復元も成功。公開リレーへの実投稿は行っていない。

本番ビルド成功（500kB超チャンク警告あり）、git diff --check成功。実iPhone Safariのタッチ／スクロール、320px幅の実表示、実拡張の権限確認と署名は未確認。合成イベントの成功だけで実機症状の解消を断言しない。リレー設定・通信履歴・永続キャッシュ・こたつ・モーダル構造は変更しない。commit/pushは実施しない。

## kind:7自身への操作追加（2026-11-15）

通知のフッターをReply/Repost/Quote/Reaction/🎭へ統合した。4操作は通知イベント自身、Reactionバッジは元投稿を対象とする。Replyはroot7を保持する1111、Repostは16、Quoteは1、Reactionは7。通知と参照表示の判定、状態の対象kind/ID、保存復元、有限取得と検証は共通化し、通常TLへroot7のCommentや単独7を無条件に追加しない。[詳細・検証・制約](reaction-event-actions.md)を参照。

## kind:1111へのReaction（2026-11-15）

短押し・長押し・Shift+Enter、Unicode/カスタム絵文字、共通Signer/公開・肯定的OK・失敗保持・再送・成功後の旧イベント削除を再利用する。対象解決はComment自身を構造・署名検証し、e/p/kに自身のID/著者/1111を記録する。起点・親は取得しない。

OwnReactionStoreのkind付きキーを1/7/1111へ拡張。署名済み証拠の保存形式・512件/512KiB上限を維持し、復元時にk=1111も再検証する。表示中IDの既存有限取得で、3kindの既知リアクションIDを削除確認に含める。アカウント切替時の分離とキャンセルは既存処理。通知・詳細のReaction参照もkind:1111自身を表示用取得し、親やルートへ置き換えない。

[記事](articles.md) は版ごとの ID を使う。表示中の原本と a の整合も確認し、異なる版の反応を変更・削除しない。
