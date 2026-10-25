# WebページURLの外部リンク（2026-10-25）

## 変更内容

- `src/post/body.ts`：既存のHTTP/HTTPS検証、拡張子分類、元URL・短縮表示を維持し、URLトークンへ `category: web | image | video` を渡す。表示文字列からURLを再構築したり、リンク分類を重複して実装したりしない。
- `src/components/PostBody.tsx`：webだけを `a.post-url` で描画。hrefは検証済み元URL、`target="_blank"`、`rel="noopener noreferrer"`。ブラウザー標準の動作を利用し、window.openや追加クリックハンドラー、HTML解釈は使わない。画像・動画はspan、プロフィール参照は従来の表示を維持する。
- `src/styles/post-body.css`：既存inline-block／nowrap／max-width／ellipsisを共用し、絵文字とURLが分離しないようにする。本文色を継承し、控えめな下線とホバー・フォーカス表示のみ追加する。
- Quote／Repostの内側、通常・外側投稿・詳細は既存PostBodyを共用するため同じ仕様になる。カードにクリック処理は追加しない。長文の高さ測定・トークン境界での中間省略・全文展開は変更しない。

## 安全性と通信

HTTP/HTTPS以外、不正URL、認証情報付きURL等は既存どおり通常テキスト。Reactによる文字列／属性のエスケープを利用する。URL先のHEAD／fetch、タイトル・サムネイル取得、Nostr REQ・署名・送信は追加しない。リンク化で新しいライブラリは導入しない。計測用本文は従来どおりvisibility:hidden・pointer-events:noneであり、省略後の中間URLはDOMから除外される。

## テスト

- `tests/body.test.ts`：Webだけa要素、完全な元URL（クエリ・フラグメント含む）と短縮表示の分離、target／rel、画像・動画・プロフィール・不正スキームの非リンク、イベント不変を追加。
- `tests/fold.test.ts`：URL分類を持つ原子的トークンの切り出しを検証。
- `tests/bodies.tsx`：通常本文、Quote／Repost内側、詳細のリンク・安全属性と元URL、リンク操作で詳細モーダルが開かないことを検証。自動検証のクリックはテスト側でpreventDefaultし、外部ページへのアクセスを避ける。
- `tests/layout.tsx`：中間省略中のURLがDOMに存在せず、展開後にリンクになり、追加のNostr取得がないことを検証。既存の固定領域・高さ・内側プレビュー・横はみ出し・戻る・位置復元も再確認する。

旧版・Wayne's Noteは変更しない。commit・pushは行わない。

## 最終確認

- `npm test`：113件成功、失敗・スキップなし（既存単体・ローカルWebSocket統合を含む）。
- `npm run build`：TypeScript／Vite本番ビルド成功。`git diff --check`：成功。
- Safari：PC幅と320×500でbodies／layout UI自動検証成功。通常・内側・詳細のWebリンク、安全属性、画像・動画のspan維持、内側カードの非操作、長文省略／展開、追加Nostr取得なし、固定領域とスクロール復元、絵文字とURLの一体化・横幅上限を確認。
- 実際のリンククリックでもExample Domainが新しいタブで完全なURLへ開き、元の検証ページが残ることを確認。プレビュー取得や事前アクセスは実装していない。
- iOS実機のSafariは未確認。新しいタブ／ウィンドウの選択はブラウザー設定に従う。既存の128トークン上限を超える残りの本文は従来どおり通常テキストとして残すため、その部分のURLはリンク化されない。

後続変更：画像・動画URLの共通メディアモーダルは [media-modal.md](media-modal.md) を参照。WebページURLの外部リンク仕様は維持する。
