# Quote／Reference・naddrの現状調査と実装案

調査日: 2026-11-29。対象: main / `84b1cab`。開始時の作業ツリーはクリーン。
今回は調査のみ。アプリ本体・既存テスト・設定・保存データを変更していない。署名済みfixtureは模擬鍵で作成し、一時スクリプトとローカルWebSocketリレーで読み取りを再現した。公開リレーへの投稿、実アカウント署名、commit/push/deployは行っていない。

## 1. 結論

確認済みの主因は、**識別子の認識と、そのkindを描画できるかの判定が結合していること**、および**取得・詳細表示にも用途別の異なるkind制限があること**。

1. `bodyTokens`はReference用にも`decodeQuoteLink(raw,true)`を呼ぶが、その第2引数は`_reference`として使われない。必ずQuote用kind制限 `[1,7,1068,1111]`が適用される。正しいkind:30023等のneventでもプレーンテキストへ戻る。
2. kind不明のnote/neventは認識されるが、Reference取得はkind:1→1111→7→1068の有限フォールバックだけ。参照先が記事や未対応kindでも、対象を検索しないため「未発見」となることがある。
3. naddrの本文デコードは未実装。ただしkind:16の記事Repost用に、kind:30023の座標取得・最新版選択・座標キャッシュは実装済み。
4. 仮に記事を取得しても、Reference一覧とReference詳細には別のkind制限があり、現在は記事を表示できない。
5. 共通の「未対応kindカード＋kindバッジ＋コピー」は存在しない。単独ページには未対応案内があるが、参照側へ共有されていない。

以下は構造上の原因を再現した結果であり、利用者が遭遇した特定投稿の原因まで特定したものではない。その特定には実際の本文・tagsまたはイベントID/neventが必要。

## 2. 現在の認識・分類・表示

### 識別子とタグ

|入力|現行の認識|取得・表示|
|---|---|---|
|`nostr:note1...`|チェックサム・32バイトIDが正常ならeventトークン|Quote一致を除くReference。kind不明として4種類を順に検索|
|`nostr:nevent1...`|ID/author/kindのTLVを復号。ただし本文ではkindヒントが1/7/1068/1111のみ|対応ヒントなら直接検索、ヒントなしなら上記4種類|
|裸のnote/nevent|`decodeEventLink`単体では復号可能だが本文走査対象ではない|本文では原文。`/note...`・`/nevent...`の単独ページURLは別途対応|
|`nostr:naddr1...`・裸naddr|本文のアドレスデコードなし|原文。単独ページルートにもnaddrはない|
|`q`のイベントID|kind:1の投稿で、著者・kind制約に矛盾がなければQuote候補|一意なIDのときだけQuoteバッジ＋プレビュー|
|`q`のイベント座標|Quoteの対象にならない|アドレス引用は未対応|
|`e`|返信用解析とは別に、qがない場合の`mention`付きe＋本文URI一致だけQuote互換判定|e単独を一般Referenceへ変換はしない|
|`a`|Quote/Reference解析対象ではない|kind:16の30023座標Repostには別経路で対応|

根拠: `src/post/eventLink.ts:6-12`、`body.ts:95-96,122-143`、`quote.ts:5-30,62-77`、`src/event/data.ts:3-7`、`post/repost.ts:27-35`。

`decodeEventLink`は5000文字以下、noteは32バイト、neventはtype0=IDが1個32バイト、type2=authorは任意1個32バイト、type3=kindは任意1個4バイトを要求する。kindはbig-endian uint32。未知TLVを無視し、安全なrelayのみ保持する。本文のQuote変換時にはrelayは最初の1つだけ渡す。単独ページは複数ヒントを利用する。kindヒントは署名済みイベントの事実ではない。

### 正確な対応kind（経路ごと）

|経路|現行の許可kind・条件|
|---|---|
|通常フォローTLの直接検索|1 / 6 / 1111 / 1068と、別枠16。受取Reactionは別取得で7|
|Quote／Referenceの本文認識・通常取得|1 / 7 / 1068 / 1111。1111は参照表示の外部スコープも含む既存検証範囲|
|Reference一覧|1 / 7 / 1068 / 1111のみ|
|詳細モーダル|1 / 7 / 1068 / 1111、および**Repostから開く場合だけ**20 / 21 / 22 / 30023|
|kind:6の内側|kind:1|
|kind:16の内側|7 / 20 / 21 / 22 / 1068 / 1111 / 30023。各構造検証・署名検証を満たす対象のみ|
|イベント単独ページ|1 / 6 / 7 / 16 / 20 / 21 / 22 / 1068 / 1111 / 30023。wrapper・poll・media・article・reaction・commentそれぞれの検証あり|

