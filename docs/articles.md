# kind:30023の記事をGeneric Repostで扱う

2026-11-14。作業開始時はmain（f07259c）、作業ツリーはclean。前回中断の未コミット変更は残っていなかった。現在のブランチを維持し、commit/push/mergeは実施しない。

## 採用条件と版指定

通常TLの直接購読・supportedPostの直接対象に30023は追加しない。kind:16の検証済み対象としてのみ採用する。kind:6→1、kind:16→対応済み1111、外部Commentの操作制限は維持。

- `a=30023:<pubkey>:<d>`がある場合は最新版参照。著者/kind/dを指定した有限REQで取得し、全候補リレーのEOSE後にcreated_at最大、同時刻ならID最小を選ぶ。ID・署名・著者・kind・d・未来日時・期限・サイズを既存検証に加えて確認。タイムアウト・CLOSED・部分完了では採用しない。旧e/埋め込みへフォールバックしない。
- aなしは固定版。e IDと完全な署名済み埋め込みJSONを必須とし、ID/著者/kind等を照合。欠落・不正埋め込みをネットワークで救済しない。更新版があっても変更しない。
- kは1件なら`30023`を許容。kなしでも有効なa、または完全検証した埋め込みから安全に判定する。kの重複・矛盾・不正形式は拒否。aは1件、dは一意・最大1024文字・制御文字なし。空dは許容する。
- aとpは著者一致、aと埋め込みは座標一致、eと埋め込みはID一致を要求する。aのeは過去の解決版を指し得るため、最新取得IDとの一致は要求しない。埋め込みがない場合、その過去eの所属までは新規取得して保証しないが、実際の表示対象はaの座標に厳密に限定する。

最新版解決REQ例：`{authors:[pubkey],kinds:[30023],"#d":[d],limit:3,until:now+600}`。取得した範囲内の最新版であり、全世界の最新版を保証しない。専用ポーリング・常時購読・kind総当たりはない。

## 表示

外側の日時・並び順はwrapperのcreated_at、内側は記事の日時。titleが一意かつ安全なら表示する。内側は共通QuotePreview/PostBodyで、Markdown ASTから作るプレーンテキストと既存中間省略・一度だけの全文展開を使う。画像はaltの文字だけにし、プレビューで画像要素・動画・再帰カード・内側フッターを生成しない。解析はイベントオブジェクト単位のWeakMapで再利用する。

詳細は既存の単一投稿モーダル内でArticleBodyを遅延ロードする。見出し・段落・強調・リスト・引用・コード・リンク・画像・表をReactの要素へ明示変換し、HTML生成APIやdangerouslySetInnerHTMLは使わない。HTMLトークンは破棄、コードは通常のテキストとしてエスケープする。リンクはHTTP(S)のみ、資格情報・制御文字等を拒否し、新規タブ＋noopener noreferrer。画像もHTTP(S)の公開ホストのみで、相対URL・IP/local等を拒否。詳細表示時だけlazy画像を生成し、幅/高さを制限する。画像失敗は非表示にする。長いコード・URL・表の横はみ出しを防ぐ。

Markdown解析には依存なしのmarked 18.2.0を1件追加。HTML生成機能は利用しない。react-markdown等の追加処理系一式ではなく、TLのプレーン化と詳細で同じASTを共有するためのlexerを選んだ。lexerはTLでも必要なので共通バンドル、React詳細レンダラーとCSSは遅延チャンク。今回のbuildではmain約730.55kB/gzip226.07kB（従来約675.27kB/gzip208.61kB）、詳細JS約1.97kB/gzip0.77kB。任意HTML、独自埋め込み、構文ハイライト、相対メディアURL等の完全なMarkdown拡張互換は対象外。

## 送信・操作

Repost用resolveRepostTargetだけで30023を許可する。通常の記事はlatest、固定版wrapperからの再リポストはfixedを保持。repostTarget→DetailController→PostCard→PostFooterに小さなarticleModeを渡し、詳細に解決済み原本だけを渡しても方式を失わない。

