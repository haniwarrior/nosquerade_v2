# 本文の表示変換：プロフィール・URL・カスタム絵文字

2026-10-24。React + TypeScript + Vite + rx-nostr 3.7.8、既存キャッシュ・参照取得・タイムラインを継続利用。依存追加なし。旧nosquerade・Wayne's Noteのファイル変更、commit・pushは行っていない。

## 調査と構成

従来の本文はPostCardで文字列を描画し、QuotePreviewでは`quoteDisplayContent`による引用URI除去だけを行っていた。PostDetailModalもPostCardを利用するため、共通のPostBodyへ置き換えることで通常投稿・Reply詳細・Quote/Repost内側を同じ経路へ揃えた。元イベントのcontent・tagsは変更しない。

既存のNIP-19復号は`src/post/quote.ts`のnote/nevent、`src/account/nip07.ts`のnpubエンコード。kind:0の取得処理はなかった。NIP-10、NIP-18/Primal判定・本文除去、詳細の履歴は変更しない。旧版の`src/ui/linkify.js`と`src/ui/components/cardMiddle.js`は調査のみ行い、HTML文字列によるリンク化・メディア操作は移植していない。

`src/post/body.ts`が解析、`src/components/PostBody.tsx`がReact描画を担当。最初に既存のQuote判定・除去を呼び、その表示本文をトークン化する。内側は今までどおりquoteDisplayContentを使い、追加の引用カードを描画しない。

トークンは次の情報を分離して持つ。

- text：原文
- profile：公開鍵・安全なヒント・短縮npub
- url：元URL・表示文字列
- emoji：ショートコード・検証済み画像URL

通常の空白・改行・文は保持する。Reactが文字列をエスケープし、dangerouslySetInnerHTML、HTML/Markdown解釈、本文内のa/button/onClickは使わない。同一イベントオブジェクト＋表示本文をWeakMapへ保持し、名前更新や再レンダリングで繰り返し解析しない。表示本文のバリエーションは1イベント最大3つ。

## nprofile/npubと名前

NIP-19に従ってbech32を復号。長さ5000文字以下、チェックサムを検証する。nprofileはTLV範囲とtype0が唯一かつ32バイトであること、npubは復号したデータが32バイトであることを確認する。npubはヒントなしの同じプロフィール参照へ変換し、現在のreadリレーを使用する。未対応TLVは無視し、安全でない/壊れた任意ヒントは使わない。TLV切断や公開鍵の欠落・重複は原文を残す。

名前は`username`→`name`→`displayName`→`display_name`。文字列以外・空白だけ・制御文字を含む候補を飛ばす。採用文字列をtrimし128 Unicodeコードポイント以内に制限して@を付ける。未取得・失敗・名前なしはnpub先頭13文字と末尾6文字を残して`@npub1xxxxxxxx…xxxxxx`と表示する。名前はテキストのみで、プロフィール画面やリンクはない。

## kind:0の取得と通信負荷

`src/profile/query.ts`は既存のrx-nostrプールに対し、現在のreadリレーと検証済みヒント最大1件へBackward REQを発行する。filterは`{authors:[pubkey],kinds:[0],limit:3,until:現在+600秒}`。全対象リレーの終了か8秒で解除。署名・IDハッシュ一致・著者・kind・日時・64KiB・NIP-40期限を既存受信経路で検証したイベントだけを受け、JSONオブジェクトの最新created_at、同時刻は小さいIDを選ぶ。プロフィールのフィールドを異なるイベントから合成しない。最新の有効イベントに名前がない場合は短縮npubとなる。

応答が遅いリレーがあっても有限時間で確定するため、取得できた範囲の最新版であり、世界中のリレーの絶対的な最新版は保証しない。不正JSONは採用しない。見つからない・通信失敗・タイムアウトでも本文を止めず短縮npubを残す。

`src/profile/repository.ts`は公開鍵別に同じ進行中要求を共有し、利用者ごとに中止を管理。最後の利用者が画面外になればtransportを中止する。成功・名前なし/失敗の結果を256件かつ128KiB以内のLRUに保持。名前あり5分、名前なし/失敗60秒。期限は次回の要求時に判定し、定期更新や失敗時の自動ループを行わない。表示済みの名前をタイマーで書き換えない。

プロフィールは同時1件＋待機32公開鍵。超過分は短縮npubを残す。`visibility.ts`の共有IntersectionObserverで参照span自体の表示範囲を判定し、長い本文の下にある未表示参照も一括取得しない。設定画面・モーダル背景では未完了の要求を中止する。画面へ戻って必要になればキャッシュや既存要求を利用する。名前の解決で通常タイムラインのREQは再構築しない。

