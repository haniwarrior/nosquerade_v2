# 第2段階：リプライ表示機能

現在の初回履歴はkind1/6/7合算の最新100件です。以下の当時の件数記録とは区別し、取得予算・遅延・新着の現行仕様は [focus-history-video.md](focus-history-video.md) を参照してください。

実施日：2026-10-22（日本時間）。開発先 `/Users/haniwar/nosquerade_v2/`。

## 調査と実装方針

第1段階のTimelineStoreはイベント本体を表示200件・保留200件で保持し、最近2000IDと保持配列で重複を防いでいた。Reactの外でrx-nostrプールを1回生成し、Forward REQで初回50件と新着を扱う。CSSはtokens/base/layout/post-cardの分割構成。この構成を維持して拡張した。

旧版の参照元：

- `/Users/haniwar/nosquerade/src/style.css:58`：日時帯の背景#f8fafc、padding 4px 8px、角丸8px。将来の自分宛背景は同:66の#fff7ed。
- 同`:75`：丸いバッジ、右寄せ、12px文字、2px 8px余白、影。同`:91`のReply色は#2563eb/#eff6ff。
- 同`:357`：投稿詳細モーダル（最大680px、左右16px、最大92vh、白背景、角丸12px、半透明とぼかしの背景幕）。
- `/Users/haniwar/nosquerade/src/ui/components/cardTop.js`：日時と右側バッジ。
- `/Users/haniwar/nosquerade/src/ui/components/PostDetailModal.js`：単独カードの表示と閉じる操作。
- 添付の旧版画像：日時帯の右側にある青いReplyピルを基準にした。画像にあるリアクション等の下段UIは今回の範囲外。

旧版の通信・状態管理・DOMクローンは流用していない。

公式仕様：

- NIP-10 https://github.com/nostr-protocol/nips/blob/master/10.md （調査時のmaster）
- rx-nostr v3 Backward https://penpenpng.github.io/rx-nostr/ja/v3/subscribe-event.html
- インストール済みrx-nostr 3.7.8の`src/rx-nostr/interface.ts`、`rx-nostr.ts`、`config/config.ts`も確認した。バージョンや依存パッケージは変更していない。

## 追加機能

1. replyTarget共通関数でreplyマーカー→root→旧式最後のeタグを選択。kind:1限定、64桁小文字hexのIDを要求。壊れた明示返信先、複数の異なる返信先は推測で補完しない。mentionマーカー、qのみ、qと重なる旧式eタグ、本文の旧式#[index]参照は返信扱いにしない。
2. Replyバッジを日時右側に表示。投稿者情報は追加せず、本文はReactのテキストとして保持する。
3. 投稿表示状態を`post/presentation.ts`に分離。カードはdata-stateをCSSへ渡し、背景色の判定をReact内に書かない。現在は標準状態だけを実装。
4. native dialogを1つ使用。単独投稿を差替え、履歴はID/ヒントのみ最大32件保持。戻る、循環検出、閉じる、Escape、背景クリック、フォーカス復元を実装。
5. 取得中・失敗・未発見・タイムアウトを区別。対象変更・戻る・閉じるでAbortSignalと世代番号を更新し、遅れて返る結果を表示しない。
6. モーダル中は新着を保留し、body固定とスクロール復元で表示中のタイムラインを維持する。

## 取得と負荷上限

- まず表示中/保留中のイベント、その後LRUキャッシュ（50件/2MiB）を確認。
- 未取得なら既存rx-nostrプールでBackward REQを1回発行。`ids:[対象ID]`、`kinds:[1]`、`limit:1`、until付き。通常リレーと有効ヒント1件を並行検索。初回タイムラインのForward購読は維持。
- 同時取得は1件。同一IDは要求を共有し、別IDの要求で前の通信を中止。成功時、全候補のEOSE/CLOSED、8秒タイムアウト、中止時にunsubscribe。
- 署名・ID・有効期限・フィルター一致は既存rx-nostr/cryptoの検証を共有。アプリ側でも要求IDとkindを再確認。取得結果をタイムラインへ追加しない。
- ヒントはWSS・公開DNS形式のみ。IPリテラル、localhostや.local等、認証情報、fragment、不正形式を除外。URLを正規化して通常リレーとの重複を除く。通常リレーとヒントは同じプールを利用するため同一URLの接続は再利用される。
- ヒントをデフォルトへ追加しない。起動中の異なるヒントを最大8件に制限してプール内部の接続先管理も上限付きにする。不要な一時接続はdisconnectTimeout:0で解放。タイムライン用接続は継続中REQがあるため切断されない。
- timeline用と詳細用のCLOSEDを区別し、詳細取得の拒否がタイムラインの接続終了表示へ波及しないようにした。
- ポーリング、先読み、kind:0/10002取得、認証、独自再接続ループは追加していない。