- latest：kind16、e（解決済みID＋安全なリレー）、a（30023座標＋リレー）、p（著者）、k=30023。contentは空。NIP-18のaddressable参照では埋め込みは必須ではなく、二重の長文容量と古い埋め込みを避ける。
- fixed：kind16、e/p/k、aなし、contentは署名済み記事の完全なJSON。原本は改変・再署名しない。
- NIP-70の厳密な`["-"]`がある記事はlatestの空contentだけ。fixedは埋め込み要件と両立しないため送信停止し、無断で方式を切り替えない。保護埋め込みの受信も拒否する。
- 共通Signer、本人再確認、writeリレーの肯定的OK、二重操作防止、署名済み再送を再利用。比較キーはkind/tags/contentを含む。同一失敗リトライはID・署名を維持する。
- broadcast設定ONならkind16成功後だけ検証済み元30023を送る。OFFと保護記事は送らない。補助失敗はRepost成功を取り消さない。
- 記事はRepostだけ有効。Reply/Quote/Reaction/Zapの未対応操作は有効にしない。🎭は外側wrapperではリポスト実行者、詳細では記事著者。

Safariテストで、埋め込みから詳細用に復元した原本にリレーヒントが残らず再リポストできない問題を検出。EventRepositoryで記事の検証成功後だけ、安全な参照ヒントを原本のWeakMapへ引き継ぐよう修正した。

## 通信・保持・復元

既存read接続・8秒取得・共有preview1件実行/待機32・GenericRepostResolver1worker/候補16/lookup20回毎分を維持。座標もIDと同様にin-flight共有、低優先順位。座標別の成功結果は60秒、最大50件のaliasだけ保持し、実記事は既存LRU50件/2MiBで管理。alias期限後は次の要求で有限再取得する。常時監視はしない。ログアウト・アカウント/リレー変更時の既存clear/disposeで破棄・中止する。

初回履歴90+16の10件、#kなし、NIP-11によるTL分割・購読上限を維持。記事の座標REQは共有の一時取得枠で最大8リレー・limit3。リレー独自制限で拒否されれば非表示で、上限回避の再試行はしない。64KiBイベント上限は拡大しない。固定版のエスケープ済みJSONを含むwrapperが大きすぎれば署名前に停止し、分割JSONやlatestへの変更はしない。

Storeの件数・4MiB予算、targetバイトの計上、ユーザーページの有限取得・30件追加・until境界は維持する。IndexedDB version1の既存repostTargetsを再検証し、固定版は原本を維持して復元。a参照は古い保存targetを最新版と偽らないため、オフライン復元時には採用せず、オンライン再取得時に座標を解決する。これは現構成の制約であり、オフラインでも全a記事を表示する機能はない。既存ページ内の検証済みsnapshotは従来の再訪問キャッシュ寿命中再利用し、常時更新しない。

## 検証

- articles.test：最新版/固定版、aのみ/kなし、矛盾・不正JSON/署名/ID/座標/d/期限/保護/64KiB前後、AST/plain、URL許可、原本不変、payload、キャッシュ分離、固定版復元、座標の非固定化、詳細ヒント継承。
- article-network.test：ローカルWSで同座標要求の共有、限定REQ、全EOSEまでの選択、同時刻ID最小、無効イベント拒否、CLOSE/中止、TL90+10/ユーザーページ/署名済み16のローカル公開。
- repost-publishing.test：模擬Signerでlatest/fixedタグ、同一署名再送、肯定的OK後broadcast、固定版wrapperの保持、NIP70、サイズ超過の署名前停止。公開リレーには投稿しない。
- Safari：tests/articles.html通常1025pxとarticles-mobile.htmlこたつ320pxでPASS。省略・展開、タイトル、HTML非実行、表/リンク/コード、本文だけのスクロールと固定ヘッダー/フッター、詳細からの固定版模擬送信、閉じた後の位置復元、横はみ出しなし。手操作でEscapeによる終了も確認。
- iPhone Safari実機/PWA、実NIP07/NossKey署名、実リレーの各種記事、外部画像の実ダウンロード結果は未確認。合成イベントやMac Safariを実機確認とは扱わない。

