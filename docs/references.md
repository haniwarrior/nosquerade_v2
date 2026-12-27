# ReferenceとMention（2026-11-13）

## 調査と再利用

本文はbodyTokens→PostBody、QuoteはquotePresentation→QuotePreview、投稿参照はEventRepositoryのforeground／preview取得に分かれていた。ProfileRepositoryとUserInfoContext、単一のDetailController／native dialog、PostCard／PostFooterの各操作Contextを再利用した。専用リレープールや常時購読、Zap送信処理は追加・変更していない。

## 分類・表示

- 有効なnpub／nprofileはMention。バッジは`@ Mention`、本文とaboutの名前は既存ユーザー情報モーダルを開くbutton。復号した公開鍵と検証済みヒントを渡す。
- 表示名の優先順位はdisplay_name→displayName→name→username。制御文字検査・128コードポイント上限・短縮npubフォールバックを維持。プロフィールの独立した@username行は従来の役割を維持する。
- note／neventはReference。既存のqタグおよびPrimal互換Quoteに対応するIDを先に除外する。Reply／Repost判定を変更しない。naddr、不正なURIは原文を保持する。
- 参照は登場順・ID重複排除。32件まで（既存本文の128トークン等の上限も適用）。上限を超える新しい参照は原文テキストとして残す。元イベントは変更しない。
- 本文の参照位置にQuote・Repostと同じQuotePreviewを表示する。日時と複数行の本文を表示し、長文はPostBodyで中間を省略して「全文を表示」で開く。URL・メディアリンク・Mention・ハッシュタグ・絵文字・CWを共通描画する。内側の参照はリンクに留める。
- compact指定は画面外での取得中止・解放と識別用のクラスに使う。sfx-songは引き続き専用カードで表示し、JP-04の親取得は再生操作時に限る。表示する行が増えると表示範囲内のプロフィールや絵文字画像の読み込みが増える場合がある。参照取得の上限と共有キャッシュは維持する。
- aboutは同じ抽出・重複排除を使い、通常の埋め込みカードで本文を表示する。Referenceバッジは付けない。

## モーダルと取得

既存の単一投稿詳細モーダルにReference一覧ページを追加。タイトル・閉じる・戻るは固定、一覧だけスクロール。通常PostCardの全文・共通フッターを使用し、各操作はAppの既存Contextへ委譲する。Reply／Quoteからの詳細移動も同じ履歴を使う。

最初の5件だけを順次取得し、さらに読み込むごとに5件追加。未追加行の一括取得はしない。失敗は該当位置に残す。戻ると追加件数・取得済み行・一覧スクロール位置を復元する。履歴32ページ、非表示の一覧データを含め50イベント／2MiBを目安に古い非表示ページの本文を解放する（戻った際は必要なら再取得）。閉じる・アカウント切替・画面移動で中止する。

既存getQuoteのpreview待ち行列、共有LRU、重複要求共有、NIP-11・接続・タイムアウト・ヒント制限を利用。2026-11-29以降のQuote／Referenceは、kindの有無によらずID指定の有限汎用取得1回へ変更した（末尾参照）。kind・authorヒントは実イベントとの照合制約として維持する。内側プレビューはIntersectionObserverで画面内だけ取得し、画面外への移動で中止・ローカル表示データを解放する。本文高さの再計測では同一イベントを保持し、再マウントによる取得ループを防ぐ。長文計測は内側PostBodyのトークンを外側の添字として数えない。

## 検証

- 単体：分類、Quote除外、ヒント、重複、上限、表示名、about、5件追加、失敗位置、戻る、循環、キャンセル、kindフォールバック。
- ローカルWebSocket：実REQのids／kinds／limit、初回5件・追加5件、共有接続1本、有限同時購読、キャッシュ再利用、CLOSE、TL非挿入を検証。公開リレーへ投稿しない。
- Safari：tests/references.html（1025px）とtests/references-mobile.html（320px、こたつ配色）の両方でPASS。本文Mentionの復号先、当時の1行表示（現在は複数行）、5→10→12件、共通フッター、全文、一覧スクロール、横はみ出しなし、終了後の位置復元を確認。
- iPhone実機・PWA、外部署名拡張を伴うReference内の全操作の実送信は未確認。UIページはモック取得／Contextであり、実サービス通信・支払いは行わない。既存送信系の模擬Signer／リレー回帰テストは全体テストで確認する。

最終確認：npm testは522/522成功、npm run build成功、git diff --check成功。並列実行時に既存のReplyResolver（20ms待機）と公開Zap（有限待機）のテストが各1回タイムアウト／待機不足となったが、最終の全体再実行は成功。対象の本体処理や待機値は変更していない。ビルドの既存チャンクサイズ・動的import警告は残る。

## 裸のnpub対応

nostr:なしの有効なnpubも共通プロフィールトークンへ変換する。本文・詳細・Reference一覧・aboutは同じデコーダー／表示・ユーザー情報モーダルを利用し、Mention判定も元本文の同じ走査結果を使用する。日本語・空白・改行・括弧・句読点の境界を認識する一方、ASCII単語、URLパス・クエリ・ホスト、メールアドレス等の一部は採用しない。完全な英数字候補を復号し、不正な末尾から有効部分だけを切り出さない。チェックサムと32バイト長の既存検査を維持する。裸のnote／nevent／nprofileは追加対象外。

イベント内のデコードキャッシュはnostr:の有無を正規化して共有し、既存ProfileRepositoryの公開鍵単位の要求共有・キャッシュを維持する。表示名・短縮npub・安全なモーダル操作・原文不変も従来どおり。tests/bare-npub.test.tsに境界、不正データ、混在時の重複排除、共通描画、取得共有の回帰テストを追加。

裸npub追加後の確認：npm test 527/527成功、npm run build成功（既存警告のみ）、git diff --check成功。今回の追加は解析・共通描画の自動テストで検証し、iPhone実機でのタップ操作は未確認。