`RelayHintBudget`を投稿参照とプロフィールで共有し、起動中最大8つの一時ヒント先を維持。WSS・公開DNS名・認証情報なしなど既存の安全性基準を使い、defaultRelaysへ恒久追加しない。ヒントの実際のDNS解決先までを保証する仕組みではない。

`client.ts`はlogout・アカウント変更時にプロフィールをclear、read先変更時にも未完了要求とキャッシュをclear、破棄時disposeする。既存の同時手動投稿参照1・自動投稿参照1にプロフィール1が加わるため、NIP-11のmax_subscriptionsから確保する参照枠を2から3へ変更。タイムライン上限32と分割合計履歴50は維持。小さい購読枠のリレーでは利用可能なタイムライン枠が1つ減ることがある。収まらない場合は従来の理由・影響人数の表示を使用する。

## URL分類と短縮

HTTP/HTTPSのURLのみを変換。元URLは別に保持し、UIはspanによる表示のみ。分類のためのfetch、HEAD、Content-Type確認は行わない。

pathname末尾の大文字小文字を無視して画像（jpg/jpeg/png/gif/webp/avif/bmp/svg）・動画（mp4/webm/mov/m4v/ogv）を判定し、それぞれ🖼️・🎥を付ける。その他は🔗。YouTubeのwatchなども🔗。

ドメインと非標準ポートを残す。メディアは`/...拡張子`、Webページは最後のパス要素を残し、24文字を超えるものを先頭16＋…＋末尾6文字へ短縮。クエリ・フラグメントは表示しない。ルートURLはドメインのみ。パス末尾の安全に復号できる文字は復号する。

句読点・対応する開き括弧のない閉じ括弧をURLから切り離して原文へ戻す。括弧が釣り合うパスは残す。日本語の句読点を境界とする。URL全体を先に認識し、内部のショートコードやNostr文字列へ二重変換しない。HTTP/HTTPS以外、不正URL、認証情報付きURL、8192文字超などは原文を残す。URL境界には曖昧さがあり、あらゆる自然文や特殊URLの完全な分離は保証しない。

## カスタム絵文字

投稿自身のemojiタグと`:shortcode:`を照合する。ASCII英数字・ハイフン・アンダースコア、最大100文字、大小文字を区別。対応のないコード、不正タグ・URLは原文のまま。同一コードに異なる有効URLが競合すれば選ばず原文を残す。同じURLの重複は同一として扱う。

HTTPSかつ公開DNS名だけを許可。javascript/data/HTTP、認証情報、IPリテラル・ローカル名前空間、フラグメントなどは拒否する。DOMへ渡す前に検証する。Quote/Repost内側では取得した元投稿自身のタグを使い、外側のemojiタグを使わない。

画面内へ入ってからimgへsrcを付け、loading=lazy、decoding=async、referrerPolicy=no-referrerを使用。表示済みのsrcは保持し、モーダル切替だけで不要な再取得を起こさない。高さ1.25em、幅auto、最大幅3em、object-fit=containで比率を守る。失敗したimgはショートコードに置き換える。GIF/WebPアニメーションは通常のimgに任せ、フレーム加工をしない。

1本文の生成トークン128、絵文字画像48、nprofile/npub合計16参照まで。超過分の文は削除せず原文として表示する。画面外の画像へ最初からsrcを与えず、共有Observerは最後の要素が解除された時点でdisconnectする。絵文字のNostr追加REQはない。

## 変更箇所

新規：`src/post/body.ts`、`src/components/{PostBody.tsx,visibility.ts}`、`src/styles/post-body.css`、`src/profile/{data,query,repository}.ts`。

既存：`PostCard.tsx`、`QuotePreview.tsx`、`App.tsx`、`main.tsx`、`src/nostr/{client,lookup,relayHint,timelinePlan}.ts`、`src/styles/post-card.css`。PostDetailModalは既存PostCard経由で共通描画されるため変更不要。

テスト：`tests/body.test.ts`、`tests/profile.test.ts`、`tests/profile-network.test.ts`、`tests/bodies.{html,tsx}`。READMEと本記録も更新。

## 検証結果