仕様参照：[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)、[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)、[NIP-23](https://github.com/nostr-protocol/nips/blob/master/23.md)、[NIP-40](https://github.com/nostr-protocol/nips/blob/master/40.md)、[NIP-70](https://github.com/nostr-protocol/nips/blob/master/70.md)。

## 最終結果と変更ファイル

npm test **558/558成功**。npm run build成功（既存の大きなチャンク/動的import警告は継続）。git diff --check成功。途中で既存Zap公開復元テストに待ち時間超過が1回発生したが、単独14件と全体再実行、最終の全558件は成功した。Zapの実装や待ち時間は変更していない。

- `README.md`
- `docs/articles.md`
- `docs/generic-reposts.md`
- `docs/repost-display.md`
- `docs/repost-publishing.md`
- `package-lock.json`
- `package.json`
- `src/article/ArticleBody.tsx`
- `src/article/data.ts`
- `src/article/markdown.ts`
- `src/clientInfo/data.ts`
- `src/components/PostCard.tsx`
- `src/components/PostDetailModal.tsx`
- `src/components/PostFooter.tsx`
- `src/components/QuotePreview.tsx`
- `src/compose/controller.ts`
- `src/compose/repost.ts`
- `src/compose/resolve.ts`
- `src/detail/controller.ts`
- `src/nostr/genericReposts.ts`
- `src/nostr/lookup.ts`
- `src/nostr/publish.ts`
- `src/nostr/repository.ts`
- `src/nostr/validation.ts`
- `src/persistence/data.ts`
- `src/post/comment.ts`
- `src/post/reply.ts`
- `src/post/repost.ts`
- `src/styles/article.css`
- `src/styles/post-card.css`
- `tests/article-network.test.ts`
- `tests/articles-mobile.html`
- `tests/articles-ui.tsx`
- `tests/articles.html`
- `tests/articles.test.ts`
- `tests/repost-publishing.test.ts`

## Markdown本文のReference／Mention（2026-11-14追加修正）

開始時はmainで、前段の記事対応の未コミット変更が残っていた。既存変更を維持して追加修正し、ブランチ変更・commit/push/mergeは行っていない。

### 原因

ArticleBodyはmarkedのASTをReactへ変換していたが、末端textをそのまま描画していた。通常PostBodyが使うbodyTokens、ReferenceContext／QuotePreview、ProfileMentionを通らないため、nevent等が生文字列になっていた。MarkdownリンクもHTTP(S)以外を描画しないだけだった。

### 修正と共通化

- `article/references.ts`でASTの通常text/escape葉、またはNostr参照そのものをhrefとするMarkdownリンクだけを走査。bodyTokensのNIP-19デコーダーを再利用する。Markdownをplain化してから詳細を再解析する処理は行わない。AST／計画はイベント単位WeakMapで保持。
- 見出し・段落・強調・リスト・引用・表内のイベント参照は既存QuotePreviewのcompact表示（日時＋先頭1行）を使う。元の位置・順序を保ち、重複出現も同じ位置に表示する。同じIDの参照情報を統合し、著者/kindが矛盾する場合はすべて原文へ戻す。
- 記事全体でイベント参照IDは既存MAX_REFERENCES=32、ユーザー参照はMAX_BODY_PROFILES=16、Nostr変換トークン数はMAX_BODY_TOKENS=128に制限する。上限を超える識別子は変換・取得しない（ユーザー参照は短縮fallback）。自己参照も取得しない。
- ProfileMentionと名前取得の既存ライフサイクルをPostBodyからexportして共有。display_name→displayName→name→usernameの名前ルール、共有キャッシュ、同時取得制限、visible時取得、失敗fallback、カスタム絵文字、ユーザー情報モーダルを維持。同じ公開鍵は記事内でpending要求を共有する。
- QuotePreview／PostBodyには明示的なinlineオプションだけ追加し、段落・見出しの中へdivを入れない。通常kind1/1111は既存のDOM・描画・省略を維持する。
- 参照先を開く操作は記事カードのヘッダーに1つだけあるReferenceバッジへ集約する（後述の操作統一で本文の個別ボタン/クリック処理を撤去）。既存ReferenceContext.openと単一モーダルの一覧・履歴・戻るを使う。本文プレビュー内のMention/Webリンクは通常Referenceと同様に独立して操作できる。
- code/codespan/raw HTML/画像URLは参照変換対象外。遅延ロード中/レンダラー失敗時の代替表示も、取得や変換を行わないエスケープ済みplainテキストに揃えた。通常のMarkdown Webリンクはhref・ラベルを保持し、内部にMentionボタンや別リンクを作らない。Nostr hrefのリンクは参照UIに置換して二重リンクを避ける。任意HTMLは引き続き破棄する。content/tagsは不変。

### TL・通信

TLのkind30023プレーンプレビューでは、PostBodyの既存解析で有効なnote/neventだけを`📎 ID先頭8文字…末尾6文字`へ短縮する。Referenceカード・イベントREQは追加しない。ユーザー参照の表示名は既存のkind0取得・共有キャッシュを使う。記事詳細では見えているReferenceだけ既存IntersectionObserver→referenceLookup→共有EventRepository/preview queueへ進む。1/1111の有限フォールバック、安全なヒント、署名・スコープ検証、同時数・キュー上限は変更しない。非表示・離脱時は既存の中止処理を使う。UserInfo/Media等が前面にある間もPostCardの既存enabledを記事へ伝達し、背後の参照・プロフィール取得を停止する。新たな接続・常時購読・ポーリングはない。

### 今回の変更ファイル

- `src/article/ArticleBody.tsx`
- `src/article/references.ts`（新規）
- `src/components/PostCard.tsx`（既存prefetchEnabledを記事にも伝達）
- `src/components/PostBody.tsx`
- `src/components/QuotePreview.tsx`
- `src/post/reference.ts`
- `src/styles/article.css`
- `tests/article-references.test.ts`（新規）
- `tests/article-nostr-ui.tsx`、`tests/article-nostr.html`、`tests/article-nostr-mobile.html`（新規）
- `README.md`、`docs/articles.md`

### 検証

npm test **563/563成功**、npm run build成功（既存チャンク/動的import警告のみ）、git diff --check成功。今回5件の単体回帰テストを追加し、ASTの順序・重複・上限・矛盾・不正値・コード/URL除外・Mention優先順・inline DOM・イベント取得共有/失敗を検証した。

専用ブラウザーの通常1280px／こたつ320pxで、note/nevent、同一ID共有、1111外部Comment、npub/nprofile/裸npub、コード原文、Markdownリンク非改変、表、名前クリックのユーザーモーダル、Reference遷移・戻る・記事/タイムラインのスクロール復元、取得失敗、横はみ出しなしを確認。模擬取得のみで公開リレー投稿は行っていない。Mac Safariの実利用画面は操作と競合したため、今回の一連の自動UI確認は専用ブラウザーで実施。iPhone Safari/PWA実機は未確認。記事の最新版/固定版取得・リポスト送信には変更していない。


## 記事ヘッダーへのReference／Mention操作統一（2026-11-14）

### 原因と修正

前段ではArticleBodyが本文の各イベント参照にReferenceボタンとプレビュークリックを付けていた。一方、PostCardのReference／Mentionヘッダーはkind1/1111だけを対象としていたため、通常投稿と異なる操作になっていた。CSSによる位置変更ではなく、この描画責務を修正した。

- PostCardでkind30023の`articleReferences(note)`を利用し、既存`.post-top > .post-badges`内の同じReference／Mentionボタンへ渡す。日時は左、バッジは右。どちらも対象が1件以上なら1個だけ表示する。kind16外側カードへは渡さない。
- 記事のAST解析結果に`mentions`を追加し、本文に採用したユーザー参照を出現順に共有する。pubkey重複排除・ヒントの補完は既存mentionReferencesの処理を`uniqueMentionReferences`へ抽出して共用。通常kind1/1111の判定条件・一覧順序は変更しない。
- ヘッダーReferenceは既存ReferenceContext.openで一覧へ、Mentionは既存UserInfoContextで宛先一覧へ進む。Referenceの重複排除・最大32件・5件ずつの一覧取得、記事側の既存16ユーザー参照上限、既存プロフィールキュー・名前順序を維持する。バッジのための再解析・新規取得は追加しない。
- ArticleBodyの各Referenceは日時＋本文先頭1行のQuotePreviewのみ。個別バッジ、onClick、tabIndexを削除した。カードにbutton/role=buttonを付けず、選択を禁止するCSSやホバー操作表現も追加しない。プレビュー内の共通Webリンク／ユーザー名の独立操作は維持する。
- 本文内Mentionは従来のProfileMentionで、クリックした1人のユーザー情報を開く。ヘッダーMentionはAST由来の重複排除済み一覧を開く。コード／通常Markdownリンクの除外、参照位置・順序、HTML安全性、content/tags不変は維持。
- 記事の最新版/固定版解決、kind16送信、Repostバッジ、TLプレーン表示、通信上限、モーダル構造・テーマには変更しない。既存ヘッダーのflex-wrapを再利用するため、新しい位置調整CSSは不要。

### 今回の変更

`src/article/ArticleBody.tsx`、`src/article/references.ts`、`src/components/PostCard.tsx`、`src/post/mention.ts`、`tests/article-references.test.ts`、`tests/article-nostr-ui.tsx`、`README.md`、`docs/articles.md`。前段からの未コミット変更を維持し、mainのまま作業した。commit/push/mergeは行っていない。

### 検証結果

- npm test **565/565成功**（ヘッダー1個、外側kind16に非表示、コード除外、Mention順序/重複排除の回帰を追加）。
- npm run build成功。既存のチャンクサイズ・動的import警告のみ。
- git diff --check成功。
- 専用ブラウザー1280px通常／320pxこたつでPASS。記事ヘッダーに各1バッジ、本文・プレビュー内にバッジなし、previewクリックで遷移しない、ヘッダーバッジのReference一覧/順序/重複排除、Mention一覧、本文名クリック、Markdown/コード/リンク、既存キューでの取得共有・失敗、戻る・記事/タイムラインのスクロール復元を確認。user-selectを無効化していないことと、横はみ出し・日時とバッジの重なりがないことを確認した。
- 320pxでは日時とバッジが別行に自然に折り返され、両バッジは右寄せの同じ領域に収まる。プレビューは表示専用で、本文の並びも維持。
- iPhone Safari/PWA実機での検証は未実施。公開リレーへの投稿・送金は行っていない。


## 2026-11-29：ID指定Quote／Referenceからの表示

有効なnostr:note/neventが記事30023を指す場合も、kind制限で復号・取得を拒否しない。Quote/ReferenceのID汎用取得と共通の表示判定を利用し、一覧・詳細は既存PostCard/ArticleBody、本文プレビューは既存plain表示を使う。ID参照は固定版であり、記事のaタグによる最新版解決と区別する。naddrの認識・取得は今回追加しない。Markdown AST、安全なリンク、CW、記事Repost送信の仕様は変更しない。詳細は [references.md](references.md)。