## 外部スコープCommentの引用・参照（2026-11-14）

QuoteもReferenceと同じ有限取得ラッパーを使用する。明示kindは尊重し、当時は未指定の場合だけkind:1→1111の最大2経路だったが、現在は末尾の汎用取得へ移行した。通常QuoteプレビューとQuoteバッジの詳細取得に適用し、kind:6の元投稿取得やReplyの詳細取得には適用しない。共有preview待ち行列・LRU・8秒タイムアウト・ヒント予算を維持する。

Quoteのqタグの著者、同一IDのneventの著者・kindを統合して取得後に照合する。明示kind:1111も復号・本文除去に対応。著者・kindが矛盾するq/neventや非対応kindは採用せず、リンクを本文に残す。矛盾したq参照を新たなReferenceへ付け替えない。Referenceの重複リンクも著者・kindの矛盾を検出し、同一IDの後続リンクにある制約を落とさない。

`tests/fixtures/quote-external-comments.json`はyabu.meから読み取り専用で取得しID・署名を確認した公開イベント2件（引用19af323a…、引用元c0ca3275…）。引用元はK/k=`#`、I/i=`#ちょビットコイン`のハッシュタグCommentであり、URLはrタグにある。実イベントを変えずにQuote抽出・本文除去・検証・取得・描画テストに使用する。Reference表示UIでは外側のテスト投稿だけを複製し、対象イベントの署名データはそのまま利用する。

`external-comment.test.ts`でスコープ・不正データ・署名・ID・著者・kind・キャッシュ隔離・操作制限・既存返信範囲を検証。`external-comment-network.test.ts`はローカルWSで実際のREQ、未指定時の[1]→[1111]、署名不正の拒否、共有接続とLRU、CLOSEとキャンセル、TL非挿入を検証する。既存のReference追加5件／順序／失敗位置テストも実行する。

Safariの`tests/external-comments.html`（1025px）と`external-comments-mobile.html`（320px・こたつ配色）でPASS。実イベントのQuote埋め込み・詳細、nevent除去、当時のReferenceの1行省略（現在は複数行）・全文一覧、Reply／Quoteの無効化、横はみ出しなしを確認。ブラウザーの取得は模擬Repositoryであり、公開リレーへの自動投稿・送金は行わない。iPhone実機・PWAは未確認。

同一IDへの未指定kind検索と明示1111検索が同時に走る場合、kind:1の未発見結果を1111の取得へ流用しないよう、共有中の要求キーをID＋要求kind（1111は表示／通常用途も区別）にした。同じkind・同じ用途は共有し、LRUは引き続きID共通。previewの1並列／待機32とforegroundの既存枠は維持する。この競合についても回帰テストを追加した。

最終確認（外部Comment対応）：npm test **536/536成功**、npm run build成功（既存のチャンクサイズ／動的import警告のみ）、git diff --check成功。現在のmainを維持し、commit・push・mergeは行っていない。

変更ファイル：
- 表示用スコープ検証・参照情報：src/post/commentDisplay.ts（新規）、comment.ts、reply.ts、quote.ts、reference.ts。
- 取得・共有・履歴：src/reference/lookup.ts、src/nostr/repository.ts、previewQueue.ts、src/detail/controller.ts。
- 共通UI：src/components/QuotePreview.tsx、PostCard.tsx、PostFooter.tsx。
- テスト：tests/quote.test.ts、external-comment.test.ts、external-comment-network.test.ts、external-comments.tsx、external-comments.html、external-comments-mobile.html、fixtures/quote-external-comments.json。
- ドキュメント：README.md、docs/nip22-replies.md、docs/references.md。


## 2026-11-29：note／nevent汎用取得の第1段階

### 認識と取得

調査時のmain `84b1cab`を基礎に実装。`decodeEventReference`をNIP-19のID・ヒント復号だけに限定し、Quoteのkind allowlistから分離した。bodyTokens・Quote互換解析はこれを共有する。有効なnostr:note／nostr:neventはkindにかかわらず認識する。q優先、一意なQuote、Primal互換eとの一致、著者/kind矛盾の拒否は維持。複数Quote・座標qではリンクを除去せず、内側整形でも唯一の参照情報が消えることを防ぐ。

`referenceLookup`はpurpose:referenceを設定するだけの冪等なアダプターになり、二重に適用しても同じ関数を返す。4kind fallbackとApp/QuotePreview間の最大7回の再検索はなくなる。`EventRepository`はこの用途だけをID汎用取得へ振り分ける。REQは `{ids:[id], limit:1, until:now+600}` でkind/authorによる事前絞り込みはしない。ヒントが矛盾した実イベントは各consumerで拒否する。IDを共有する別のconsumerへ、その失敗を流用しない。

共有rx-nostrプール・8秒・preview同時1/待機32・foregroundの迂回・LRU50件/2MiBを利用する。同じIDの汎用取得は実行中の原本要求を共有し、preview待機キーはauthor/kind制約も区別する。単独ページと同じ安全な複数ヒント利用、最大8取得先・起動中の新規ヒント宛先8の制限を使う。既存NIP-11購読キュー、CLOSE、最後のconsumerの中断、TLへの非挿入も維持する。kind16の元イベント取得等、既存の構造検証に必要な有限取得は別に生じ得る。

### 検証と表示

ID・署名・日時・サイズ・期限を検証後、描画能力を判定する。`event/display.ts`の共通構造チェックをRepositoryとDetailControllerで利用する。kind16は既存のGeneric Repost証拠検証も通す。Reply親・Repost送信・Reaction等の厳密な用途とは別で、汎用参照で発見した未知kindをそれらの既知イベントAPIへ公開しない。

