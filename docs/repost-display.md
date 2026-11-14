# Repost表示とQuote操作の統一

現在はRepostフッターからのkind:6送信と、公開鍵別の任意ブロードキャスト設定に対応しています。以下は導入当時の記録です。現行仕様は[Repost送信](repost-publishing.md)を参照してください。

2026-10-24。既存のReact + TypeScript + Vite + rx-nostr（3.7.8）構成へ追加。旧版は`src/style.css`の`.badge--repost`（#7c3aed / #f5f3ff）、`src/ui/components/cardTop.js`の「⇄ Repost」表記を参照した。旧版・Wayne's Noteは変更していない。

## 取得・保持・判定

`src/nostr/timelineSubscription.ts`の既存forward REQを`kinds:[1,6]`に変更。著者集合の確認も両kindへ適用。`timelinePlan.ts`のバイト計算を同じフィルターへ更新した。接続数、分割上限32、リレーのNIP-11制約、分割合計履歴100件を維持。Repost専用の常時購読は作らない。

`src/timeline/store.ts`はkind:1/6を同じ配列・保留・件数/バイト上限・重複排除で扱う。RepostのID・created_atで時系列へ配置。元投稿はフォロー対象外の著者でも参照として閲覧可能だが、通常のタイムラインへ挿入しない。

`src/post/repost.ts`はkind:6のeタグを確認し、一意な64桁hex IDを返す。自己参照、壊れたタグ、異なる複数IDは推測で選ばない。同じIDの重複タグは許容。ヒントは既存safeRelayHintで検証し、安全なものだけ使用。pタグは必須にしない。参照が有効でcontentがあれば、未検証文字列として参照取得へ渡す。JSONをそのまま描画しない。

## 埋め込みJSONの検証

`src/nostr/validation.ts`に受信時と共用する検証関数を置いた。イベント形式、ID/公開鍵/署名のhex形式、整数のkind、文字列タグ・本文、非負整数の日時、現在から10分以内、イベントサイズを確認。`getEventHash`とidの一致、および`@rx-nostr/crypto`の署名検証を要求する。同ライブラリのverifier単体はハッシュに対する署名確認なので、idフィールドとの一致を明示した。

埋め込みはJSON文字列自体も64KiB以内、kind:1、要求した参照IDと同一、rx-nostrの`isExpired`によるNIP-40期限検証を追加。外側のkind:6も独立して通常受信検証を通る。transportのkind:3のみ512KiB、それ以外64KiBの上限は維持。

`src/nostr/repository.ts`の既存取得操作内で埋め込みを検証し、成功すれば共有キャッシュへ格納、ネットワーク照会なしで返す。失敗・空の場合は既存lookupへ進む。検証済みの保持中kind:1やキャッシュが既にあれば、同じIDの検証済みデータを再利用する。保持中kind:6そのものを元投稿として採用しない。

検証の前後とキャッシュ格納前にAbortSignalを確認する。アカウント切替・logout・破棄時のclearで古い応答を拒否し、キャッシュを消す。取得の同ID共有・50件/2MiB LRU、プレビュー同時1件＋待機32ID、手動詳細1件、8秒タイムアウト、ヒント起動中最大8件は既存実装を使用。

## 表示・操作

`PostCard.tsx`はkind:6の場合に外側日時・紫色バッジ・内側プレビューを表示する。外側にはcontent・作者情報を表示しない。バッジは元投稿IDをApp→既存DetailControllerへ渡す。詳細の参照種類にrepostを追加し、タイトルとエラー文言を区別。単一モーダル、Replyをたどる・戻る・循環/32段上限・スクロール復元を維持。

`QuotePreview.tsx`をQuote/Repost共通の表示専用divへ変更。onOpen、button、type、操作用aria-labelを除去。ホバーやpointerカーソル、tabindex、button roleは設けない。不要になったボタン向け継承指定もCSSから除去した。通常のテキスト選択が可能。

