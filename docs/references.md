# ReferenceとMention（2026-11-13）

## 調査と再利用

本文はbodyTokens→PostBody、QuoteはquotePresentation→QuotePreview、投稿参照はEventRepositoryのforeground／preview取得に分かれていた。ProfileRepositoryとUserInfoContext、単一のDetailController／native dialog、PostCard／PostFooterの各操作Contextを再利用した。専用リレープールや常時購読、Zap送信処理は追加・変更していない。

## 分類・表示

- 有効なnpub／nprofileはMention。バッジは`@ Mention`、本文とaboutの名前は既存ユーザー情報モーダルを開くbutton。復号した公開鍵と検証済みヒントを渡す。
- 表示名の優先順位はdisplay_name→displayName→name→username。制御文字検査・128コードポイント上限・短縮npubフォールバックを維持。プロフィールの独立した@username行は従来の役割を維持する。
- note／neventはReference。既存のqタグおよびPrimal互換Quoteに対応するIDを先に除外する。Reply／Repost判定を変更しない。naddr、不正なURIは原文を保持する。
- 参照は登場順・ID重複排除。32件まで（既存本文の128トークン等の上限も適用）。上限を超える新しい参照は原文テキストとして残す。元イベントは変更しない。
- 本文の参照位置にQuotePreviewを再利用し、日時＋先頭1行を表示。CSSのnowrap／text-overflowで幅に応じて省略し、改行後にも文章がある場合は先頭行に…を加える。短文には付けない。内側では参照カードを再帰生成しない。
- aboutは同じ抽出・重複排除を使い、通常の埋め込みカードで本文を表示する。Referenceバッジは付けない。

## モーダルと取得

既存の単一投稿詳細モーダルにReference一覧ページを追加。タイトル・閉じる・戻るは固定、一覧だけスクロール。通常PostCardの全文・共通フッターを使用し、各操作はAppの既存Contextへ委譲する。Reply／Quoteからの詳細移動も同じ履歴を使う。

最初の5件だけを順次取得し、さらに読み込むごとに5件追加。未追加行の一括取得はしない。失敗は該当位置に残す。戻ると追加件数・取得済み行・一覧スクロール位置を復元する。履歴32ページ、非表示の一覧データを含め50イベント／2MiBを目安に古い非表示ページの本文を解放する（戻った際は必要なら再取得）。閉じる・アカウント切替・画面移動で中止する。

既存getQuoteのpreview待ち行列、共有LRU、重複要求共有、NIP-11・接続・タイムアウト・ヒント制限を利用。kindがない参照はkind:1、見つからなければkind:1111の有限2経路まで。明示kindはその制約を維持。内側プレビューはIntersectionObserverで画面内だけ取得し、画面外への移動で中止・ローカル表示データを解放する。本文高さの再計測では同一イベントを保持し、再マウントによる取得ループを防ぐ。長文計測は内側PostBodyのトークンを外側の添字として数えない。

## 検証

- 単体：分類、Quote除外、ヒント、重複、上限、表示名、about、5件追加、失敗位置、戻る、循環、キャンセル、kindフォールバック。
- ローカルWebSocket：実REQのids／kinds／limit、初回5件・追加5件、共有接続1本、有限同時購読、キャッシュ再利用、CLOSE、TL非挿入を検証。公開リレーへ投稿しない。
- Safari：tests/references.html（1025px）とtests/references-mobile.html（320px、こたつ配色）の両方でPASS。本文Mentionの復号先、1行表示、短文／改行後の省略、5→10→12件、共通フッター、全文、一覧スクロール、横はみ出しなし、終了後の位置復元を確認。
- iPhone実機・PWA、外部署名拡張を伴うReference内の全操作の実送信は未確認。UIページはモック取得／Contextであり、実サービス通信・支払いは行わない。既存送信系の模擬Signer／リレー回帰テストは全体テストで確認する。

最終確認：npm testは522/522成功、npm run build成功、git diff --check成功。並列実行時に既存のReplyResolver（20ms待機）と公開Zap（有限待機）のテストが各1回タイムアウト／待機不足となったが、最終の全体再実行は成功。対象の本体処理や待機値は変更していない。ビルドの既存チャンクサイズ・動的import警告は残る。

## 裸のnpub対応