- 対応kind: **1 / 6 / 7 / 8 / 16 / 20 / 21 / 22 / 1068 / 1111 / 30023 / 30030** と kind:30078 の sfx-song。各kindは従来の構造条件を満たすものに限る。1111は既存の外部スコープ参照表示を維持。
- Reference一覧・Quote/Reference詳細は同じ集合を利用する。記事はID固定版のMarkdown詳細、一覧も既存PostCardを使用。Repostバッジから元イベントへ移動できる。
- 自動プレビューは既存QuotePreview・Poll・Reaction・メディア・記事plain表示を再利用。6/16のJSON原文は表示せず、既存の元イベントプレビューへ接続する。Referenceそのものの再帰展開はしない。
- 表示未対応kind: 署名済み原本を取得した場合、`LookupError('unsupported')`にkindと検証済みeventを保持し、既存LRUで有界に再利用する。通常のPostCardへは渡さない。プレビュー・一覧・詳細には「未対応のイベントです。」という状態案内だけを出す。未知kindの本文・通常操作・kindバッジ・copyは表示しない。
- 未発見、timeout、network/CLOSED、invalid、busyは取得エラーとして区別する。詳細・一覧の既存案内を使用し、プレビューは既存の取得不可案内へまとめる（未対応だけは別案内）。未署名のkindヒントだけで検証済み未対応を偽装しない。

Reference32件・一覧5件ずつ・履歴32ページ、本文128トークン、ID重複除外、自己参照除外、既存のスクロール/フォーカス/新着保留を維持。認識したものは既存カードまたは状態案内へ置換し、Reference/Quoteバッジで開ける。上限超過・不正参照・制約衝突・内側の再帰抑止では原文を保持する。CW配下の本文・プレビューは解除前にマウントしない。取得した参照は通常TLや自分宛てタブへ追加しない。

### 今回の範囲外

naddr、aタグ座標参照、裸note/nevent、短い本文リンク、未対応共通カード・kindバッジ・コピーは第2段階以降。nevent30023の固定IDを最新版へ置換せず、既存kind16の記事aタグによる最新版取得も変更しない。通常TL90＋10、自分宛て100候補、Reactionの独立100、送信可能kindも変更しない。

### 検証

`reference-generic.test.ts`は模擬鍵の署名済み1/6/7/16/20/21/22/1068/1111/30023と未対応42をローカルWSで取得する。認識・単一REQ・冪等ラッパー・キャッシュ・ヒント矛盾のconsumer分離・一覧/詳細・不正署名/ID/時刻/期限・CW非マウント・非再帰・LRU・timeout/CLOSE/中断を確認する。認識・汎用REQ・一覧の3回帰テストは修正前に失敗し、修正後に成功した。

既存Quote/Reference・外部Comment・Poll/Reactionの旧fallback前提を更新し、送信形式と厳密な操作対象判定のテストも維持する。公開リレーへテスト投稿せず、実アカウント署名も行わない。実機Safari・公開イベントでの新しい実通信は未確認。

第1段階の最終検証: `npm test` **698件成功・失敗0**、`npm run build`成功（既存の動的import混在・チャンクサイズ警告あり）、`git diff --check`成功。全体実行中に既存Zap公開証拠テストが一度timeoutとなったが、当該14件の単体再実行と、その後の全698件再実行は成功した。Zap本体・そのテストには変更していない。ブラウザーUIとiPhone実機の新たな確認は未実施。


## 2026-11-30：未対応kindと本文表示の第2段階

以下は上記第1段階からの表示仕様の更新である。汎用ID取得と対応kind判定は引き続き分離する。

### 検証済み未対応イベント

Repositoryの検証を通った原本をマークし、unsupportedエラーの原本をDetailController・一覧・QuotePreview・イベントページで再利用する。独自Lookupからの原本は署名・ID・日時・サイズ・期限とID/author/kind制約を再検証する。kindヒントだけ、未取得、不正原本から未対応カードを作らない。

共通PostCard／内側quote-cardの日時・背景・影・余白を使用し、本文は「未対応のイベントです」に固定する。未知contentをPostBodyで解析せず、CW下ではこの本文も解除までマウントしない。ヘッダー右側のkindボタンはイベントIDとkindを含むneventをコピーし、成功／失敗を別々に通知する。失敗時は手動選択用IDを表示する。詳細のフッターは元のpubkeyの🎭だけで、送信可能kindは広げない。未発見・timeout・CLOSED・invalid・busyは別の取得状態案内とする。

### 本文内の参照と上限

通常本文では最初の有効な参照を出現位置の独立ブロックへ置換し、前後の文章を保持する。Quoteとして採用された参照はReferenceカードを二重生成しない。重複・32件を超える参照は短いリンクを残す。複数qタグで一意なQuoteを選べない場合は、本文の有効な参照を通常のReferenceカードにする。矛盾する制約・自己参照・不正識別子は原文を保持する。

Quote／Reference／Repostの内側ではReferenceカードを再帰生成せず、「参照イベントを表示」リンクを使う。リンクは既存DetailControllerのreference経路へ接続し、履歴・戻る・スクロール・フォーカスを共有する。contextがない表示にもnote単独ページのhrefを残す。リンクを描くだけではREQを開始しない。

本文の従来128 rich-token上限以降も有効なnostr:note/neventのみを表示用リンクとして回収する。回収は最大1024件（64KiB本文の範囲をカバー）で、プロフィール・メディア取得上限は増やさない。32件自動カード、一覧5件ずつ、履歴32ページ、preview同時1・待機32、共有LRU50件／2MiBを維持する。同一ID取得はRepositoryで共有する。CW解除前は本文／参照をマウントしない。通常TL90＋10、自分宛て100候補、Reaction独立100には変更がない。

MarkdownはASTの対象テキストだけを変換し、コード・通常リンクURL・HTML安全性を維持する。記事TLのplainプレビューは従来どおり追加取得しない。naddr／aタグ／裸note・nevent、署名・送信機能の拡張は未実装。

### 検証

