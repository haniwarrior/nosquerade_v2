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
