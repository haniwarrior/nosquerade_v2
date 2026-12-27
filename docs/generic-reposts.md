# NIP-18 Generic Repost（kind:16）

## 絵文字セット（kind:30030）

署名済みの固定版はe/p/kと埋め込み原本、最新版はe/p/kにaを加えて空contentとする。座標付きの受信は既存の有限取得で最新版を検証する。操作は元セットが対象。保護された原本の埋め込み・再送は行わない。以下の過去の対象一覧には[絵文字セット](custom-emoji.md)も加わる。

2026-11-14実装。kind:6のkind:1対象・日時・並び順・既存の不正埋め込み時フォールバックは維持する。

## 対応範囲と責務

`post/repost.ts`のrepostableKind／repostableTargetに通常の対象を明示する。kind:1はkind:6で扱い、kind:16の対象はsupportedCommentが認めるkind:1起点のkind:1111、検証済みkind:7、8、1068、30023、30030、30078（sfx-song）。受信表示では20、21、22も扱う。記事の追加仕様は[articles.md](articles.md)を参照。以下の1111向け規則は記事の専用座標処理と分離する。通常カードにはRepost wrapper（6/16）もあるが、これら自体を再帰的な元イベントにはしない。kind:7は自分宛通知用の専用表示であり、通常の投稿対象ではない。kind:0/3/10002/31990はプロフィール・設定・descriptorの専用情報。外部スコープCommentはQuote／Referenceでの参照表示だけなので16の対象外。その他の専用kindも今回追加しない。

3段階：parseGenericRepostが未検証のタグ宣言を抽出→resolveGenericRepostが元イベントを取得・検証→repostableTargetが通常表示条件を検査。supportedCommentやdisplayableCommentの条件は変更していない。

- kタグは0または1件。存在時は上記の対応kindの正規の十進表記を許容。重複・矛盾・非対応kind・不正なa座標指定は取得前に拒否。
- eタグは有効な非自己IDが一意。同じIDの複数eは許容し、安全なヒントを選ぶ。pは省略可能、存在時は1件の有効な著者を要求し実イベントと照合する。
- kなしは非空埋め込みが必須。JSONのkindだけで判定せず、イベント全体のID・ハッシュ・署名・著者・kind・created_at・期限・64KiB上限を検査。kありでも非空埋め込みが不正ならネットワークで救済しない。
- 空contentはkで対応kindが確定した場合だけ、保持中／LRUを優先してID指定・kで確定したkind・limit:1の既存取得へ進む。kind総当たりはしない。
- 保護元イベントを埋め込んだ16は採用しない。署名済みwrapper／targetのcontent・tagsは変更しない。

検証済みtargetは`post/repostEvidence.ts`のWeakMapでwrapperと対応付ける。未検証16はsupportedPost／Storeで拒否。解決後もtargetの期限と既知の親・起点との整合を確認する。target自体を独立したTL投稿として挿入しない。WeakMapだけで永続化の証明済みフラグを保存することはない。

## 有限取得と優先順位

GenericRepostResolverは1 worker／待機16候補／既知ID2000。埋め込みなしの新規lookup開始は最大20件/分（resolver世代内）。失敗・未対応IDをEOSEや再接続で毎回取り直さない。上限超過・失敗は非表示。再接続では同じresolverを使い、アカウント／リレー／follow変更による購読終了では中止・破棄する。

対象REQは既存EventRepository・共有LRU50件/2MiB・共有接続・安全なread先とヒント最大8先・8秒タイムアウトを使用。候補の取得はpreview待ち行列で低優先順位とし、通常Quote／Reference待ち要求を先に処理する。同じIDへの通常preview要求が合流した場合は優先順位を昇格。実行中の1件は最大タイムアウトまで共有する。新しい常時接続／常時購読は追加しない。

## TLの初回90＋10

同じREQ／同じsubscription IDで2フィルターを送る。

```json
[
  {"kinds":[1,6,1111],"authors":["…"],"limit":90},
  {"kinds":[16],"authors":["…"],"limit":10}
]
```

authors分割全体で各リレーの合計を90＋10に配分。NIP-11のmax_limitが小さい場合はさらに減らす。#kは付けずk欠落候補も受ける。limit:0の分割も新着は受信する。90:10は初回要求だけで、リアルタイム新着の表示比率制限や16の別保持枠は作らない。EOSE後も既存forward購読を維持。未対応16の不足分を履歴遡りで補充しない。

REQサイズ計算も同じ2フィルターを使い、authors重複分を含めて分割する。最大32購読・一時取得用3枠予約を維持する。このため従来より必要分割数は増える。例：5000人・16KiB上限は42分割が必要なので全体を安全に停止して制限を報告する。5000人・32KiBでは21分割で取得可能。固定のフォロー人数制限ではなく、リレーのサイズ／購読枠制約によるもの。

Storeは既存のリポスト日時順・ID重複排除、履歴100／表示200／保留200／各4MiBを維持。wrapper外に保持するtargetのバイトも計上する。

## UI・フッター