reference-display.test.tsに信頼境界・共通カード・失敗状態・本文上限・複数Quote・記事AST・一覧／詳細・遅延応答中止の回帰テストを追加した。既存のローカルWebSocket署名済みfixture取得テストも維持する。reference-display.htmlの実コンポーネントUIは320px／1280pxと通常／こたつの4組で成功。本文とカードの幅はそれぞれ262px／762px、横はみ出しなし。コピー成功／失敗、ユーザー情報だけの操作、CW非マウント、短いリンク、一覧の戻る／スクロール／フォーカス復元を確認した。クリップボードと取得先は模擬で、実OSの権限ダイアログ・公開リレー・iPhone Safari/PWA実機は未確認。

第2段階の最終検証：`npm test` **705件成功・失敗0**、`npm run build`成功（既存の動的import混在・チャンクサイズ警告あり）、`git diff --check`成功。commit・push・デプロイは実施していない。


### 複数qタグの分類修正

従来のquoteReferenceIdsは一意に選ばれなかったqタグも全て除外集合へ追加し、本文の有効なneventを短いリンクへ落としていた。その結果、Reference一覧も空になっていた。除外対象をquotePresentationが実際に選んだ単一QuoteのIDだけへ限定する。複数qタグの本文参照は、出現順・ID重複除外・32件上限を使って通常Referenceへ分類する。qタグだけからカードは作らない。本文nevent間のkind/author制約、およびqタグauthorとの矛盾は引き続き拒否する。埋め込み内は従来どおり短いリンクとし、Mention・pタグ・Reply・受信条件・送信形式には変更がない。

提示イベント755646b1…の構造（2つのq、対応する2つのnevent）を模擬鍵で署名したfixtureで再現し、修正前はReference0件、修正後は2件とバッジ1個になることを確認した。提示された実イベント自体の公開リレー取得は行っていない。

複数q修正の最終検証：`npm test`706件成功・失敗0、`npm run build`成功（既存警告のみ）、`git diff --check`成功。既存UI fixtureに2枚のカード・Referenceバッジ／一覧順序・未対応kind・CWの回帰確認を追加し、320px／1280px×通常／こたつの4組でPASS。iPhone実機は未確認。


## 2026-12-01：第3段階・naddr座標参照

### 認識と分類

`post/coordinate.ts`のDisplayReferenceは、従来のID参照EventReferenceと、IDフィールドを持たない座標参照のunionである。返信・Reaction・Repost送信側のID型は変更しない。座標はkind/pubkey/identifierをそのまま保持し、`a:kind:pubkey:identifier`を内部キーに使う。これはイベントIDではなく、解決後の原本IDと別に保持する。

`eventLink.ts`は既存bech32ライブラリでnostr付き／裸naddrを検証する。special/author/kindの必須TLVは各1個、author32バイト、kind4バイト、dはfatal UTF-8（BOMも保持）。NIP-01のkind0/3/10000〜19999は空dのみ、30000〜39999は空d・コロン・日本語・空白を正規化せず許可する。その他kindは拒否。naddrのTLV値長255バイト、文字列全体5000文字制限を維持し、タグ座標は既存記事に合わせ識別子1024バイトまでに制限する。安全なリレーヒント最大3件のみ採用する。

本文の既存トークン解析に裸naddr境界を追加する。日本語／空白／句読点の隣接は許可し、URL／ASCII単語の部分や壊れたチェックサム・TLVは切り出さない。裸note/nevent、Mention、pタグは拡張しない。最大32自動カード・重複／超過／内側の短いリンクという前段仕様を共有する。

座標qタグが一意で本文にも対応する有効naddrがある場合だけ座標Quoteへ接続する。複数qは本文のReferenceへ戻す。q/aタグだけから本文Referenceを生成しない。aは本文の同じ座標に対する安全なヒントを補完し、未対応の別座標へ推測補正しない。ID・kind・著者の矛盾と自己参照は拒否／原文維持する。

### 有限取得・最新版・保存

既存の記事座標取得・eventLookup・EventRepository・PreviewQueueを共有する。addressableはkinds/authors/#d、通常replaceableはkinds/authorsのみ。通常TL等の接続を共有し、最大8リレー・8秒・要求limit3（NIP-11 max_limitで縮小）、返却候補合計24件／2MiB。REQサイズ・subid長・購読禁止制限も確認し、超過時はbusyとして停止する。rx-nostrの購読キューを使用する。

署名・ID・時刻・サイズ・期限・座標を検証した候補をcreated_at降順、同時刻はID辞書順の小さい方で選ぶ。kind30023の構造検証も維持する。全取得先のEOSE確認後のみ結果を確定する。CLOSED・一部未応答・timeoutは、手元に有効候補があっても成功扱いしない。取得先や候補制限の外にある版まで保証するものではなく、削除履歴の追加検索もしない。

座標別in-flight共有と60秒の座標→実ID別名を既存LRU50件／2MiBへ接続する。ID指定取得は座標の新しい版へ置換しない。readリレー変更時は座標キュー・要求・別名だけを破棄し、既存のID指定Reply要求は維持する。アカウント変更／pagehideは従来のclear/dispose。表示済み詳細履歴では解決版を保持し、別の最新取得で無条件差し替えしない。スクロール位置も座標＋解決IDで分離する。永続ストレージ・常時購読・ポーリングは追加しない。

### 表示・検証

取得原本は既存QuotePreview/PostCard/ArticleBodyを使い、記事の座標はlatest、ID参照はfixed。未知kindは前段の検証済み共通カード・🎭のみのフッター・実IDコピーを再利用する。未発見・不正・通信失敗・busyを未対応カードへ偽装しない。MarkdownのAST・記事幅のsurface配置・日時帯内kindバッジ、CW解除前の非マウントを維持する。内側リンクはクリック時だけDetailControllerへ進み、context外はnostr:naddr URIを保持する（単独ページは追加しない）。