根拠: `src/nostr/timelinePlan.ts:10,24`、`src/reference/lookup.ts:3-6`、`src/detail/controller.ts:47,57`、`src/post/repost.ts:22-25`、`src/event/data.ts:3`、`src/nostr/repository.ts:49-80`。

「PostCardで描画可能」「Quoteとして取得可能」「通常TL対象」「操作可能」は同じ集合ではない。特に30023の記事Markdown描画があることは、記事Referenceが現在利用できることを意味しない。

### 処理経路と表示条件

通常本文: `bodyTokens` → `referencePresentation/referenceTokens` → `PostBody` → `QuotePreview` → `referenceLookup` → `EventRepository.getPreview` → `eventLookup`。
Quote: `quotePresentation` → 外側本文から一致URIを除去 → 引用元`QuotePreview`。Quoteバッジは既存DetailControllerを開く。
Referenceバッジ: `PostCard` → `ReferenceContext.open` → `DetailController.openReferences` → 5件ずつ一覧を取得 → `PostDetailModal`内のPostCard。

- PostCardのReferenceバッジは記事、kind1/1111、media20/21/22の元本文解析結果から作る（PostCard.tsx:39-40）。kind1068は本文の共通PostBodyが参照を解析しても、このバッジ対象条件には含まれない。kind7は専用ReactionBodyであり、任意本文を一般投稿と同じ扱いにしない。
- 通常Referenceは出現順・ID重複排除、上限32対象。自己参照・author/kind矛盾・Quote該当ID・上限超過はテキストへ戻す（`post/reference.ts:4,10-18`）。通常本文では同じIDの2回目以降のeventトークン自体を省く。記事では同じ参照の位置を残し、バッジ用対象を重複排除する（`article/references.ts:25-37`）。
- 本文トークンは最大128、名前表示16、絵文字画像48。トークン上限後は残り原文を保持（`body.ts:9,126-142`）。
- PostBodyにReferenceContextがない場合、kind30023以外のeventトークンはrawを表示する。埋め込みは再帰取得防止のため`references=false`で、この経路も意図的にrawへ戻る（`PostBody.tsx:51,55,85`、`QuotePreview.tsx:40`）。
- プレビューはIntersectionObserverで実際に見えたとき取得し、非表示・アンマウント時に中止。取得失敗理由は内部で区別できても、QuotePreviewのUIは全て単一のerror案内にまとめる（`QuotePreview.tsx:19-35,40`）。
- 記事はMarkdown ASTの見出し・段落・リスト・引用・表の葉を走査。コード・HTML・画像URLは除外し、通常WebリンクはURLを書き換えない。Nostrリンク先が認識できれば既存Referenceに置換する（`article/references.ts:9-36`、`ArticleBody.tsx:9-24`）。
- 記事のTL内プレビューはplain本文＋非取得の短いID表示。ただし認識されなかった30023ヒントやnaddrは長い文字列が残り得る（`article/markdown.ts:8-22`、`QuotePreview.tsx:40`、`PostBody.tsx:85`）。
- aboutも共通Reference解析＋QuotePreviewを使うため、認識・未対応の制限を共有する（`components/About.tsx:12-14`）。

## 3. 識別子が残る原因と再現

一時スクリプト `/tmp/reference-naddr-research.mts`で、模擬秘密鍵の署名済みfixtureと実際のEventRepository・rx-nostr・ローカルリレーを使用。公開リレーは使用していない。