内側は日時と`quoteDisplayContent`で整形した本文のみ。QuoteのNIP-18/Primal互換判定と本文加工は変更していない。引用の引用を取得・再帰描画しない。短文の自然な高さ、12px padding、本文途中の改行・末尾空行対策を維持。取得失敗は「元投稿を取得できませんでした。」などを表示し、外側カードとバッジを残す。参照自体が無効ならバッジをdisabledにする。

## 変更ファイル

- 新規：`src/post/repost.ts`、`src/nostr/validation.ts`
- 取得：`src/nostr/{client,repository,timelinePlan,timelineSubscription}.ts`、`src/timeline/store.ts`、`src/post/reply.ts`（参照型に未検証embeddedEventを追加）
- UI：`src/components/{PostCard,QuotePreview,PostDetailModal}.tsx`、`src/App.tsx`、`src/detail/controller.ts`、`src/styles/post-card.css`
- テスト：`tests/repost.test.ts`、`tests/repost-network.test.ts`、`tests/reposts.{html,tsx}`、既存`tests/{client,follow-timeline,store}.test.ts`のkind期待値を更新
- README、本記録

## 検証

- `npm test`：全63テスト成功（既存57＋追加6）。NIP-18参照の一意性、悪いID/JSON/kind/署名/ハッシュ/日時/サイズ/期限、キャッシュ共有、中止、時系列・重複・保留、非ボタン描画を確認。
- ローカルHTTP/WebSocket＋実rx-nostr＋署名イベントで、REQ `[1,6]`/authors/limit100、接続1本、埋め込み時追加REQなし、署名不正埋め込みのID検索へのフォールバック、同ID共有、CLOSE後にタイムライン1購読だけ残ることを確認。非フォローRepostと不正外側イベントは除外。リアルタイムRepostの保留とlogout解放も確認。
- 既存の多人数分割、リレー制約・切替、キャッシュ上限・ヒント・バックグラウンド取得制限、Quote/Primal/Reply、アカウント状態、スクロール保留のテストを維持。
- SafariのPCと320×740で`/tests/reposts.html`のUI自動検証成功。Repost/Quoteの内側クリックで開かない、本文選択、バッジから元投稿、Reply→戻る、Quote本文整形・1段表示、短文高さ、失敗表示、長文、スクロール復元を検証した。
- `npm run build`、`git diff --check`：成功。

## 制約・未確認

kind:16、リポスト送信・取消、プロフィール、多段埋め込み、著者ごとのリレー探索は対象外。IntersectionObserver非対応環境は既存どおりバッジで詳細を取得する。外側64KiB制限があるため、それを超える埋め込みJSONを含むRepost全体は受信しない。参照先が不明・署名不正・取得不可の投稿は本文を補えない。

公開リレーや実NIP-07アカウントでの通し検証、スマートフォン実機、OSクリップボードへのコピー操作は未実施。UIテストはブラウザーの文字選択を確認し、クリップボードを変更していない。リレー通信はローカル統合テスト、UIは署名付き模擬データで確認。

commit・pushは行っていない。

仕様：[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)。rx-nostrのNIP-40判定とcrypto検証はインストール済みパッケージの現行ソースを確認した。

初回履歴は現在、kind1/6/7を合算して最新100件。フォロー分割合計の候補予算100件と表示上限を分離する。詳細は [focus-history-video.md](focus-history-video.md)。

## Generic Repost追加（2026-11-14）

kind:6の既存動作を維持し、対応済み1111を対象とするkind:16を追加。対象の検証完了後だけ通常カードへ採用する。UIと詳細履歴は共通で、外側・ソートはリポスト日時、内側は元イベント日時。新しい対象条件・90＋10の初回予算・永続化・検証記録は [generic-reposts.md](generic-reposts.md) を参照。

## kind:30023記事の追加対応

kind16の記事も対象。a座標の最新版参照とe＋完全JSONの固定版参照を分離し、再リポスト・詳細フッターでも方式を保持する。記事プレビューはplain、詳細は遅延Markdown。NIP70では固定版送信を停止し、元記事broadcastも禁止する。[仕様・検証・制約](articles.md)を参照。