- `npm test`：全79件成功（既存63＋追加16）。NIP-19の正誤、名前別名と優先度、URL全分類と元URL/前後文、emojiのタグ照合・安全性・競合・上限、本文の混在・空白・改行、解析再利用、SSR時の通信なし/非リンク/エスケープを確認。多数の閉じ括弧を含むURLも一度の走査で整理し、元の句読点は保持する。
- プロフィールの同ID共有、同時1件、待機上限、件数/バイトLRU、名前なし/失敗キャッシュ、TTLの利用時更新、中止・clear後の遅い応答を検証。
- ローカルWebSocket＋実rx-nostr＋署名付きkind:0で、複数リレーの最新版選択、不正署名/ID/著者/JSONの除外、同じソケットの再利用、REQ重複排除、EOSE・タイムアウト・abortのCLOSE、read先変更とlogoutの解放を確認。WSSヒントをローカルへルーティングして個別取得し、defaultRelaysへ追加されないことも確認。
- SafariのPC表示と320×740で`/tests/bodies.html`の本文UI自動検証成功。取得中/失敗npub、名前への更新、HTML風名前、URL分類、長いドメインの横はみ出し防止、PNGインライン、画像error時の代替、元投稿のタグ、文字選択、Reply詳細、画面外抑制、スクロール保持を確認。
- 既存`/tests/reposts.html`のUI自動検証も320px幅で成功。Quote/Repostバッジ、非クリック内側、Reply/戻る、1段表示、短文余白、長文、スクロール復元を確認。
- `npm run build`、`git diff --check`：成功。

UIの名前取得は制御可能な模擬サービス、イベント参照は模擬データを利用した。絵文字PNGの実表示にはGitHubの公開faviconをテストタグに指定。実際のkind:0通信は上記ローカル統合テストで別途検証した。

## 未対応・未確認

note/neventなどプロフィール以外の本文識別子の名前置換、本文リンク操作、プロフィール画面、メディア自動埋込、HTML/Markdown、送信・絵文字ピッカーは対象外。未対応のURIは既存Quote除去の対象を除き原文を残す。

公開リレー＋実NIP-07アカウントでのプロフィール解決の通し操作、スマートフォン実機、GIF/WebPの実アニメーションの目視・全画像形式の実デコードは未確認。画像のリダイレクト先やDNS解決先、画像のデコード負荷はブラウザーの処理に依存する。画像取得できない場合はショートコードへ戻る。

## 参照した仕様

- [NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md)：nprofileの公開鍵・任意ヒントのTLV、bech32。
- [NIP-30](https://github.com/nostr-protocol/nips/blob/master/30.md)：emojiタグと大小文字を区別するショートコード。
- [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)：kind:0の置換可能イベントと最新イベントの選択。


## npub互換対応（2026-10-24追記）

`decodeProfile`でnpub prefixと32バイトの公開鍵を認識し、nprofileと同じprofileトークンを返すようにした。変更は本文復号のみで、PostBody・名前の優先順位・kind:0取得・公開鍵別LRU・同時取得上限・表示範囲判定は既存処理を共用する。通常投稿・詳細・Quote/Repost内側へ同じ経路で適用。リンクやクリック操作は追加しない。

指定された公開鍵3件をnpubへエンコードして照合する回帰テストを追加。復号結果・ヒントなし・短縮npub・前後の改行/空白・元イベント不変・非リンク表示を確認する。チェックサム不正、混在ケース、データ長31/33バイト、他prefixは原文を維持。nprofileとnpubが同じ公開鍵の場合、同時要求・キャッシュを共有して取得1回となることも検証。

実リレー上での指定3アカウントの表示名取得は未検証。通信処理は変更せず、既存のローカルWebSocket統合テストを含む全82テスト、`npm run build`、`git diff --check`が成功した。commit・pushは行っていない。


長文省略・詳細モーダル固定領域・URL改行・中立ボタン色の後続変更は [body-fold-and-modal.md](body-fold-and-modal.md) を参照。本文トークン解析とプロフィール取得仕様は維持している。

後続変更：WebページURLのみの外部リンク対応は [web-page-links.md](web-page-links.md) を参照。画像・動画・Nostrユーザー参照の表示専用仕様は維持する。

画像・動画URLのクリック表示は [media-modal.md](media-modal.md) を参照。プロフィール参照・カスタム絵文字・URL解析は維持する。

## Reference／Mention改良（2026-11-13）

現在の名前優先順位はdisplay_name→displayName→name→username。本文のnpub／nprofileは既存ユーザー情報モーダルを開く。note／neventのReference表示とabout対応、取得上限・検証記録は [references.md](references.md) を参照。過去の表示専用・名前優先順位の記録はこの変更で更新された。

## ハッシュタグリンク

[ハッシュタグ](hashtags.md)は既存トークンのうち本文テキストを分割して表示する。tタグの有無を表示条件にしない。記事のコードや既存リンクはプレビューを含めて除外する。
