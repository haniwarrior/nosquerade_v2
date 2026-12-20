# NIP-88アンケートの作成・受信・投票・結果集計

2026-11-22。公式の [NIP-88](https://github.com/nostr-protocol/nips/blob/master/88.md)（draft / optional）を確認して実装。

## 既存構造と採用方式

フォローTLは `timelinePlan.ts` の分割REQと `TimelineStore` の履歴・保留・タブ別投影を使用している。主フィルターのkindへ1068を加え、予算は主フィルター90件＋Generic Repost10件＝合計100件のまま。フォロー著者の制限、署名・ID・日時・64KiB制限、保持200件／4MiB、新着保留、IndexedDB復元を共有する。1018は通常TLに追加しない。受信の初期段階ではkind:16は対象外だったが、後述の操作・埋め込み対応で対象に追加した。

ユーザーページは別の30件ページングとNIP-65探索を持つため、今回その取得対象には1068を加えていない。TLで取得済みの1068は共通seed／メモリキャッシュ経由で表示できるが、ユーザーページ専用の1068取得は行わない。既存のユーザー別件数・容量・保持期間上限を共有する。個別EventRepositoryの参照対象kindは後述の追加対応で1068を含む。

`poll/data.ts` は解析・有効投票判定・集計、`poll/controller.ts` は本人確認・自分の投票のセッション状態と送信、`nostr/polls.ts` は既存rx-nostrプールでの有限取得を担当する。既存EventRepositoryのキューは単一IDの投稿取得専用なので、投票のauthors/#e検索へ流用せず、同じ「1ワーカー・有限待機・離脱キャンセル」の構成を投票確認に限定して実装した。新しい通信クライアントや常時購読は追加しない。

## パースと表示

- contentは既存PostBodyで表示する。URL・絵文字・折り畳みとこたつAAの共通表示を使用する。元のcontent/tagsは変更しない。
- optionはタグ順、英数字ID、同じIDは重複も拒否。表示上限64選択肢。polltypeなしはsinglechoice、multiplechoiceではチェックボックス。
- 重複polltype、未対応polltype、矛盾・不正endsAt、不正relayは操作不可。本文は残す。endsAtは安全な整数で作成日時以降・Date表示可能範囲内。
- 有効relayは既存 `safeRelayHint` で検証し、重複排除した先頭4件を使う。WSSの公開DNSホストのみ。資格情報・IPリテラル・ローカル名前空間等を拒否する。既存と同じURL検証であり、DNSリバインディングを新たに保証するものではない。
- relay欠落・不正時にアカウントwriteリレーへ勝手にフォールバックしない。
- 日時ヘッダー、44px以上の投票／結果ボタン、共通テーマトークン、既存フッターを使用する。Pollバッジは表示しない。Reply/Repost/Quote/Reaction/Zapは後述の操作対応で有効化した。
- 締切をローカル時刻で表示し、締切時刻に1回のタイマーで操作を無効化する。ポーリングしない。

## 自分の投票と送信

既存の共有IntersectionObserverで画面内に入ったアンケートだけを確認する。`kinds:[1018]`、`#e:[poll.id]`、`authors:[owner]`、since=アンケート作成日時、until=min(取得開始時刻, endsAt)。1件の確認を並列に進め、待機・セッション状態は最大64アンケート。本人のイベントは全リレー合計100件・2MiB・8秒で打ち切る。各イベントは既存64KiB上限内なので、確定票／署名済み再試行のメモリも件数とイベントサイズで有限。永続化は追加しない。

確認済み・確認中・未確認・取得失敗を区別し、失敗を未投票と断定しない。取得済み票を再利用し、非表示では要求をキャンセル、再表示時は中止済みの取得を再開できる。結果取得は本人確認より優先し、本人確認を一時中止しても確定票は消さない。可視の別アンケートの確認を、投票成功のために中止しない。

投票は共通Signer（NIP-07/NossKey）と `eventPublisher` を使用する。kind1018、空content、単一e、選択ごとのresponseを署名前に生成。署名結果の著者・kind・content・tags・created_at・ID・署名を検証する。署名前と公開直前（署名済み再試行を含む）に現在のSigner/公開鍵を確認し、公開直前にも締切を確認する。肯定的OKを得て初めて確定票を更新する。署名拒否・OK false・タイムアウトでは選択中の内容と前回確定票を残す。

同一内容の失敗再試行は同じ署名・IDを再利用する。異なる選択の再投票は新しい1018を生成し、旧票を削除しない。同一秒の連続操作でも既知の前回票より新しくするため、created_atは現在秒と前回票+1の大きい方とする（締切以上になる場合は送信しない）。公開済みの自分の票はローカル即時表示するが、取得側のuntilより未来の票は時刻が到来するまで他端末の結果に含まれない場合がある。

アカウント・認証方式・リレー設定の変更では取得とセッション票／再試行キャッシュを破棄し、遅い応答を反映しない。非表示・pagehideでは取得／送信を中止し、再表示では可視アンケートのみ再確認する。拡張の署名画面そのものはキャンセルできないため、完了までは新しい署名要求を抑制し、遅い結果を無視する。

## 結果の取得と集計

結果ボタンだけが全員分の検索を開始する。投票から結果取得を開始せず、結果表示から署名・公開もしない。毎回新しく有限取得し、自動更新・再取得ボタン・投票者一覧を設けない。

対象relayタグの先頭最大4リレーで `kinds:[1018]`、`#e:[poll.id]`、since=作成日時、until=min(開始時刻, endsAt)。全体8秒・重複排除後合計1,000件・2MiB。全EOSEなら早期終了し、上限到達・タイムアウトでは得られた票を集計する。閉じたら即座にREQを解除する。結果モーダルは同時1件、本人確認も1ワーカーなので、アンケート毎の無制限な並列REQはない。

NIP-11キャッシュのmax_limit、max_message_length、max_subid_length、max_subscriptionsを尊重する。通常のreadリレーでは既存TL分割数＋6枠が収まらないリレーを使わず、プロフィール・参照等の余地を優先する。新規ヒント先は投稿・プロフィールと同じ生涯8宛先の `RelayHintBudget` を共有し、予算不足なら取得範囲を限定する。アカウントの既定リレー設定は変更しない。

全票のID・署名・kind・参照先・日時・expirationを検証する。作成前／締切後／取得時刻後の票を除外。単一選択は最初のresponseが有効な場合だけ採用し、複数選択は有効なIDを重複排除する。同じ公開鍵では最大created_at、同秒では辞書順で小さいIDを選ぶ（NIP-88で未指定の同秒規則をアプリ内で固定）。検証前の偽造ID重複で正しい票を抑制しない。

割合の分母は投票者数。multiplechoiceでは合計100%超を許容し、0人は0%。棒グラフにはnative meterを使い、票数・割合をテキストでも表示する。途中経過文言はendsAtなし／締切前のみ。要求された方針に従い、部分取得の注意文や公開鍵一覧を結果UIに追加しない。完全な投票総数を保証する仕組みではない。

## モーダルと検証

既存native dialog、`useSwipeDismiss`、`userFocusInput`／フォーカス復元と同じbody固定・スクロール復元手順を使用する。固定ヘッダーの下スワイプ、移動・フェード・中断復帰、reduced-motion、×・背景・Escapeを共通動作にする。タッチ開始前の非passiveリスナー登録を変更しない。本文スクロール領域をスワイプ開始領域にしない。

`tests/poll.test.ts`：解析、署名／ID、再投票・同秒競合、単一／複数、締切、確定票保持、Signer両方式、拒否・再送・アカウント切替、取得キャンセル、永続TL復元。

`tests/poll-network.test.ts`：署名済み模擬イベントをローカルWebSocketリレーで受信・OK・NG・タイムアウト・CLOSE・集計。公開WSS名はテスト専用WebSocketコンストラクターでlocalhostへ経路変更し、外へ接続しない。合計1,000件の上限も実データで確認。8秒上限のタイムアウト経路は同じ実装の短縮タイマーでも試験する。

`tests/polls.html`：実App/PostCard、模擬Account/Signerと読み取り専用のローカルデータ。`?kotatsu`で暖色、`?manual`で手動確認用に自動操作を停止。通常投稿との混在、可視取得、投票・再投票、エラー、未ログイン、複数選択の100%超、結果再オープン、合成TouchEventによる下スワイプ、終了後の矩形・scrollY・focus、新着保留を検証する。公開リレーへの実投票はしない。

最終検証：npm test 645件成功、npm run build成功、git diff --check成功。ブラウザーUIは1280px／320px×通常／こたつの4条件でPASS。native dialogの×・Escape・背景クリックも確認した。実iPhone Safari/PWAでの実指のジェスチャー・慣性スクロール、実NIP-07拡張／NossKeyサービスの承認、公開リレー上のアンケートとの互換性は未確認。合成イベントのUI試験を実機検証済みとは扱わない。

この受信段階では作成とkind:16の埋め込みは対象外だった。作成は下記の追加実装で対応した。kind:16は後述の操作・埋め込み対応で追加した。

## 変更ファイル

新規：`src/poll/{data,controller,context}.ts`、`src/nostr/polls.ts`、`src/components/{PollCardBody,PollResultsModal}.tsx`、`src/styles/poll.css`、`tests/poll.test.ts`、`tests/poll-network.test.ts`、`tests/polls-ui.tsx`、`tests/polls.html`、本記録。

統合：`src/{App,main}.tsx`、`src/components/{PostBody,PostCard,PostFooter}.tsx`、`src/nostr/{client,publish,timelinePlan}.ts`、`src/post/comment.ts`、`src/persistence/data.ts`、`README.md`。

既存のREQ期待値更新：`tests/{article-network,client,follow-timeline,generic-repost-network,kind7-network,nip22-network,reaction-network,repost-network}.test.ts`。購読kindに1068を加えた期待値だけを変更し、90＋10の予算や接続数・他kindの動作検証を維持した。

## アンケートカードのUI調整（2026-11-22）

配色が青いままだった理由は、アンケートの選択色・投票・結果ボタンが通常モード共通の `--color-button-primary` を直接参照し、こたつテーマがこの変数を上書きしていなかったため。共通primaryを変更すると他画面にも影響するため、`.poll` 内の `--poll-accent` / `--poll-accent-hover` を通常時は既存primaryへ結び、こたつ時だけ上書きする。暖色は既存の `--kotatsu-canvas-color` と `--color-button-active` のcolor-mixから作る。通常アクセントはcanvas75%、hoverは85%、activeは90%。結果ボタンのhover/activeは既存 `--color-button-hover` / `--color-button-active` を使う。白い主操作文字は既存 `--color-button-primary-text` を維持。暖色フォーカスは同じアクセント色を使用し、共通のリング幅・キーボード操作・pointerフォーカス制御を変更しない。投稿フッターや他画面のprimary色、結果グラフは変更しない。

長文の展開ボタンと同様、ボタン群だけを `width:66.666%; margin-inline:auto` とし、2つの子ボタンは均等flexのまま。全幅時の16px gap・左右8px padding・16px文字のままだと、320px画面で各ボタンの内容幅が約61pxとなり、5文字の「結果を表示」（約80px）が折り返す。そのため480px以下だけgap12px・左右padding4px・14px文字にし、内容幅約71pxに70pxのラベルが収まるようにした。最小高さ44px、共通影 `--shadow-button`、角丸・枠線を維持。overflowやclipを変更せず、影は本文端から十分離して描画する。

実ブラウザーの描画矩形（通常／こたつ両方で同じ値、端数は丸め）：

|画面幅|本文幅|ボタン群|各ボタン幅|gap|高さ|
|---|---:|---:|---:|---:|---:|
|320px|262px|174.7px|81.3px|12px|44px|
|1280px|762px|508.0px|246.0px|16px|44px|

両サイズで約66.666%、中央・均等幅・1行ラベル・影の余地をgetBoundingClientRectとRangeで検証。主操作の文字コントラストは通常約5.17:1、こたつ約8.81:1。radio/checkboxと結果ボタンのアクセント一致、disabled表示、日時の維持とPollバッジの削除も確認する。`tests/poll-ui.test.ts` はPollだけが消え、Reply／Quote／Mention／Reference／Repostが残ることをSSRでも検証する。投票・署名・集計・通信・AA・有効無効判定には変更を加えていない。

今回変更したファイル：`src/styles/poll.css`、`src/styles/kotatsu.css`、`src/components/PostCard.tsx`、`tests/polls-ui.tsx`、`tests/poll-ui.test.ts`、`tests/reply-filter-network.test.ts`、`README.md`、本記録。

UI調整の検証結果：npm testは646件成功、npm run build・git diff --checkは成功。1280px／320px×通常／こたつの4条件で実コンポーネントの自動UI試験がPASS。実Tabキーでボタン／radioの2px暖色リングを確認した。共通フォーカス指定と同じ優先度では元のリング色が勝つため、`.poll__actions` / `.poll__option` に限定した指定で優先度を明示した。通常のリングには変更を加えない。実ポインターのhover／押下中も確認し、投票はhoverでcanvas85%・activeで90%、結果はactiveで既存の暖色押下背景となることを確認した。投票・再投票・結果集計・スワイプ終了・スクロール／focus復元・disabledの従来試験もPASS。実iPhone Safari/PWAの描画と実指操作は未確認。公開リレーへの実投票、commit、pushは行っていない。

全体試験中に既存の返信フィルタ通信テストで初回親投稿REQと測定開始の競合を再現したため、そのテストだけは初回の2つの親ID取得REQが揃ってから「Mention／タブ操作による追加REQがない」ことを計測するようにした。期待件数を緩和せず、アプリの通信処理は変更していない。単独5件も成功。


## アンケート作成（2026-11-22）

### 調査と共通化

通常Composerはインラインとnative dialogで同じフォームを共有し、Controllerが署名済み再試行・添付メタデータを保持する。アップロードの逐次処理、prepareMediaによる画像縮小／動画無変換、Blossom認証、URLに対応するimeta生成を `src/upload/draft.ts` に抽出し、通常投稿とアンケートの双方から使用する。画像設定は通常Composerが持つ現在のアカウント設定を利用する。新しいアップロード先・通信クライアント・常時購読は追加しない。[NIP-92](https://github.com/nostr-protocol/nips/blob/master/92.md)に従い、本文に残るアップロードURLだけへurl/m/xのimetaを付ける。

`poll/composeData.ts` が入力とイベント生成、`poll/composer.ts` が独立したセッション下書き・署名済み再試行、`PollComposerModal` が表示を担当する。既存parsePoll、共通Signer、eventPublisherを再利用する。kind:1018の投票・結果集計処理と購読条件は変更しない。

### フォームとライフサイクル

＋メニューの「アンケート作成」から開く。インラインの通常投稿下書きは変更しない。投稿モーダルからは同じReact更新内で元モーダルを終了して作成モーダルへ切り替え、通常終了と同様に返信・引用対象を解除する。本文と添付URLは残す。元モーダルの遅延フォーカス復元を切り替え時だけ抑制し、新しいモーダルからフォーカスを奪わない。単純な開閉待ちタイマーは追加しない。閉じても通常投稿モーダルを開き直さない。

質問と右側の🖼️は高さ70px、ボタン幅60pxで通常Composerと共通のクラスを使う。画像／動画の複数選択、途中の本文編集、逐次URL追加、部分失敗、ファイル選択キャンセルを共有処理で扱う。ファイル選択だけでは公開しない。アップロード中は投稿を無効化する。

選択肢は2〜64件、安定した英数字IDと表示ラベルを分離する。追加ボタンはユーザーの追加指示に従い左寄せ。2件時は削除ボタンを生成せず、削除列の幅は維持する。質問・全選択肢は空白だけを拒否する。初期投票方式は単一選択。締切は翌日21:00（利用者のローカル時刻）を初期値とし、native日付入力・24時間・5分刻みで指定する。正規化された不正日付、存在しないDST時刻、重複するDST時刻を拒否し、署名前と公開直前に未来であることを確認する。

通常ComposerのvisualViewport監視を `compose/viewport.ts` に抽出して再利用する。固定ヘッダーとスクロール本文、既存useSwipeDismiss、FilePickerGuard、フォーカス／body固定とスクロール復元を使用する。閉じ方によらず同一アカウント・同一セッションの質問・選択肢・締切・メディアを保持し、成功時に初期化する。アカウント切替／ログアウトで下書きと署名済み再試行を破棄し、遅い結果を無視する。新しい永続保存は設けない。

### 公開と安全性

現在の全writeリレーへkind:1068を公開する。relayタグはその集合からsafeRelayHintで安全性検証・正規化・重複排除した最大4件だけ宣言する。安全な投票先がなければ公開しない。本体の公開先を4件に減らさない。optionは入力順、polltypeとendsAtは明示し、アップロード時だけimetaを加える。emoji/clientタグは生成しない。

生成データをparsePollとサイズ制限で検査し、共通NIP-07／NossKey Signerを使用する。署名後の著者・kind・content・tags・created_at・ID・署名も検査する。既存eventPublisherの最初の肯定的OKで成功する規則をそのまま使い、残りリレー向けの独自中断は追加しない。全失敗・署名拒否では下書きを保持し、同じ内容の再試行は同一kind・tags・created_at・ID・署名を利用する。編集時は再試行キャッシュを破棄する。公開直前に再度アカウントと締切を確認する。

### 結果モーダルのフォーカス

不要な初期リングの原因は、PollResultsModalがモーダル初期フォーカスを常にキーボード操作として登録していたこと。既存の入力方法追跡currentKeyboardを参照し、pointerで開く場合はpointer扱い、Tab操作時は既存リングを表示する。outlineを一律に消さず、作成モーダルも同じ入力方法に従う。

### 変更ファイルと検証

新規：`src/poll/{composeData,composer}.ts`、`src/upload/draft.ts`、`src/compose/viewport.ts`、`src/components/PollComposerModal.tsx`、`src/styles/poll-compose.css`、`tests/poll-compose.test.ts`、`tests/poll-compose-network.test.ts`、`tests/poll-compose-ui.tsx`、`tests/poll-compose.html`。

統合：`src/compose/controller.ts`、`src/components/{Composer,PollResultsModal}.tsx`、`src/{App,main}.tsx`、`src/nostr/publish.ts`、README、本記録。以前からの未コミットの受信／投票／カードUI変更は保持する。

単体・通信テストは合計656件成功。模擬NIP-07／NossKey、2/3/64選択肢、不正データ、DST、署名拒否・改変・締切越え・アカウント切替、同一イベント再試行、逐次アップロードと部分失敗を検証した。ローカルWebSocketリレーでは全writeへの同一イベント送信、1件の肯定的OKが無応答リレーを待たず成功すること、既存TLでの受信とparsePoll再検証を確認した。公開リレーへ接続・投稿しない。

ブラウザー試験は実App／Composer／PollComposerModal／PollCardBody／結果モーダルを使用し、1280px／320px×通常／こたつの4条件でPASS。追加ボタンの本文左端との差は0px、メディアボタンは60×70px、質問の高さも70px。質問幅は1280pxで580px、320pxで182px。横はみ出し、削除列の幅、モーダルの重複なし、独立下書き、切り替え時のfocus、scrollY復元、ファイル選択キャンセル、失敗後再試行、合成TouchEventによるスワイプ、初期リングなし／Tab後リングありを検証する。visualViewportを高さ300px・上端30px相当に縮小した試験ではモーダルが表示範囲内に収まり本文をスクロールできた。

npm test・npm run build・git diff --check成功。実iPhone Safari/PWAのキーボード・日付／ファイル選択UI・実指スワイプ／慣性スクロール、実NIP-07／NossKey承認、実Blossomへのアップロード、公開リレーへの公開は未確認。ブラウザーの合成イベント・模擬viewportを実機検証済みとは扱わない。commit／pushは行わない。


## 元アンケートへの操作・埋め込み（2026-11-23）

### 既存の制約と仕様確認

フッターは1068のReply／Quoteを明示的に禁止し、共通ComposeTarget・Reaction・Zap・Generic Repostの対象集合、EventReference／Repository／DetailControllerも1068を含んでいなかった。QuotePreviewは本文表示だけで、Referenceは先頭1行の表示だった。通常PollCardBodyの確認済み状態は既にアンケートID単位で共有されていたが、本人票確認の中断用signalは最初の表示箇所に結び付いていた。

公式の[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)、[NIP-22](https://github.com/nostr-protocol/nips/blob/master/22.md)、[NIP-25](https://github.com/nostr-protocol/nips/blob/master/25.md)、[NIP-57](https://github.com/nostr-protocol/nips/blob/master/57.md)、[NIP-88](https://github.com/nostr-protocol/nips/blob/master/88.md)を確認した。1068は通常イベントなので、返信はNIP-22のE/K/Pとe/k/p、リポストはkind:16＋k=1068、Reactionはkind:7、Zapは既存kind:9734のイベント宛経路を使う。Zap Poll（6969）は実装しない。

### 操作対象と送信

|操作|送信kind|対象タグ|
|---|---:|---|
|Reply|1111|root E/K/P、parent e/k/pともに元アンケート（直接返信）。K/kは1068|
|Quote|1|qに元ID・安全なヒント・著者。本文neventにもkind1068を明示|
|Repost|16|eに元IDとリレーヒント、pに元著者、k=1068。既存の保護投稿／ブロードキャスト／再試行規則を利用|
|Reaction|7|eに元ID・ヒント・著者、pに元著者、k=1068。肯定的OK後だけ既存Reactionを削除|
|Zap Request|9734|eに元ID、pに既存規則で解決した受取人、k=1068|

直接Replyは通常返信kind設定にかかわらず1111。poll起点の1111への返信もroot1068を保ち、parentだけを1111へ進める。NIP-10のkind:1スレッドや外部スコープのルールは別のまま。root／parentの既知イベントが矛盾する場合は拒否する。署名・肯定的OK・失敗後再送は既存Controller／Publisherを再利用する。

kind:16の証拠から元アンケートを解決し、外側イベントを操作しない。Reactionの表示・保存キーにも1068を追加した。Zapは対象判定、ローカルレシート／公開証拠のkind集合に1068を加えるだけで、LNURL・callback・BOLT11・ハッシュ・サービス鍵・金額・期限検証は変更しない。既存zapタグによる単一受取先指定も維持する。

### 取得と埋め込み

EventReference、共有Repositoryの検証・キャッシュ、埋め込みJSON検証、DetailController、Quoteのnevent解析に1068を追加する。kind未指定のReference／Quoteは従来の1→1111→7に1068を最後の1候補として加える。対象ID限定・最大4kindの有限探索であり、参照キュー・タイムアウト・容量・リレーヒント予算は増やさない。kind明示ならそのkindだけ取得する。

Generic Repostは既存のresolveGenericRepostでk／ID／著者／署名／期限／サイズと元イベント構造を検証する。kなしは検証済み埋め込みJSONからだけ判定し、不正JSONを別取得で救済しない。元1068を別のTL投稿として追加しない。IndexedDB復元のrepostTargets／replyParentsにも、検証済み1068を保持できるようにした。主90件＋Generic10件の初回100件予算・購読数は変更しない。

QuotePreviewで検証済み1068のときだけ通常のPostBodyと共通PollCardBodyを組み合わせる。Referenceの1068は1行制限を使わず、選択肢・投票・結果・締切を表示する。通常のReference本文もQuoteと共通の複数行表示を使う。本文のさらに内側のReference展開は無効のまま。親カードをクリック領域にせず、pointer-eventsの一律変更もしない。埋め込みに投稿フッターは追加せず、kind:16の外側フッターと元イベント詳細の共通フッターを使う。

長いReference本文は既存の中間省略が適用されるため、複数アンケートが中間にある場合は「全文を表示」で展開できる。既存の折り畳み・全文展開・本文の不変性を維持する。

### 状態共有と終了処理

PollContextに現在のviewerを渡し、埋め込みも同一PollControllerを使用する。確認済み票・busy・error・署名済み再試行は元1068のIDで共有する。成功票が更新されたら各表示の選択を確定票へ揃え、失敗時は選択中の内容と旧確定票を維持する。未送信の選択操作は各表示内の入力であり、まだ投票済み扱いにしない。

本人確認の利用箇所はIDごとにAbortSignalの集合で管理する。同じIDへの確認は1回だけ開始し、1箇所が非表示になっても他の可視利用箇所があれば続行、最後の利用箇所が離れたら中止する。結果取得による一時中断、アカウント変更、suspendでは利用箇所とリスナーも解放する。既存の1ワーカー・最大64状態・本人100件／2MiB／8秒、結果1000件／2MiB／8秒を維持する。

結果はボタン操作時だけ取得する。詳細モーダル上から開く場合も、結果モーダルは元のbody固定を所有し直さず、閉じたら元ボタンにfocusを返す。詳細側の履歴・内部スクロールは保持する。無効な表示・計測用コピーからは投票／結果操作を開始させない。

### レイアウトと検証

320pxでは外側本文262pxに対し、埋め込み本文は約209.8px、2/3幅の操作群は約139.9px。従来14px文字と左右4px paddingでは「結果を表示」が収まらなかった。480px以下のquote-card内だけgap8px・左右1px・12px文字とし、各ボタン約65.9pxに1行で収める。高さ44px、2/3幅・中央・既存影・テーマ配色は維持する。通常カードのボタンを変更しない。1280pxでは埋め込み本文約659.8px、操作群約439.9px。

追加テスト：`tests/poll-actions.test.ts`（タグ、署名、不正参照、共有キャッシュ、再送・削除順序、永続復元、共有利用箇所、Zap対象）、`tests/poll-embedding-network.test.ts`（実ローカルWSの1068 ID取得、1018確認／送信、結果、CLOSE、共有接続）、`tests/poll-embedding.html`／`tests/poll-embedding-ui.tsx`（実Appと実カード）。`tests/zap-kinds.test.ts`の対象表にも1068を加え、署名済みBOLT11・ローカル／公開レシート証拠と保存復元、リポストの金色表示、偽造・対象kind不一致の拒否を確認する。

UIは通常／こたつ×320px／1280pxでPASS。通常・Repost・Quote・Referenceからの投票／再投票、複数選択、同一IDの確定票共有、結果の操作時取得、結果終了後のfocus／scrollY、詳細からの結果表示後の内部scrollTop、RepostのReaction／Repost操作が元1068を指すことを検証した。2種類のアンケートを複数箇所に表示しても本人票確認は合計2回。通常参照が先頭1行のまま共存すること、ボタン幅／ラベルの実描画矩形も検証した。

### 今回の変更ファイル

- 操作・対象：`src/compose/{comment,controller,resolve,target}.ts`、`src/post/{comment,presentation,quote,reaction,reply,repost}.ts`、`src/reaction/{events,store}.ts`、`src/zap/{data,publicReceipt,receipt}.ts`。
- 取得・復元：`src/nostr/{client,repository,validation}.ts`、`src/reference/lookup.ts`、`src/detail/controller.ts`、`src/persistence/data.ts`、`src/timeline/store.ts`。
- UI・共有：`src/{App}.tsx`、`src/components/{PostCard,PostFooter,QuotePreview,ReactionAction,PollCardBody}.tsx`、`src/poll/{context,controller,data}.ts`、`src/styles/poll.css`。
- 上記テスト、README、本記録。既存の未コミット変更は維持し、commit／pushしない。

実機iPhone Safari/PWA、公開リレー上の実イベント、実アカウントの署名承認、実LNURL請求書発行・送金は未確認。模擬Signer／ローカルWS／ブラウザーの合成操作を実サービス・実指検証とは区別する。

最終検証：`npm test`は665件成功（失敗0）、`npm run build`成功、`git diff --check`成功。通常の既存アンケートUI（投票・再投票・ゲスト・締切・結果・下スワイプ・新着保留）とアンケート作成UI（下書き・添付・切り替え・再送）も1280px通常テーマで再検証してPASS。ビルドには既存のchunkサイズ／静的・動的import混在の警告があるが、型チェック・生成は成功した。

## 2026-11 CW併存と狭い幅の作成フォーム

通常投稿側のCW設定はアンケート作成に引き継がない。受信済みCWアンケートは共通の本文ゲートを解除した後にだけ選択肢・結果表示をマウントする。

追加されたiPhone画面収録（約2.75秒）では、外枠と固定ヘッダーは動かず、本文フォームだけ横に移動している。通常位置では締切日入力の右枠が本文右端で切れ、右へスクロールすると右枠が現れる。他の質問・選択肢・時刻選択欄は本文幅内に収まっている。キーボード非表示時にも発生しており、外枠のviewport監視が原因ではない。

日付欄には既存の `width:100%; padding:8px; border:1px` がある。WebKitのiOS native dateテーマは、百分率幅に対して最小幅と `box-sizing:content-box` を強制する経路を持つ。この場合、本文幅305pxに対して入力外寸が323pxになり、左右paddingとborderの合計18pxが横スクロールを発生させる。動画とこの幅計算が一致する。

根拠：
- [WebKit 301648](https://bugs.webkit.org/show_bug.cgi?id=301648)：iOSでdate/time入力の100%幅とpaddingが幅超過を起こす報告。macOSでは再現しないことも記録されている。
- [RenderThemeIOS::adjustInputElementButtonStyle](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/rendering/ios/RenderThemeIOS.mm)：固定値でない日付入力の最小幅とcontent-boxを設定する。
- [RenderTheme::adjustStyle](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/rendering/RenderTheme.cpp)：appearance:noneの場合、nativeテーマ調整へ進まない。

修正は600px以下の作成モーダルの日付入力だけに `appearance:none`（WebKit接頭辞併記）と `box-sizing:border-box` を適用する。既存のpadding・枠線・高さ・幅100%は維持し、input type=dateとnative picker、縦スクロール、スワイプ終了、署名・送信処理は変更しない。横方向のoverflow隠蔽や固定幅への変更は行わない。広いPC画面には適用しない。

`/tests/poll-compose.html?ios-date` は、native外観が残る日付入力にcontent-box調整を模擬するテストモード。修正前は375px画面で本文幅305px、内部scrollWidth323px、日付の右端が本文より18px外となって失敗する。これはWebKitテーマの幅調整のモデルであり、実iOSエンジンやタッチ操作を再現したとは扱わない。修正後のiPhone実機での最終確認は引き続き必要。

`/tests/poll-compose.html?width=320`（375、1280も可）は指定幅のiframeで既存UIテストを実行する。各コントロールの実描画矩形と内部scrollWidthを検証し、`&kotatsu` でこたつモードも確認できる。