|確認ケース|結果|分類|
|---|---|---|
|正しいneventでkindヒント1/7/1068/1111|Reference1件|認識できる|
|同じ方式で6/16/20/21/22/30023/42/30078|NIP-19単体復号は成功、本文Reference0件・raw保持|**kind制限による認識漏れ**|
|kind30023・kind42を指すkind不明参照|Referenceとして認識するが、実REQは`kinds:[1]→[1111]→[7]→[1068]`、結果not-found|**認識したが対象kindを検索しない**|
|kind30023を単独ページ取得|署名済み記事の固定ID版を取得成功|描画機能は存在|
|kind42をkind未指定の単独ページ取得|実取得・署名検証後unsupported|**取得したが未対応**をページ経路なら区別できる|
|記事をpurpose:articleで取得後、referenceとして詳細を開く|DetailControllerでerror|**取得後の詳細kind制限**|
|裸note、正しいnaddrの有無両形式|Reference0件|走査対象外／デコーダーなし|
|日本語隣接のnostr:note|Reference1件|日本語境界は対応|
|ASCII直結、URL内、チェックサムを壊す末尾追加|Reference0件|誤認識防止で原文保持|
|異なる33参照|32件採用、33件目はraw保持|件数上限|
|2個のqタグ＋対応URI2個|Quote対象なし、Reference0件、内側quoteDisplayContentは空文字|分類・除去の不整合|
|記事AST内の30023ヒント・naddr・コード内note|Reference0件|前2つは認識制限、コードは意図した除外|

kindヒントなしの取得失敗ケースで、参照先イベントは実際にローカルリレーに残っていた。したがって「データがない」と「そのkindを問い合わせていない」を混同できない。

### Quoteの除去との競合

`quoteReferences`はkind:1だけを分類し、有効・無効を問わずqタグの存在でPrimal互換eへのfallbackを抑止する。複数対象やアドレスqでは1つのQuoteを選ばない。一方で`quoteReferenceIds`は複数qや衝突qのIDもReferenceから除外する（`quote.ts:11-12,66,73-76`）。通常外側ではrawが残るが、共通プレビューは`quoteDisplayContent`が複数の一致リンクまで除去するため、参照のみの本文が空になるケースが再現した。除去後にアクセス導線があるかを解析結果として共有する必要がある。

単一の正常QuoteではURI除去後もQuoteバッジがあるので、長い識別子を再表示する必要はない。ただしPostCardでは`onQuote`があるときだけquote.contentを使う（`PostCard.tsx:52,55,63`）。表示コンテキスト欠如でrawが戻るケースと、取得失敗を区別する。

利用者の実投稿は未提示なので、今回のどの経路に該当するかは未確定。次の観測は「元の本文・tags」「decodeEventLinkの成功」「bodyTokensの型」「referencePresentationの対象・除外理由」「REQのkinds/ids」「Repositoryのエラーコード」を順に確認すればよい。本文を恒常的にログ収集する必要はない。

## 4. naddrの仕様と既存基盤

### 公式仕様とライブラリ

[NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md)でnaddrは座標参照。TLVのidentifier・author・kindと任意の複数relayを扱う。kindは4バイトbig-endian、未知TLVは無視、識別子全体は5000文字以下が推奨される。通常のreplaceable eventには空identifierを使うことも明記されている。[NIP-21](https://github.com/nostr-protocol/nips/blob/master/21.md)はnostr: URI、[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)はqにIDまたは座標を指定できることを定義する。

旧[NIP-33](https://github.com/nostr-protocol/nips/blob/master/33.md)の内容は現在[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)へ移っている。addressableは30000〜39999でkind/pubkey/d、通常replaceableは0・3・10000〜19999でkind/pubkeyが識別単位。REQと最新版選択もこの違いを扱う。同時刻は辞書順で小さいIDを選ぶ。[NIP-23](https://github.com/nostr-protocol/nips/blob/master/23.md)の記事30023はaddressableでMarkdown。

利用中は`@scure/base` 2.4.0、`rx-nostr` 3.7.8、`@rx-nostr/crypto` 3.1.6。NIP-19の意味解釈はアプリ独自で、@scure/baseはbech32/TLV用のバイト列を扱うために使われている。新しいNostrライブラリを入れなくてもnaddrの復号は拡張可能。rx-nostrは既存のauthors/kinds/tag filterと共有接続を再利用できる。

### 既存の記事座標取得

- `src/article/data.ts:3-16`: ArticleAddressはpubkey/identifierのみでkind30023固定。文字列座標は`30023:pubkey:d`、d最大1024文字・制御文字なし。空dは許可。記事自体は正確に1つのdタグを要求する。`latestArticle`はcreated_at最大、同時刻ならID最小。
- `src/nostr/lookup.ts:17-49`: アドレス時はreadリレー＋安全なヒントから最大8宛先、`{authors:[pubkey], kinds:[30023], '#d':[identifier], limit:3, until:now+600}`。共有の有限backward REQ。8秒で打切り、ID・署名・期限・座標を検証した結果を収集し、全取得先のEOSE後に最新を返す。1リレーでも未完了なら最新確定せずnetwork/timeout。ID参照は一致イベントを最初に受け取った時点で返すので異なる。
- `src/nostr/repository.ts:20,31,63-80`: 座標aliasは取得ID＋checkedAt、60秒有効、最大50座標。原本LRUは50件／2MiB。ID固定参照とアドレス参照のin-flightキーも区別する。ただしArticleAddressとpurpose:articleへの限定がある。
- `src/nostr/genericReposts.ts:11-19`: kind:16のaタグでは最新を座標から取得。e固定版とは別扱い。

ローカルリレーで3つの署名済み記事版を返し、上記REQ・新しいcreated_at・同時刻の小さいIDを選ぶことを確認した。naddr文字列を入力してここへ到達する経路はないので、「naddr対応済み」とはいえない。

削除要求kind:5の取得・tombstone照合はこの経路にはない。[NIP-09](https://github.com/nostr-protocol/nips/blob/master/09.md)の削除は著者確認とaの時刻範囲が必要。「未発見＝削除済み」とはできず、リレーが削除を反映していないイベントを現行処理が検出できるとは主張できない。

### 推奨するnaddr対応

1. ID参照と座標参照を判別できる共通型を設ける。座標はkind/pubkey/identifierを保持し、ID欄へ架空のhexや座標文字列を詰めない。`referenceKey`はIDまたはkind/pubkey/dで生成する。解決されたevent.idは別に保持する。
2. NIP-19復号をQuoteのkind制限から分離する。type0/2/3は各1個、author32バイト、kind4バイト、dは厳密UTF-8（空も許可）。不正長・重複必須TLV・混在case・チェックサム不正は除外。dをtrim/小文字化しない。ASCII kind表記のa/qは先頭2つのcolonで区切り、d内colonを壊さない。
3. kindのプロトコル範囲と座標を持てる範囲を検証する。NIP-19のuint32復号とNIP-01のkind範囲を混同しない。現行verifiedEventにはkind上限65535の明示検査はないので、汎用参照追加時の入力境界で確認が必要。これは今回変更していない。
4. addressableは`kinds/authors/#d`。通常replaceableは空dを要求し、`kinds/authors`で取得し、存在しないdタグをREQ条件にしない。最初に30023の描画を接続し、他の有効座標は取得・検証後に未対応表示へ回す案が安全。
5. 記事の既存latestArticle・有限取得・座標aliasを一般化する。kindを含むキャッシュキーにし、nevent/noteの固定ID版は最新版へ置換しない。取得先の有効候補を比較して選ぶ。NIP-11に応じてlimitを縮め、初期値は既存3候補/リレー・最大8リレー・8秒、追加で候補総byte上限を明示する案。無制限に古い版を探さない。
6. 最初は既存どおり全取得先EOSEで最新確定し、部分応答は不完全取得として扱う。正常な既存キャッシュは消さない。部分結果を「現在の最新版」と表示する方式は採用しない。将来部分結果を表示するなら「取得できた範囲」と明示する別仕様が必要。
7. 座標aliasの60秒TTLは再利用可能だが、readリレー変更時はaliasを失効させ、旧read向け処理を中断する。画面表示中に新しい版へ自動差替えせず、次の明示的な表示契機で有限確認する。履歴は参照座標とその時点の取得IDを両方持ち、戻る・スクロールを安定させる。
8. 削除は既知の検証済み削除証拠がある場合だけ明示する。全リレー削除を保証せず、必要なら対象に限定した有限kind:5照合を別途検討する。常時購読は不要。

裸naddrは現状未対応だが、本文の境界規則を設ければ対応可能。URL・ASCII単語の一部を切り出さず、日本語・改行・句読点の間の完全な候補のみ復号する。裸note/neventも同じ追加方針にするかは実装前に決める（現行は裸npubのみ）。

## 5. 未対応kindと識別子の共通表示案

### 取得と描画可否を分ける

推奨は「検証済みイベントの取得」と「表示対応kindの判定」を分離した、**参照表示専用の経路**。ID指定では既存単独ページのkind未指定REQを再利用すれば、4kindへの総当たりを1回のID検索へ置換できる。neventのkind/authorは取得後にも一致確認する。既知のkindであっても未署名ヒントだけを根拠に取得済みカードを作らない。

結果はsupported / unsupported（署名済み原本あり） / not-found / timeout / network・CLOSED / invalid / busyを区別する。取得不明なのにunsupportedを作らない。EventRepositoryのLRU・共有中処理は再利用し、汎用参照のキャッシュを厳密なReply親検証・Repost送信へ無条件に流用しない。用途ごとのadmissionを残す。

### 共通カード

現在、単独ページの未対応は`EventPage.tsx:12,20`の状態案内だけであり、コピー可能なkindバッジや未対応専用PostCardはない。kindヒントだけで取得前に案内する経路もあるため、これを検証済み未対応イベントと同一視しない。

提案:
- 実取得・検証済みの未対応イベント: 本文「未対応のイベントです」、日時、`kind:xxxx`バッジ、詳細では🎭のみ。contentを通常PostBodyで解釈しない。
- 通常の対応kind: 既存PostCard / PollCardBody / ArticleBody / メディア・Reaction表示を再利用する。
- 共通PostCardに表示能力による分岐とフッター制限を設け、プレビューにも同じ未対応本文・kindバッジを利用する。ただし現在の内側プレビューはフッターなしなので、そこへ新しい操作フッターは増設しない。
- `PostFooter.tsx:32-37`は未知kindを一律拒否する設計ではない。未対応原本をそのまま通常PostCardへ渡すだけでは不十分。操作能力を明示し、Reply/Repost/Quote/Reaction/Zapを無効化または非表示にする。送信側の許可kindは変更しない。
- コピーは**解決済みイベントの64桁hex ID**を推奨。「イベントIDをコピーしました」という通知と一致し、固定版を一意に示せる。現行にコピー形式の既定契約はない。noteはkind/author/hintを運べず、neventは共有には適するが「ID」と「参照」の区別が必要。将来共有機能ならneventを別操作として検討できる。既存`compose/target.ts:21`にもbech32エンコードはあるが、汎用コピーUIではない。
- naddrの元座標は別の参照先として保持する。kindバッジは今回取得した版のevent.idをコピーし、元のnaddrをコピーする操作を設ける場合は別ラベルにする。最新版参照を固定版IDとすり替えない。
- clipboard失敗時は成功通知を出さず、短いエラーと選択可能な識別子を提供する。フッターの著者は検証済みイベントのpubkeyのみ。

### 本文置換の比較と推奨

|方式|利点|問題・条件|
|---|---|---|
|参照文字列を除去してブロックカードへ|現在の通常Referenceに近い|文章途中の意味・重複箇所が失われる。必ず対応する導線を残す必要|
|短い本文参照へ置換|文章・複数出現位置・上限超過を保持できる|参照番号/短縮ラベルと既存一覧の対応付けが必要|
|失敗時もプレースホルダー|生識別子を戻さず、失敗箇所が分かる|未発見・未対応・通信失敗を区別し、再試行/コピー導線を保つ必要|

推奨は共通の参照トークンを使い、通常本文の単独参照は既存Referenceカード、文章途中・重複・再帰抑止された内側・自動カード上限超過は短い参照導線にする構成。取得失敗でもトークンをrawへ戻さず、状態に応じたplaceholderと既存詳細を開く短い導線を残す。短縮表示は取得前でも作れるため、追加REQを必要としない。

- 同じID/座標は取得・一覧で重複排除し、文章内の各位置には同じ短い参照番号などを残す。異なる参照は順序を維持する。
- 本文全体が参照ならカード/placeholder1つでよい。引用先の本文が空でも表示案内が残る。
- QuoteとReferenceの抽出結果に「除外理由」「表示/アクセス先」を持たせ、Quoteへ振り分けたものはQuoteバッジ、複数Quoteや内側の抑止分は既存Reference一覧へ渡せる短い導線を残す。矛盾したauthor/kindを捨てて弱い参照へ救済しない。
- 自動カード32件・一覧5件追加・履歴32階層は維持する。33件目以降は短い直接参照を置き、クリックした1件だけ既存詳細取得へ渡す案。自動取得を増やさずアクセスを残せる。構文走査も有界にし、解析しない残り本文は勝手に削除しない。長い識別子を隠す保証は安全に認識できたトークンに限定する。
- 入れ子プレビューは`references=false`による再帰取得防止を維持し、rawへの復帰だけ短い非自動取得の導線へ替える。無限の埋め込みカードは作らない。
- Markdownは既存AST解析結果を共有し、コード内は原文、通常リンク先を書換えず、Nostrリンクの二重リンクを作らない。記事のTL内は短い表示だけで追加取得しない。フォールバックのplain本文でも安全な参照表示を共通化する。
- 不正bech32・チェックサム・長さ・TLV・制約衝突、通常hex、URLの一部は原文を保持し、無条件削除しない。
- CWはPostCard/QuotePreviewのContentWarning配下に置いたまま。新しい参照や未知kind本文・メディアを解除前にマウントしない（`ContentWarning.tsx:5-11`、`PostCard.tsx:65`）。外側だけ解除した場合も内側CWは別インスタンスで保護する。

## 6. 性能・ライフサイクルと変更候補

既存予算: preview1並列/待機32、手動detailはそのキューを迂回し同IDを共有、原本LRU50件/2MiB、参照一覧最大32対象・5件ずつ、履歴32階層。IntersectionObserver非表示でキャンセル、最後の利用者が離れれば要求を中止する（`previewQueue.ts:9-31`、`repository.ts:83-104`、`detail/controller.ts:26-63`）。kind不明の4段fallbackはtimeoutやbusyでも次のkindへ進み、エラー理由が最後の試行で上書きされ得るため、単一のID汎用取得の方が状態も通信も整理しやすい。さらにAppのrefsLookupは既にreferenceLookupで包まれているが（App.tsx:135）、QuotePreviewでも再度包む（QuotePreview.tsx:17）。Reference本文プレビュー・記事・aboutのこの合成では、全て未発見の場合に `[1,1111,7,1068,1111,7,1068]` の7回になることをローカルREQで確認した。QuoteプレビューやReference一覧の単一ラッパーとは異なる。今回の4回の再現表は単一ラッパー単体の結果で、実UI全経路が4回という意味ではない。

ヒントは公開DNSのWSS、認証情報/IP/ローカル名前空間等を拒否、共有HintBudgetは新規宛先最大8（`relayHint.ts:2-25`）。現在のアドレス取得はdefaultを先にslice(0,8)するため、多数のreadリレーがあると後置されたヒントが候補外になり得る。単独ページ同様、限定した安全なヒントを優先する案を検討する。DNS名が安全形式であることと実際のDNS解決先が公開IPであることの保証は別。

NIP-11のmax_subscriptionsはrx-nostr 3.7.8の購読キューが参照する（インストール済み`dist/rx-nostr.js:3823-3835`）。一方`eventLookup`自体はmax_limit/max_message_length/max_subid_lengthの明示的事前チェックを持たない。通常TL等のplanTimelineにあるチェックを、参照取得まで存在すると誤認しない。naddrの可変長dと複数宛先について、[NIP-11](https://github.com/nostr-protocol/nips/blob/master/11.md)に従った送信前制限・返却候補/bytes制限の追加検討が必要。

共通受信はID/署名/型/時刻（未来600秒まで）/サイズ、経路でexpirationを検証。通常64KiB、kind3は512KiBという既存例外がある（`validation.ts:11-19`）。未対応イベントだからといって署名・著者・kind・座標検証を省かない。アドレスごとの比較に使う候補総bytesも明示的に制限する。

account変更ではrepository.clear、pagehideではdisposeする。read変更は他機能の中断を行うが、現在はrepository.clear/resetNetworkを呼んでいない（`client.ts:105-106,128-140`、`main.tsx:61-63`）。naddr追加時はこの差を明示的に扱う。単独詳細のアカウント変更・popstate・closeは既存DetailControllerの中止を再利用し、戻る・スクロールはreferenceKeyと解決版IDの双方で管理する。通常TL90＋10、自分宛て#p100、Reaction100、表示/保留への追加は不要。

|変更候補|責務・注意|
|---|---|
|`post/eventLink.ts`, `post/reply.ts`, `article/data.ts`|汎用ID/座標参照と復号。厳密Reply用型/条件を緩めない|
|`post/body.ts`, `post/quote.ts`, `post/reference.ts`|認識とkind能力の分離、分類と除去結果の共有、短い代替導線|
|`reference/lookup.ts`, `nostr/lookup.ts`, `repository.ts`, `post/comment.ts`|表示専用汎用取得、座標最新、結果分類、キャッシュ・用途境界|
|`components/PostCard.tsx`, `PostBody.tsx`, `QuotePreview.tsx`, `PostFooter.tsx`|未対応共通表示、コピー、表示能力、非再帰・CW保護|
|`article/references.ts`, `ArticleBody.tsx`, `markdown.ts`|AST結果とトークン共有、plain previewでの短縮|
|`detail/controller.ts`, `PostDetailModal.tsx`|address key、一覧/詳細のkind制限、履歴・状態メッセージ|
|`event/data.ts`, `EventPage.tsx`|未対応表示の共通化。naddr単独ページ対応自体は別の仕様判断|
|`nostr/client.ts`, `App.tsx`|read変更・account・pagehideの中断とcontext接続|

## 7. 推奨順序とテスト計画

1. **認識と描画可否を分離**。既存decodeEventLinkを共通化し、Quote制限をReferenceへ誤適用しない。kind不明IDは1回の有限取得、実イベント検証後のsupported/unsupported状態を用意する。既存の返信・送信許可集合は変更しない。
2. **未対応共通表示と短い本文導線**。まずnote/neventで、通常カード・埋め込み・一覧・詳細・単独ページを統一。Quote複数対象や除去時のアクセス消失を防ぎ、上限超過と再帰抑止でも原文を失わない。
3. **naddr・a/q座標を接続**。kind30023の既存座標取得から始め、generic coordinateを扱う型と最新比較へ拡張。normal replaceable対応範囲・裸形式・部分取得時の扱いを確定する。
4. **AST・性能・実ブラウザー回帰**。記事本文とplain previewを共通トークンへ接続し、CW・単一モーダル履歴・scroll/focus・狭幅を確認する。

次段階の恒久テスト:
- 正常/不正note・nevent・naddr、UTF-8 d、空d、colon入りd、重複/欠落TLV、複数relay、kind境界、自己参照、author/kind衝突、裸形式のURL/日本語境界。
- 署名済みの全対応kind、実取得した未対応kind、未発見、CLOSED、timeout、busy、署名/ID/期限/座標不正。認識したが未検索、取得後拒否を別々にassert。
- 2リレー以上の版差、同日時ID差、返信順序差、期限切れ最新、不正最新版、limit clamp、部分EOSE、TTL・read/account変更・中断、ID固定版と座標の同時取得。
- Quote/q/a/e優先、複数q、同一参照の複数出現、文章途中、本文全体が参照、33件以上、内側再帰抑止でもアクセスを残すこと。
- Markdown見出し/リスト/引用/表/リンク、コード原文維持、HTML不実行、記事preview追加REQなし。
- 未対応バッジcopyの成功/失敗、実IDとnaddrの区別、🎭著者、他操作無効。未検証ヒントを検証済みkindと偽装しない。
- CW解除前の子マウント/画像/参照REQなし、内側CW、戻る/scroll/focus、320pxとデスクトップ・両テーマ。TLと受信箱の取得予算不変。

今回の既存テストはreference、reference-network、quote、quote-network、articles、article-network、article-references、event-page、event-page-network、content-warningの10ファイル、**47件成功・失敗0**。一時スクリプトの独立した再現も成功。UI変更はなく、実ブラウザー/iPhone実機や公開イベントの実通信を今回新たには検証していない。アプリ無変更のため全テスト・ビルドは再実行していない。

実装前に決める最小事項: 裸note/nevent/naddrの対応範囲、normal replaceableの扱い、複数Quoteの導線、コピーをhex IDとするか参照形式とするか、部分取得/キャッシュ時の最新表示、削除照合の範囲。これ以外は既存の予算・状態・UIを再利用する方針が妥当。


2026-12-01追記：第1・第2段階とnaddr対応の第3段階を実装した。本文書は調査時点の記録として保持し、現在の型・通信予算・表示・試験結果は [references.md](references.md) の第3段階を参照する。