## 変更ファイル

既存を変更：
- `src/App.tsx`：モーダルとの接続、Reply操作
- `src/components/PostCard.tsx`：Replyバッジ、表示状態
- `src/main.tsx`：現在の接続クライアントへの取得窓口
- `src/nostr/client.ts`：共有プールへのrepository接続、CLOSED分離、一時接続解放
- `src/timeline/store.ts`：保持イベント検索、モーダル中の保留
- `src/styles/post-card.css`：Replyバッジ、状態別背景の拡張点
- `tests/client.test.ts`：詳細取得拒否によるタイムラインへの影響確認
- `README.md`：使用方法、構成、制約

新規：
- `src/post/reply.ts`、`presentation.ts`
- `src/nostr/relayHint.ts`、`lookup.ts`、`repository.ts`
- `src/detail/controller.ts`
- `src/components/PostDetailModal.tsx`
- `src/styles/post-detail.css`
- `tests/reply.test.ts`、`repository.test.ts`、`detail.test.ts`、`lookup.test.ts`
- `tests/replies.html`、`replies.tsx`
- `docs/phase2.md`

## 検証結果

- `npm run build`：成功。
- `npm test`：18件成功（第1段階の試験を含む）。
- NIP-10新旧形式、root直接返信、reply優先、引用・言及・不正ID・矛盾タグを確認。
- 保持イベント優先、LRU件数/バイト上限、同一ID要求共有、利用者単位の中止、対象変更後の遅延応答、閉じた後の応答を確認。
- 署名付きイベントとローカルWebSocketで、本物のrx-nostrを通す統合試験を実施。検証済みヒント（接続先だけローカルへ写像）による取得、通常ソケット再利用、キャッシュで再取得なし、未発見、CLOSED、タイムアウト、中止時CLOSE、一時ソケット解放、デフォルトリレー不変、異なるヒントの9件目に接続しないことを確認。
- 第1段階のリアルタイム受信、再接続、重複排除、メモリ上限の試験も成功。詳細取得のCLOSED後もタイムラインを受信できることを確認。
- SafariでC→B→Aの単独表示、戻る操作、Escape/閉じるボタン、HTML文字列を本文として表示することを確認。
- PC幅・Safariレスポンシブモード320×740pxでバッジ・モーダルの外観を確認。
- 通信しない検証画面でモーダル中に新着を追加し、終了後scrollY 600→600、カード座標948→948、単一モーダルのままであることを確認。
- 通常画面で実リレー3/3接続と実投稿の表示、Reply操作で実際の返信先の日時・本文の単独表示を確認。

## 残る制約

- マーカーなしeタグの返信/単なる参照の区別はNIP-10自体に曖昧さがある。本文#[index]やq等の根拠がなければ位置規則に従う。
- ブラウザー単体ではDNS解決後のIPを事前検査できない。公開形式のドメインが私設IPへ解決されるケースを完全排除する保証はない。ヒントは補助候補であり、接続先から閲覧したIDが分かる。
- ヒントは起動中最大8種類。上限後の新しいヒントは使わず通常リレーだけで検索する。
- リレーに対象がない、閲覧制限がある、応答が間に合わない場合は取得できない。自動で無制限に再試行しない。
- 実機iPhone/Androidや全ブラウザーの網羅検証は未実施。モバイル幅はSafariレスポンシブモードで確認。
- ネイティブdialogを備えた現行ブラウザーを対象とする。
- commit・push・デプロイは行っていない。旧版のファイルは変更していない。