nostr:なしの有効なnpubも共通プロフィールトークンへ変換する。本文・詳細・Reference一覧・aboutは同じデコーダー／表示・ユーザー情報モーダルを利用し、Mention判定も元本文の同じ走査結果を使用する。日本語・空白・改行・括弧・句読点の境界を認識する一方、ASCII単語、URLパス・クエリ・ホスト、メールアドレス等の一部は採用しない。完全な英数字候補を復号し、不正な末尾から有効部分だけを切り出さない。チェックサムと32バイト長の既存検査を維持する。裸のnote／nevent／nprofileは追加対象外。

イベント内のデコードキャッシュはnostr:の有無を正規化して共有し、既存ProfileRepositoryの公開鍵単位の要求共有・キャッシュを維持する。表示名・短縮npub・安全なモーダル操作・原文不変も従来どおり。tests/bare-npub.test.tsに境界、不正データ、混在時の重複排除、共通描画、取得共有の回帰テストを追加。

裸npub追加後の確認：npm test 527/527成功、npm run build成功（既存警告のみ）、git diff --check成功。今回の追加は解析・共通描画の自動テストで検証し、iPhone実機でのタップ操作は未確認。

## 外部スコープCommentの引用・参照（2026-11-14）

QuoteもReferenceと同じ有限取得ラッパーを使用する。明示kindは尊重し、未指定の場合だけkind:1→1111の最大2経路。通常QuoteプレビューとQuoteバッジの詳細取得に適用し、kind:6の元投稿取得やReplyの詳細取得には適用しない。共有preview待ち行列・LRU・8秒タイムアウト・ヒント予算を維持する。

Quoteのqタグの著者、同一IDのneventの著者・kindを統合して取得後に照合する。明示kind:1111も復号・本文除去に対応。著者・kindが矛盾するq/neventや非対応kindは採用せず、リンクを本文に残す。矛盾したq参照を新たなReferenceへ付け替えない。Referenceの重複リンクも著者・kindの矛盾を検出し、同一IDの後続リンクにある制約を落とさない。

`tests/fixtures/quote-external-comments.json`はyabu.meから読み取り専用で取得しID・署名を確認した公開イベント2件（引用19af323a…、引用元c0ca3275…）。引用元はK/k=`#`、I/i=`#ちょビットコイン`のハッシュタグCommentであり、URLはrタグにある。実イベントを変えずにQuote抽出・本文除去・検証・取得・描画テストに使用する。Reference表示UIでは外側のテスト投稿だけを複製し、対象イベントの署名データはそのまま利用する。

`external-comment.test.ts`でスコープ・不正データ・署名・ID・著者・kind・キャッシュ隔離・操作制限・既存返信範囲を検証。`external-comment-network.test.ts`はローカルWSで実際のREQ、未指定時の[1]→[1111]、署名不正の拒否、共有接続とLRU、CLOSEとキャンセル、TL非挿入を検証する。既存のReference追加5件／順序／失敗位置テストも実行する。

Safariの`tests/external-comments.html`（1025px）と`external-comments-mobile.html`（320px・こたつ配色）でPASS。実イベントのQuote埋め込み・詳細、nevent除去、Referenceの1行省略・全文一覧、Reply／Quoteの無効化、横はみ出しなしを確認。ブラウザーの取得は模擬Repositoryであり、公開リレーへの自動投稿・送金は行わない。iPhone実機・PWAは未確認。

同一IDへの未指定kind検索と明示1111検索が同時に走る場合、kind:1の未発見結果を1111の取得へ流用しないよう、共有中の要求キーをID＋要求kind（1111は表示／通常用途も区別）にした。同じkind・同じ用途は共有し、LRUは引き続きID共通。previewの1並列／待機32とforegroundの既存枠は維持する。この競合についても回帰テストを追加した。

最終確認（外部Comment対応）：npm test **536/536成功**、npm run build成功（既存のチャンクサイズ／動的import警告のみ）、git diff --check成功。現在のmainを維持し、commit・push・mergeは行っていない。

変更ファイル：
- 表示用スコープ検証・参照情報：src/post/commentDisplay.ts（新規）、comment.ts、reply.ts、quote.ts、reference.ts。
- 取得・共有・履歴：src/reference/lookup.ts、src/nostr/repository.ts、previewQueue.ts、src/detail/controller.ts。
- 共通UI：src/components/QuotePreview.tsx、PostCard.tsx、PostFooter.tsx。
- テスト：tests/quote.test.ts、external-comment.test.ts、external-comment-network.test.ts、external-comments.tsx、external-comments.html、external-comments-mobile.html、fixtures/quote-external-comments.json。
- ドキュメント：README.md、docs/nip22-replies.md、docs/references.md。