6/16は同じRepostバッジとQuotePreviewを再利用。外側日時・並び順はwrapper、内側日時はtarget。内側は日時＋本文のみ、再帰カードやフッターは作らない。16の検証済みtargetをそのままプレビューに渡す。バッジはexpectedKind／expectedAuthor／必要なら埋め込みを持つ参照で既存の単一詳細モーダルを開く。返信元たどり・戻る・スクロール復元は共通。

フッターのReplyは元1111への既存NIP-22返信、Repostは元1111への16送信。QuoteとReactionは元1111への既存制限で無効。Zapは元1111に対する既存条件をそのまま適用。🎭はwrapperのpubkey、つまりリポストしたユーザー。通常kind:1／kind:6の操作対象は維持する。resolveComposeTargetのComment許可を一律に変えず、Repost専用のresolveRepostTargetを追加した。

## 送信・保護・再送

共通repostPayloadでkind:1→6、対応1111→16。16はe（ID＋安全なヒント）、p（著者）、k（1111）を生成し、通常は署名済みtargetのJSONを埋める。NIP-70の厳密な`["-"]`がある場合は空contentにし、設定ONでも元イベントをbroadcastしない。

既存Signer／アカウント再確認／writeリレー／肯定的OKを再利用。再送比較にkindも含め、失敗後は同じ署名・IDを再使用する。成功後、broadcast設定ONかつ非保護の場合だけ、元イベントを改変・再署名せず送る。broadcast失敗は既存どおり補助結果として扱う。publish許可リストへ16を追加し、非空contentは送信時にも対象検証する。

## 永続化・ユーザーページ

IndexedDBスキーマversion:1を維持。アカウントキャッシュに任意のrepostTargets配列を追加（最大100件、全体4MiB以内でwrapperと合わせて選択）。空contentの16も対象を再検証して復元できる。復元時にwrapper・targetの署名等と同じadmissionを実行し、不正／不足は表示しない。旧キャッシュはそのまま利用でき、旧クライアントは16を除外できる。

UserPageQueryの投稿kindへ16を追加。同じ既存ページ用rx接続内にEventRepositoryを置き、同じResolverを使用する。候補の対象解決にもページ単位の有限時間（既定8秒）を設け、失敗対象は非表示。30件追加・until境界・ID重複排除・最大960件の重なり取得・既存リレー上限は維持。メモリキャッシュの4MiB計算にもtargetを含め、再訪問時は保持済み検証結果を再利用する。

## 検証と制約

ローカルWS・模擬Signerで受信・公開・kindフィルター・90＋10・EOSE後新着・不正署名拒否・CLOSE・ユーザーページ・保存復元を検証。単体でkあり/なし、不正タグ、外部Comment、期限、k/ID/著者矛盾、候補数／要求数上限、中止、保護投稿、同一署名再送とbroadcastを検証する。既存kind:6、Reply、Reaction、Zapの回帰テストも実行する。

Safariでtests/generic-reposts.html（1025px通常）とgeneric-reposts-mobile.html（320pxこたつ）の両方PASS：6/16併存、外側／内側日時、JSON非表示、詳細・返信元・戻る、スクロール復元、Reply対象、Quote／Reaction無効化、kind:16の模擬公開、横はみ出しなし。公開リレーへの自動投稿・送金は行わない。iPhone実機／PWAと実署名拡張の操作は未確認。

記事a座標解決は追加済み。外部Commentの通常Repost、その他kind、候補上限を超える完全取得、未取得の保護元投稿の表示は対象外。通信制限下では一部の有効16も非表示になり得る。

最終確認：npm test **547/547成功**、npm run build成功（既存のチャンクサイズ／動的import警告のみ）、git diff --check成功。

## 変更ファイル

- `README.md`
- `docs/generic-reposts.md`
- `docs/repost-display.md`
- `docs/repost-publishing.md`
- `src/clientInfo/data.ts`
- `src/components/PostCard.tsx`
- `src/components/PostFooter.tsx`
- `src/compose/controller.ts`
- `src/compose/repost.ts`
- `src/compose/resolve.ts`
- `src/nostr/client.ts`
- `src/nostr/genericReposts.ts`
- `src/nostr/previewQueue.ts`
- `src/nostr/publish.ts`
- `src/nostr/repository.ts`
- `src/nostr/timelinePlan.ts`
- `src/nostr/timelineSubscription.ts`
- `src/nostr/validation.ts`
- `src/persistence/data.ts`
- `src/post/comment.ts`
- `src/post/presentation.ts`
- `src/post/reply.ts`
- `src/post/repost.ts`
- `src/post/repostEvidence.ts`
- `src/timeline/store.ts`
- `src/user/pageCache.ts`
- `src/user/pageQuery.ts`
- `tests/client.test.ts`
- `tests/follow-timeline.test.ts`
- `tests/generic-repost-network.test.ts`
- `tests/generic-repost.test.ts`
- `tests/generic-reposts-mobile.html`
- `tests/generic-reposts.html`
- `tests/generic-reposts.tsx`
- `tests/large-follow.test.ts`
- `tests/nip22-network.test.ts`
- `tests/reaction-network.test.ts`
- `tests/repost-network.test.ts`
- `tests/repost-publishing.test.ts`
- `tests/timeline-persistence-network.test.ts`

