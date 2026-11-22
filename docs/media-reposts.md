# kind:16内の画像・動画投稿表示（2026-11-22）

## 調査・仕様

公式の [NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)、[NIP-68](https://github.com/nostr-protocol/nips/blob/master/68.md)、[NIP-71](https://github.com/nostr-protocol/nips/blob/master/71.md)、[NIP-92](https://github.com/nostr-protocol/nips/blob/master/92.md) を確認した。kind:20の各imetaは別画像、kind:21／22のimetaは同じ動画の画質・形式バリエーションや別音声トラックを表す。ファイル名で別作品と推測しない。addressable動画34235／34236は今回対象外。

既存GenericRepostResolver→resolveGenericRepost→repostEvidence→PostCard／QuotePreview→詳細の経路を拡張した。以前の受信対象は7／1111／30023で、元イベント取得・詳細・永続キャッシュにも明示的なkind制限があった。PostBodyにはURL短縮、imeta MIMEによる拡張子なしURL分類、メディアモーダル、行単位AA、折りたたみ、Reference表示があり、これらを再利用する。

## 表示・選択

`post/imeta.ts`は既存本文imeta解析を共通化したもの。文字列の`key value`形式を解析し、単一urlと別フィールドを必要とする。同一URLで競合するMIME、複数url／m、空m、不完全なタグは採用しない。fallback／image／altを独立したメディアURLへ展開しない。

`post/mediaPost.ts`は表示用文字列だけを作る。元contentとその改行を保持し、contentと後続項目が両方ある場合だけ空行を挟む。titleを1度、その下にURLを1行ずつ配置する。content内に同じURLがあれば追加しない。欠落項目は省略、複数titleは曖昧なので使用しない。NIP上titleは必要だが、受信表示では欠落しても既存本文等を安全に表示する（新規送信機能ではない）。imetaが使えなくてもcontentやtitleを表示でき、これはメディアの存在や再生成功を保証するものではない。

画像はNIP-68のAPNG／AVIF／GIF／JPEG／PNG／WebPを採用し、同じURLを除いて元順序を維持する。MIMEがなければ既知の画像拡張子を使用し、MIMEも既知拡張子もなければ追加しない。altは本文に追加しない。安全なhttp／httpsだけを既存shortenedUrlで確認し、認証情報・制御文字・実行可能スキームは採用しない。

動画は既存アップロード／モーダルで扱っているMP4／WebM／QuickTimeのコンテナを対象とする。mが未指定ならmp4／webm／mov拡張子を使う。明示された未対応MIMEは拡張子で上書きしない。HLS、音声トラック、未対応MIME、拡張子もMIMEも不明のURLは代表候補から除外する。正しいdim（1〜65535の幅x高さ）を持つ候補があれば、その中で短辺と720の差が最小のものを選び、同距離は元順序。縦型でも短辺を使う。dim不明・不正の候補からはサイズを推測しない。測定可能な候補が一つもなければ対応候補の元順序の先頭を使う。変換や速度測定・接続推測はしない。

コンテナを扱えることとコーデックを実際に再生できることは別。事前の動画ダウンロード／再生プローブは行わず、最終的なコーデック／配信対応は既存モーダルのブラウザー再生・エラー表示に委ねる。代表URLは1件だけ追加し、fallbackは追加しない。失敗時のfallback自動切替も既存モーダルへ追加しない。NIP-92のfallback推奨に対する完全な実装ではないが、仕様のMUSTとは矛盾しない。元contentに既に書かれたURLは消さない。

PostBodyへ同じnoteと表示用contentを渡し、既存の短縮URL・🖼️／🎥・クリック・折りたたみを使う。20／21／22では明示的MIMEがファイル名より優先、既存kind:1の優先規則は維持。詳細では本文内Referenceと既存Reference一覧・戻るを使える。内側プレビューの参照抑制は従来どおり。AAは既存行単位処理を20／21／22にも適用する。元のcontent／tags／ID／署名は変えない。320pxでAAと幅いっぱいのメディアリンクが連結して横にはみ出すケースをUIで再現したため、既存AA描画のURL直前にwbrを置いて改行可能にした。AAの文字列・選択・付加ルールやリンク幅・モーダルは変えない。

## 検証・安全性・予算

Generic Repostの受信対象だけを拡張し、送信側のrepostableTargetは従来のまま分離した。新kindのReply／Quote／Repost／Reaction／Zapを有効化しない。通常フォローTLで20〜22を直接購読しない。

EventReferenceの明示kindとpurpose:mediaを使い、既存ID限定limit:1取得、署名・ID・著者・kind・期限・サイズ検証、NIP-70、relay hint安全性、キャンセルを維持。埋め込みJSONと宣言の矛盾はネットワークで救済しない。detail／Referenceの従来対応範囲を無条件に広げず、メディア詳細はRepost起点に限る。

既存の1ワーカー／候補16／seen2000／非埋め込み取得20開始/分、共有EventRepositoryの50件／2MiB・重複取得共有、TL90＋10=100履歴予算を維持。永続キャッシュの既存repostTargetsにも検証済み元イベントを保存・再検証するが、schemaや件数／容量上限は増やさない。新たな購読・ポーリング・画像プリロードはない。

## ローカルテスト

- `tests/media-post.test.ts`：模擬Signerの署名済み20／21／22とkind16。埋め込み／ID取得、kなし、署名・ID・kind・著者矛盾、期限・保護投稿、キャッシュ再検証、元イベント不変。画像数・重複・title／content欠落・不正URL・imeta・fallback・MIME・縦横解像度・未知／不正dim・未対応形式を確認。
- `tests/media-post-network.test.ts`：ローカルWebSocketリレーで署名済み元イベントとwrapperを受信。各kindのID指定REQ1件、同じ対象のキャッシュ共有、署名不正の元イベント除外、wrapper矛盾拒否、既存購読kind不変、1接続、ライブ新着保留と反映を確認。
- `tests/media-posts-ui.tsx`：実App／PostCard／QuotePreview／EventRepositoryを使用。ローカルPNG・拡張子なしPNG・横／縦MP4、モーダルのsrc／メタデータ／controls、テスト操作によるミュート再生・シーク・停止、開く前のメディア取得ゼロ、複数画像の矩形による改行、title1回、長文省略・展開、詳細Reference／戻る、scrollYとカード座標の復元、横はみ出し、原本不変、公開送信ゼロを確認。

UI起動：`node tests/media-posts-server.mjs` → `http://127.0.0.1:5196/tests/media-posts.html`。こたつは`?kotatsu`。拡張子なしURLをViteがJSへ変換するため、テスト専用middlewareで同じPNGをimage/pngとして返す。本番Vite設定・本番モーダルは変更しない。既存CC0動画と今回生成したPNGだけを使い、外部画像・動画サーバーに依存しない。

これは模擬鍵・仕様ベースの署名済みイベント・ローカルリレーによる検証であり、公開リレーの実イベントによる相互運用確認ではない。公開リレーへの投稿、実アカウントへの署名要求、送金は行わない。iPhone Safari実機、各実サービスのコーデック／配信方式は未確認。

## 変更ファイル

- `README.md`
- `docs/media-reposts.md`
- `src/components/PostBody.tsx`
- `src/components/PostCard.tsx`
- `src/components/PostFooter.tsx`
- `src/components/QuotePreview.tsx`
- `src/detail/controller.ts`
- `src/nostr/genericReposts.ts`
- `src/nostr/repository.ts`
- `src/nostr/validation.ts`
- `src/persistence/data.ts`
- `src/post/body.ts`
- `src/post/comment.ts`
- `src/post/imeta.ts`
- `src/post/mediaPost.ts`
- `src/post/reply.ts`
- `src/post/repost.ts`
- `tests/assets/README.md`
- `tests/assets/media-post.png`
- `tests/media-post-network.test.ts`
- `tests/media-post.test.ts`
- `tests/media-posts-server.mjs`
- `tests/media-posts-ui.tsx`
- `tests/media-posts.html`

## 最終検証結果

- `npm test`：626件成功（既存619件＋追加7件）。既存1111／30023・送信・購読の回帰テストも成功。
- `npm run build`：成功。既存の大きいチャンクと静的／動的import併用の警告あり。
- `git diff --check`：成功。
- 実ブラウザーUI：1280px／320px×通常／こたつの4組合せでPASS。ローカル画像2件、拡張子なしMIME、横・縦動画の再生／シーク／停止、詳細Referenceと戻る、折りたたみ・展開、座標復元、事前取得なしを確認。
- 公開リレーの実イベント、実アカウントの署名、iPhone実機Safariでは未確認。commit／pushは未実施。