新規naddr.test.ts／naddr-network.test.tsで、厳密復号・UTF-8・空d・コロン・kind範囲・境界・q/a分類・32件上限・ID/座標の分離・キャッシュ／中断・履歴版保持・通常本文／CW、および2つのローカルWSリレーで版選択・同日時ID・部分EOSE／CLOSED／timeout・NIP-11制限を確認する。既存のID専用テストモックは、座標unionに合わせてIDが存在するfixtureであることを型に明示しただけで、送信や受信の期待動作は変更しない。

既存reference-display.htmlにnaddr記事と未対応30030を混在させ、320px／1280px×通常／こたつの4条件でPASS。カード左右端、日時帯内バッジ、コード原文、内側リンクから未対応詳細、コピー対象が座標ではなく実hex IDであること、戻る／フォーカスを確認した。通信／clipboardは模擬。公開リレーへのテスト投稿、実Signer署名、実機iPhone Safari/PWA検証は行っていない。

仕様の一次資料：[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)、[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)、[NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md)、[NIP-21](https://github.com/nostr-protocol/nips/blob/master/21.md)、[NIP-23](https://github.com/nostr-protocol/nips/blob/master/23.md)。

第3段階の最終検証：`npm test`712件成功・失敗0、`npm run build`成功（既存の動的import混在／チャンクサイズ警告あり）、`git diff --check`成功。追加のnaddr専用6件も成功。main（開始時168bafc）を維持し、commit・push・デプロイは行っていない。

## 2026-12-04：kindバッジのコピー形式

共通EventKindBadgeは、検証済み原本のIDとkindをNIP-19 neventへ変換してコピーする。既存@scure/baseを用いるencodeEventLinkをeventLink.tsへ追加した。TLVはtype 3（kind、4バイトbig-endian）とtype 0（ID、32バイト）だけで、author・relay・nostr:は含めない。naddr経由でも解決したイベントの固定IDを使い、座標へ置き換えない。バッジの表示・クリック範囲・成功通知は維持し、エンコード／clipboard失敗は既存エラー表示にする。hexへ自動フォールバックしない。上記の過去の検証記録にあるhexコピーは今回変更した。

提示されたkind:40の例との完全一致、既存デコーダーでのID/kind復元、1/1111/30023とuint32境界、不正ID/kind拒否を自動テストする。既存Reference表示UIのclipboard試験もneventへ更新する。イベント原本・取得・Quote/Repost送信・CSSは変更しない。

最終検証：npm test 765件成功、npm run build成功、git diff --check成功。reference-display.htmlは320px／1280px×通常／こたつの4条件すべてPASS。neventコピー成功・clipboard失敗時のエラー通知・naddr解決原本のneventコピー・Reference一覧／詳細履歴・フォーカス・CW保護を確認。clipboardは模擬で、実OSの権限ダイアログとiPhone実機は未確認。既存のZap動的import／大容量チャンク警告は継続。

## 単独ページ起動時のnaddr取得中断とキャッシュ反映（2026-12-06）

### 確認した原因

mainの53a9702を調査した。main.tsxはReact描画と独立してネットワークを作り、load後にAccountController.restoreでログインとreadリレー設定を復元する。単独ページは先に親イベントを取得でき、本文の座標プレビューを開始し得る。設定復元でreadリレーが変わると、createTimelineClient.setRelays→EventRepository.resetCoordinatesが進行中の座標取得・previewキューを中断する。これは旧接続先の結果を採用しないための既存の正しい破棄処理である。

一方、旧QuotePreviewはfetchの中断を含む失敗でfinishedを確定し、接続先変更の通知も取得していなかった。AbortErrorはreferenceFailureの一般通信失敗表示になり、readリレー確定後も同じ参照は再開されない。通常のユーザーページ／SPA遷移では設定確定後に取得しやすく、共有座標キャッシュがある場合は通信前に解決されるため、同じ問題が見えにくい。

Referenceモーダルは手動の取得を新しく開始するため設定確定後の接続先で成功する。しかし旧プレビューはローカルの失敗状態を保持し、Repositoryの更新を購読しない。既存peek(id)も未対応kindを返す用途ではなく、naddrはそもそも固定IDを持たない。座標エイリアスと検証済みイベント原本を共有していても表示へ届かなかった。

署名済みローカルkind:1本文→ヒントなしkind:30078（d=sfx-song/rainy-morning）の条件で、修正前QuotePreviewへ一時的に戻した対照試験を行った。起動中の座標取得を中断すると提示された一般通信エラーになり、Referenceバッジからは未対応カードを取得でき、閉じてもエラーが残ることを実ブラウザーで確認した。これはコード上の競合条件の再現であり、提示された公開イベントの実通信ログからその端末での発生時系列を証明したものではない。

### 修正

- Lookupへ任意のsubscribe／peekReference／networkRevisionを追加し、既存Repositoryの通知・LRU・座標エイリアスを公開する。独立キャッシュは追加しない。peekReferenceは検証済みキャッシュだけを参照し、期限・座標・ID・ヒント整合性を照合する。naddrをpubkeyやIDで代用しない。
- 座標エイリアス登録後にも通知し、イベント原本の登録通知だけが先に届いて更新が欠落しないようにする。resetCoordinates／clearで世代を進めて通知する。
- QuotePreviewは有効時だけ共有更新を監視し、readリレー等の世代変更で取得の完了キーを切り替える。通常のnetwork／CLOSED／timeoutを理由に繰り返し取得しない。取得再開は既存の可視判定・previewキュー・in-flight共有・予算を使う。
- 手動取得で成功した検証済みイベントは、追加REQなしでプレビューへ反映する。背後のpreviewは詳細モーダル表示中に既存仕様で停止するため、モーダル終了時にキャッシュを再評価する。既存の取得済みローカルデータより、新しい検証済み座標キャッシュを優先する。
- referenceLookupラッパーとmainのサービス委譲でもこの通知能力を維持する。BFCacheでクライアントを再生成した場合は、既存プロフィール購読と同様に再接続し、離脱時は利用者の購読を解除する。

kind:30078固有表示、/naddrルート、送信kind、取得先選択、REQフィルター、署名・座標検証、最新版選択、60秒の座標再利用、50件/2MiB、preview同時1/待機32、8秒締切、ヒント/NIP-11予算、ミュート、CWは変更しない。成功した共有データの通知は通信しない。接続先変更時に古い中断処理の代わりに現在の接続先へ有限取得する。固定待機・ポーリング・無制限リトライはない。

### 検証と範囲

- naddr.test.ts: 検証済み座標登録通知、未対応原本、作者矛盾拒否、ネットワーク世代、座標無効化と固定IDキャッシュの分離。
- naddr-network.test.ts: 実共有クライアントと2台のローカルWebSocketリレーでread設定変更を再現。旧REQはAbortError、新接続でauthors/kinds/#d取得、検証済み未対応の共有キャッシュ反映、計2REQを確認。既存の最新版/同日時ID選択、低いNIP-11上限、署名不正、座標不一致、期限切れ、CLOSED、timeout、中断も成功。
- naddr-page.html?width=320（375/1280、kotatsu可）: キャッシュなしのnevent単独ページ、再読込、初期中断からの回復、実取得失敗、Referenceモーダル成功後の反映と追加REQなし、ユーザーページ→イベントページのSPA、ヒント有無、30078、30023、固定nevent、テーマ、横はみ出し、離脱時の購読解除。6条件すべてPASS。
- reference-display.html: 既存note/nevent/naddr、未対応kind、Markdown、モーダル履歴・コピー・フォーカス・CWの回帰試験がPASS。
- npm test: 789件成功。npm run build成功（既存Zap dynamic import／大きいチャンクの警告のみ）。git diff --check成功。

公開リレーへテスト投稿せず、実アカウント署名も行っていない。提示された実イベントの取得・端末のread設定・公開リレーの閲覧制限は実通信で未確認。iPhone Safari実機と本番サイトの直接リロードの最終確認も未実施。実際にイベントがない、閲覧拒否、全リレーEOSEが得られない場合は従来どおり適切な失敗表示になる。

## 座標取得の部分応答と期限（2026-12-06）

前節の起動時中断・キャッシュ更新修正は維持する。今回確認した残存要因は、eventLookupの期限がREQ実送信前から始まり、接続・NIP-11購読枠待ちを含むこと、および全リレーEOSEが揃わないと有効候補も失敗として破棄していたことである。PreviewQueueの待ち時間は、lookup実行前なのでこの8秒には含まれない。rx-nostr内部はNIP-11 max_subscriptionsを確認してから購読を有効化し、ソケット接続前のメッセージはbufferに保持する。実際の送信はconnected状態でoutgoing通知とsocket.sendが行われた時点である。

ローカルの署名済みfixtureでは、有効候補を受信後に別リレーがCLOSED／無応答となると旧実装がnetwork／timeoutになることを確認した。変更後は以下の閲覧用ルールとする。

- 全EOSEが揃った場合は、検証済み候補の最新版。候補なしならnot-found。
- 一部未応答・CLOSED・通信失敗でも、取得終了までに有効候補があればその中の最新版。
- 一部未応答で有効候補がなければ既存のnetwork／timeout等の分類を維持する。
- 最初のEVENTでは確定しない。全応答完了か既存期限で受付を終了する。受け付け済み候補の検証だけを完了させ、created_at降順・同時刻ID辞書順昇順で選ぶ。全世界での最新版を保証しない。
- consumerのabort、ネットワーク世代／アカウント変更、ページ離脱、容量・件数予算超過は成功へ振り替えない。検証中のabortも再確認し、古い候補を返したり保存したりしない。

原本にWeakMapでCoordinateResult（complete、reason=eose/closed/network/timeout、validCandidates）を関連付け、全EOSEと部分応答を区別する。イベントのcontent/tags/JSONを変更しない。これは原本の寿命に従う取得証拠であり、独立したイベントキャッシュではない。既存LRU／座標エイリアスと共に再利用し、部分応答でも既存の60秒再利用条件を維持する。cacheにcomplete=falseとして残っていても、即時に再試行・探索を増やさない。部分応答成功は取得失敗としてエラー履歴へ報告せず、診断上はdeadlineと部分成功を区別する。

8秒・最大8リレー・limit3（NIP-11で縮小）・候補24件/2MiB・preview同時1/待機32・共有LRU50件/2MiBは変更しない。固定IDは従来どおり一致イベントで即時成功する。eventLookupの本体呼び出し元は共有TimelineClientとユーザーページの参照用EventRepositoryであり、いずれも閲覧用途。フォロー／ミュート更新前の確認はreplaceableQuery／muteQuery、プロフィール確認はprofileEventQueryという別経路で、この部分応答ルールを適用しない。

### 診断

既存の開発ビルド＋`?diagnostics=1`の条件、既存500ログ上限の配下に以下を残す。通常利用時は出力しない。

- coordinate.queue / execute: previewキュー登録・実行開始。共通requestIdとusage（preview/foreground/background/page）。Reference一覧の利用者操作はforegroundと記録するが、既存キュー・優先順位は変えない。
- coordinate.start / relay / connection / req: 最大取得先、接続状態、期限と実REQ送信までの経過時間。
- coordinate.raw-event / event / validated: raw受信、rx-nostr検証経路の通過、座標・期限・署名等の追加検証結果。raw数と有効数を区別する。
- coordinate.eose / closed / error / deadline / selected / end: 終了理由、全EOSEか部分応答か、受信・有効候補・REQ送信リレー数。
- coordinate.cache / cache.register / network.reset: キャッシュの再利用・登録通知・世代変更。中断は同一requestIdのend(reason=aborted)で確認する。

秘密鍵、認証情報、イベント本文、タグ、公開鍵、イベントID、d識別子はログに出さない。取得先はURLのoriginだけを記録し、credentials/path/queryを含めない。診断のために別REQは発行しない。

### 検証と未確認事項

naddr-partial.test.tsでは、全EOSE、遅い版・同日時ID比較、無応答混在、期限を超えるハンドシェイク、CLOSED、候補なし、不正署名／座標違い／期限切れのみ、30078／30023、キャンセル・世代変更、部分キャッシュ再利用、固定ID、NIP-11購読枠待ちと終了後の解放、ログの原本非漏洩を確認した。NIP-11 max_subscriptions=1を別の有限管理対象で占有すると、座標REQが実送信されないまま期限となることも再現した。キュー解除後にキャンセル済みREQが遅れて送信されないことを確認した。

naddr-page.htmlは既存の模擬モードに加え、naddr-page-relay.tsが起動する2台のローカルWebSocket（片方がEOSEを返さない）に接続できる。`npx tsx tests/naddr-page-relay.ts`のrelay0/relay1を、`?width=320&relay=<URLエンコードしたrelay0>&silent=<同relay1>`で指定する（375/1280、kotatsu併用可）。テスト側だけ300msの短い期限で同じ分岐を確認し、本体の8秒は変更しない。ヒント先もローカルへ制限するテストBudgetを用い、外部リレーへは接続しない。実Appで直接アクセス相当、再読込、初期中断回復、手動成功後のプレビュー反映、SPA、ヒント有無、記事、固定ID、離脱時の購読解除を確認。320/375/1280×通常/こたつの6条件で成功した。

npm testは793件成功、npm run build成功、git diff --check成功。既存のZap dynamic import／大きいチャンク警告は残る。公開リレーへのテスト投稿・実署名要求は実施しない。

利用者の実リレーログは接続確立が8秒より遅い宛先が多いことを示すが、今回の座標REQがいつ送られ、期限時に何件有効候補を持っていたかは不明である。30秒後は接続・購読準備が進み成功しやすい説明と整合するが、13.6秒／15.4秒の集中をNIP-11や接続管理の特定原因と断定しない。実環境でのraw-event/validated/deadline/endを含むログとiPhone Safariでの最終確認は未実施。全取得先が未接続・購読待ちで有効候補がない場合は、変更後も失敗し得る。

## 起動時の認証・リレー確定との競合（2026-12-07）

### 添付実ログと確定できる範囲

利用者の診断ログを読み、19msのauth.start、34msのgeneration 1、35msのauth.relays.selected、481msのref4開始、514/516msのEVENT/validated/EOSE、812msのendとgeneration 2、約1061msのref6開始、9229msの期限という順序を確認した。オブジェクトが省略されているため、実ログのref4.validatedのvalid値、end.reason、候補数、ref6のリレー別subId・送信先は復元できない。原ログには開発サーバーの情報等もあるためリポジトリへ転載しない。

現行mainの呼び出し順では、認証先の公開鍵を確定してpubkeyをpublishするとwatchFollowTimeline→setTimelineのowner変更でRepository.clearが発生する（generation 1に対応する経路）。auth.relays.selectedはアプリ用候補を選んだ時点であり、await restoreTimelineとキャッシュ済みNIP-65ポリシー適用より前である。その後、実際に使うread集合をsetRelaysしたときの変更でresetCoordinatesが発生する（generation 2に対応する経路）。選択ログの後で再構成があること自体は不整合ではなく、前後の具体的なread集合・ポリシーは旧ログから断定しない。

設定が未確定でも親イベントを表示できる一方、従来のプレビューは同じタイミングでnaddrも取得していた。旧世代が有効候補を持っていても、設定変更時に中断された結果を採用しないのは正しい安全動作である。問題は、その取得を起動中に早く開始していたこと。新しい実App試験では、親の先行表示、保留した保存TL復元、NIP-65キャッシュ適用、TL/Reaction初期購読を組み合わせ、旧条件で「検証済み候補あり→世代変更のabort→候補破棄」を確認した。実環境のref4もこの中断経路と整合するが、添付だけで検証合格・終了理由を確定したとは扱わない。

### 再構成後の別条件と修正

9件のread集合から先頭8件を取る実装では、親イベントを返したリレーが9番目にあると座標REQの対象外になる。特に、そのリレーがEOSE後に休眠し、設定照会・TL等で再接続中になると、現在のconnected/dormant状態だけによる優先付けでも救済できないことを実Appと9台のローカルWebSocketで再現した。準備待ちだけの修正版も、この条件ではタイムアウトした。

eventLookupの既存クライアント寿命内に、有効応答を返した接続先を最大8件だけ保持する選択用メタデータを追加した。座標取得ではその応答元、接続済み、休眠中、その他の順でread集合を優先し、その後に従来の安全なヒント・最大8件の制約を適用する。応答元が再接続中でも対象から不用意に外さない。保持するのはURLだけで、イベント・公開鍵・アカウントデータや永続キャッシュは増設しない。現在のread集合外のリレーを勝手に追加せず、明示ヒントの優先と安全性検証は維持する。TLが利用するread設定・接続数も削減しない。

同じローカル再接続環境で、新REQのWebSocket送信、EVENT、検証、EOSEを確認した。旧CLOSEが新REQを消すなどのrx-nostrの不具合は再現しなかった。添付のref6は送信先・対象集合が省略されているため、「yabu.meが除外された」「送信が欠落した」と実環境の原因を断定しない。追加ログでselected/excludedと実送信を確認できるようにした。

### 準備状態と世代管理

bindCoordinateNetworkをmainの認証復元経路に置き、同じRepositoryに自動・手動双方の準備状態を渡す。初期restoreが完了し、ログイン中ならread設定が確定してから座標取得を開始する。NIP-65の有効キャッシュがない場合は既存の初回設定照会の終了を待つ。有効キャッシュがある場合はバックグラウンド更新全体を待たない。未ログイン確定・認証失敗はゲストとして確定する。

既存認証APIの15秒上限、TL永続復元の1秒上限、既存設定照会の有限終了・失敗通知を利用する。独自の固定待機・リトライ用タイマーは追加しない。全WebSocket接続、TL履歴、Reaction履歴、プロフィール、全EOSEは開始条件にしない。親ページ・note/nevent固定ID取得も待たせない。

previewは既存の32待機枠の中で座標だけを保留し、実行可能な固定IDのjobは先行できる。foregroundはAbortSignal付きの有界な準備待ちを使う。準備待ち中の設定適用は未実行要求を維持し、通信が始まった旧世代の要求は従来どおり中断する。ページ離脱、モーダル終了、アカウント切替では利用者と待機リスナーを解除する。BFCacheでネットワークを作り直した場合も現在の準備状態を再適用する。

read/write設定の比較をURL正規形＋フラグ＋順序非依存で行い、同じ内容の並べ替え／末尾スラッシュ差だけではrx-nostrの設定を再適用しない。writeだけの変更で座標世代を変更しない。実際のread変更、アカウント変更、ログアウトの必要な世代更新とキャンセルは維持する。

### 診断・結果・制約

既存の開発ビルド＋diagnostics=1の出力を1行JSON文字列に変更した。auth.relays.selectedとauth.relays.applied、coordinate.startup/readiness/wait、network.resetのreason、relays.applyのbefore/after、planのselected/excluded、要求ごとのgeneration、req/closeのtransport=websocket-send、採用・discard理由を記録する。queue/executeはアプリ側の登録／実行、reqはrx-nostrがsocket.send直前に出す通知であり、リレー受理の保証ではない。成功したEVENT/EOSEと併せて判断する。relay欄は共通診断側でもoriginに制限し、credentials/path/queryを記録しない。秘密鍵・認証情報・イベント本文・タグ・公開鍵・イベントIDは追加ログに含めない。通常時はログを出さず、既存500件上限も維持する。

CoordinateReadiness、PreviewQueue、Repository、mainの復元バインド、clientの正規化比較・lookupの取得先選択、診断出力を変更。8秒期限（準備完了後のtransport開始から）、8リレー、limit、NIP-11、候補件数/容量、部分応答成功、最新版比較、LRU/座標TTL、署名・座標検証、更新前の厳密確認、ミュート/CWは変更しない。余分な起動中REQと破棄を減らし、候補メタデータは8URLに限定する。

`naddr-startup.html`は実App・AccountController.restore・watchFollowTimeline・ルーティング・PostCardを使用する。`npx tsx tests/naddr-startup-relay.ts`で得る9URL配列をpeersパラメーターへURLエンコードして渡す。mode=login（既定）/guest/failure/modal/cancel/leave/logout/switch、width=320/375/1280、traceを指定できる。署名済み親・30078・kind:3/10002、親応答元の休眠と再接続、遅いEOSE、TL/Reactionの開始、初期ポリシー適用を模擬する。legacyは準備待ちを外す比較用であり、最終コードの応答元選択修正は有効である。変更前の選択実装を使った対照では、検証済み候補破棄→応答元が上限外→タイムアウトを確認した。

修正後は自動・早期Referenceモーダル・ゲスト・認証失敗・準備中の終了で成功し、初期座標取得1回／起動中に開始した通信の破棄0回を確認。準備中のページ離脱では遅れて座標REQを開始しない。単体/通信テストでは固定ID先行、有界待機、NIP-65未キャッシュ、フォロー履歴非待機、キャンセル、同等設定の再適用、実read/owner世代変更、再接続中の応答元を8件内に保持、REQ/CLOSE・ログURL秘匿を確認した。実リレーへの投稿や実Signerは使用しない。

添付ログの省略フィールドは復元できず、ref4の実際のvalid値・ref6の無受信理由の最終確定、iPhone Safariと実公開リレーでの修正後確認は残る。実環境確認が済むまで診断を維持する。どの許可リレーからも有効候補が届かない場合は従来どおり失敗する。

最終検証（2026-12-07）: `npm test` 800/800成功、`npm run build`成功、`git diff --check`成功。実ブラウザーの実App経路でlogin/guest/failure/modal/cancel/leave/logout/switchを確認し、320/375/1280pxと直接リロードでも自動取得成功を確認した。これらは署名済みローカルfixtureと模擬リレーによる結果であり、公開リレー・iPhone実機での確認とは区別する。

## naddrページとの共有（2026-12-07）

本文と単独ページはdecodeAddressReference/DisplayReference・同一座標キー・Repository・eventLookupを共有する。getPageの入口で有効座標を許可し、ID未設定を理由に拒否しない。新しい検証/取得経路は増設しない。認証復元待ち・直近応答元選択・世代管理・部分応答・TTLと通信予算を維持する。固定IDのnevent/noteは座標へ変換しない。naddr単独ページは取得後もアドレスURLを保持し、カード操作には実イベント原本を渡す。[単独ページ記録](event-pages.md)参照。

## 埋め込みカードの配置

前後の本文と埋め込みカードを原文順に配置し、全体で省略を判定する。親の省略境界にかかるカードはブロックごと省略し、取得後の高さ変化も反映する。カード内の長文は独立して展開できる。高さ計測と回帰テストは[本文の中間省略](body-fold-and-modal.md)を参照。

本文中の note／nevent と参照一覧では [kind:8 の授与](badges.md) を共通カードで表示し、内側のヘッダーだけに授与の宛先を適用する。

[記事](articles.md) の埋め込みはプレーン表示で、本文内フッターは追加しない。参照一覧・詳細からの操作は参照元の版指定を維持する。
