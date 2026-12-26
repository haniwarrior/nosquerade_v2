# Quote互換判定・引用元本文の表示修正

2026-10-24。既存Quote実装への限定的な修正。通信・購読・キャッシュ・詳細履歴・CSSは変更していない。

## 調査と変更ファイル

- `src/post/quote.ts`：従来はqタグだけから引用先を決定し、単一引用先と一致するURIだけを除去していた。参照照合、単一表示対象の決定、本文整形を分離した。
- `src/components/QuotePreview.tsx`：以前は取得した本文を直接表示していた。共通の`quoteDisplayContent`で整形する。内側では追加取得・再帰描画を行わない。
- `src/components/PostCard.tsx`：既存の`quotePresentation`利用を維持。バッジ・プレビューのクリックは同じtargetを既存詳細コントローラーへ渡す。
- `src/post/reply.ts`、`src/components/PostDetailModal.tsx`、`src/detail/controller.ts`：調査のみ。NIP-10、独立したReply操作、単一モーダル、戻るとスクロール復元を維持。
- `tests/quote.test.ts`：互換判定、競合、本文整形の回帰テスト追加。
- `tests/quotes.tsx`：通信しないUI検証画面に互換形式を追加。多段引用元の本文にも照合対象リンクを保持。
- READMEと`docs/quote-and-relay-ui.md`：現在の仕様と本記録への参照を追加。

## 判定ルール

1. qタグが存在すれば従来形式を優先。無効なqしかない場合もeタグへ推測でフォールバックしない。
2. qタグがない場合に限り、有効な`nostr:note` / `nostr:nevent`を復号し、同じIDを持つ`e`タグの`mention`マーカーと照合。pタグは不要。
3. 一意なイベントIDのときだけ埋め込み先を決定。自己参照、複数の異なる引用先、アドレス引用との混在は対象を推測しない。
4. root・reply・マーカーなしeタグ、リンクのないmention、異なるIDのリンクは互換引用にしない。
5. 既存のbech32チェックサム、32バイトID、nevent TLV、kind、公開鍵検証を維持。安全なタグヒントを優先し、対応するneventの検証済みヒントで補完する。

## 本文整形

表示用文字列だけを生成し、イベントのcontent/tagsは変更しない。投稿自身の有効なq、または上記互換参照に対応づけられるURIだけを取り除く。異なるID・不正なリンク・プロフィールリンクなどは残す。複数の引用がある内側本文も、対応づけできるリンクだけ除去できるが、表示対象を勝手に一つ選ばない。

削除によって空白だけになった行を取り除き、最後のリンク専用行を削除した場合は直前の改行も整理する。それ以外の本文・空行・行内空白・CRLFは維持する。行内リンクを除去した跡の通常の空白は詰めない。

外側は既存どおり対象カードを表示できる場合に整形本文を使用する。複数引用などで単一カードを生成できない外側投稿は原文を維持。内側は本文整形のみ行い、引用先の引用先を取得しない。

## 検証結果

- `npm test`：全56テスト成功（既存53＋追加3）。提示されたPrimal iOS実例のneventが指定IDへ復号され、pなしでもQuoteになることを確認。
- q優先・無効q・複数候補・root/reply・本文とID不一致・壊れたbech32/タグ・安全なヒント補完・本文保持・CRLF/空行・Reactエスケープを確認。
- 既存ローカルWebSocket統合テストも成功。共有取得、同IDキャッシュ、キャンセル、CLOSE、ヒント制限とタイムラインを維持。
- `npm run build`：成功。
- Safariの模擬データ画面で、互換Quoteの赤いバッジ・自動プレビュー・本文リンクの除去、バッジ→引用元→Reply→戻るを確認。
- 多段引用の内側に本文だけが残り、リンク文字列や追加の入れ子カードが表示されないことを画面で確認。CSS変更なし。

## 対応範囲と未検証事項

任意の本文リンクだけの引用、qなし・mentionなしのe参照、naddr、kind:6/16、複数引用先のカード表示は対象外。判別できないものは原文を残す。実Primalアプリとの往復操作、公開リレー上の提示イベント取得、スマートフォン実機での再検証は未実施。提示イベントの内容を使った自動テストとSafariの模擬表示で確認した。

旧nosquerade・Wayne's Noteの変更、commit・pushは行っていない。既存の未コミット変更は維持した。

## 仕様との整合

- [NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)：qタグの標準引用を維持。e-mention照合は今回の互換規則であり、標準q形式とは区別する。
- [NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md)：noteのイベントID、neventのTLVと任意ヒントを復号。未対応TLVは従来どおり無視。
- [NIP-21](https://github.com/nostr-protocol/nips/blob/master/21.md)：nostr: URIのNIP-19識別子を扱う。
- [NIP-27](https://github.com/nostr-protocol/nips/blob/master/27.md)：本文参照はQuoteに限られないため、URI単独ではQuoteと判定せずタグ照合する。

## 引用元カード下部余白の調整

同日追記。`.quote-card`の`min-height: 144px`が短い本文でも空白を確保していたため削除。既存の12px paddingと内容による高さを使用する。本文の`white-space: pre-wrap`は維持。

引用元専用の`quoteDisplayContent`では、末尾の対応する引用リンクを除去した場合だけ残る末尾空行を整理する。通常カード用`quotePresentation`の整形結果、通常の本文の末尾空行、本文途中の改行、元イベントは維持。LF/CRLF・短文・長文・内部空行の回帰テストを追加。全57テスト、本番ビルド成功。SafariのPC表示と320×740で短い引用元の自然な高さを確認。通信・判定・モーダルは変更していない。

Quote の対応対象には [kind:8 の授与](badges.md) も含む。引用元と授与の宛先は独立して判定する。