## kind:30023追加

記事の受信・最新版/固定版解決・Markdown詳細・版指定を保持したkind16送信を追加した。既存の90+10と通信/容量上限は維持。固定版は完全な署名済み埋め込みが必須、最新版はa座標で有限取得する。詳細・検証・依存・永続化の制約は[articles.md](articles.md)。

## kind:7対象の追加（2026-11-15）

検証済みkind7をGeneric Repostの対象へ追加。e/p/k=7、署名済みJSON（保護指定時は非埋め込み）、既存broadcast設定に対応する。内側は日時＋共通ReactionBodyのみで、元投稿への置き換え・再帰展開・内側フッターはない。外側バッジからkind7自身を開く。保存復元・検証証拠の再検証も含む[仕様・テスト結果](reaction-event-actions.md)を参照。

## kind:1111自身への操作拡張（2026-11-15）

従来のroot1限定Repost資格を撤廃。`actionableComment`でNIP-22の起点/親宣言の構造・整合性を検査し、イベントID・署名・日時・期限・サイズを既存経路で検証する。起点イベント自体は取得しない。通常TLへCommentを直接採用する`supportedComment`や返信生成資格とは分離し、外部スコープの直接表示/返信は広げない。

kind:16のe/p/kはComment自身のID/著者/1111を使用し、通常は完全な署名済みJSONを埋め込む。NIP-70の埋め込み・補助ブロードキャスト禁止は維持。埋め込みなしの有限取得・Repostバッジ詳細はpurpose=displayで共有Repositoryへ渡す。内側は既存の非再帰・非操作プレビューを維持する。

IndexedDBのrepostTargetsも同じ操作用Comment検証を使用し、保護された外部Commentの非埋め込みRepostを復元可能。スキーマ・保存容量・90＋10予算・キュー・接続/取得上限は変更しない。

## Zap対象解決（2026-11-15）

kind:16のZapはrepostEvidenceで検証済みの元kind:7/1111/30023を対象とする。wrapperのID・kind・著者や、元Commentの起点/Reactionのp宛先を送金先へ使用しない。記事は固定版IDと既存の30023座標を9734/9735で照合する。元イベント未解決なら対象を推測しない。既存Repost送信・最新版/固定版解決は変更しない。

## sfx-song受信の追加（2026-12-12・第4段階）

既存の受信候補判定と送信可能判定を分離した。`genericRepostReceiveKind`は30078を取得候補として認めるが、採用には署名検証済み原本の最初のdタグが`sfx-song/`で始まり、接尾辞が空白のみでないことが必要。sfx-packや他の30078は採用しない。演奏データの取り下げ・不正JSON・未対応バージョンはイベントの有効性と分離し、既存の専用状態カードに渡す。

- `a`なし：完全な署名済み原本JSONと一意のeを要求し、固定IDを表示する。空contentは取得しない。NIP-18のアドレス指定可能イベントの固定版規則に合わせ、記事と同じ方針とした。
- `a`あり：30078のsfx-song座標を検証し、既存EventRepositoryの有限座標取得へ接続する。eは古い版でもよいが、既知の版は座標が一致する必要がある。埋め込み原本があればe・k・p・aとの整合性を検証する。不正な非空JSONを再取得で救済しない。
- kなしの完全埋め込み、および既存記事と同様のa指定を扱う。重複・矛盾したk/p/aや不正ID・署名・期限・保護原本は従来の検証を維持する。
- 最新版は取得可能な候補内での最新版であり、全リレーの最新版を保証しない。固定版を座標の新版に差し替えない。詳細表示は解決済みの実IDと検証済み原本を共有し、余分な取得を避ける。
- TLにはwrapperだけを入れる。履歴90+10、queue16・worker1・外部取得20開始/分、座標取得8秒・最大8リレー、共有LRU・NIP-11制約は変更しない。
- 永続化は既存repostTargetsの件数・全体容量内に保存し、復元時に再検証する。song座標wrapperは保存済み同座標証拠から選択し、証拠不足なら表示しない。復元時のネットワーク取得やスキーマ変更はない。
- 送信側は`parseGenericRepost(...,'publish')`と既存の送信ガードを維持し、30078のリポスト・返信・引用・Reaction・Zap送信を許可しない。

根拠：[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)。実装・試験・制約は[sfx-song.md](sfx-song.md)参照。

## sfx-song送信（第5段階）

受信候補と送信資格の分離を維持し、送信原本にsfx-songを限定追加。通常／naddrは最新版a参照、固定ID／固定版wrapperは原本JSON埋め込みを維持する。NIP-70固定版は拒否し、保護原本を埋め込み・ブロードキャストしない。肯定的OK・同一署名再送・既存設定は共通ComposerControllerを使用する。 詳細・検証・制約は[sfx-songの第5段階記録](sfx-song.md)を参照。

[記事](articles.md) の Reply・Quote・Reaction も検証済みの元記事を対象にする。記事用の a と固定版 JSON の区別を維持する。
