# 次セッションへの開発引き継ぎ

## 絵文字プレビュー

[共通の操作と配置](custom-emoji.md#受信リアクションと設定一覧の拡大表示)は EmojiPreview.tsx に集約。PostBody は送信ボタンでも使うため、kind 番号だけで拡大を有効にせず、ReactionBody の ReceivedEmoji コンテキストで区別する。本文と記事では emojiText で書記素単位に判定し、MAX_BODY_TOKENS を超える絵文字は通常テキストとして残す。省略計測中は文字列を分割しない。プレビューは画像の自然寸法比と画面の空きからサイズを決め、親の overflow を解除しない。

Vite を 127.0.0.1:5129 で起動し、Playwright の Chromium で `node tests/received-emoji.mjs` を実行する。タッチは模擬 PointerEvent。既存の custom-emoji-ui.html、emoji-set.html、kind7-ui.html でもピッカー、セット、送信ボタンを確認する。

## NIP-05ユーザーページ

[ルートと照合](user-pages.md#nip-05アドレス)は navigation.tsx と useAddressPage を参照。Cloudflare の %40 転送を考慮する。アドレスの解決とプロフィールの一致確認を分け、両方が終わるまで投稿取得を開始しない。解決時に作った UserPageQuery はフックが所有し、UserPage では借用する。離脱時の中止と公開鍵別キャッシュを維持する。nostr.json の relays は使用しない。

表示の条件は最新の署名済み kind:0 との一致。有限取得の Promise.all、EOSE、探索や応答猶予の完了を待たせない。UserPageQuery の途中結果は ProfileRepository で検証し、キャッシュ復元と同じ通知経路から useAddressPage で再判定する。表示後も照会を作り直さず、新版での不一致を検出する。投稿一覧は探索後に取得する。

`tests/nip05.test.ts` と、本番ビルドのプレビューを 127.0.0.1:5129 で起動して `node tests/nip05-page.mjs` を実行する。後者は Playwright と Chromium が必要。外部 HTTP とリレーは模擬する。

## リレータイムライン

[リレータイムライン仕様](relay-timeline.md)を参照。新しい本文表示では共通の PostBody または RelayText を使用する。URL の検出と実接続の両方で publicRelay の制約を維持する。閲覧用購読をホームの read/write 設定に混ぜない。購読 kind は timelinePlan に従う。tests/relay-feed.test.ts と tests/relay-page.mjs で共有接続、ゲスト、認証要求、テーマ、履歴と更新を確認する。

リレーのプロフィールは [NIP-11 表示仕様](relay-timeline.md#リレープロフィール)を参照。RelayProfile は URL ごとにマウントし、投稿と並行して読み込む。管理者の鍵は pubkey のみ。未登録リレーで rx-nostr の自動照会を有効化しない。tests/relay-profile.test.ts と tests/relay-page.mjs で遅延、キャッシュ、管理者リンク、閲覧位置を確認する。

## 授与の表示枠

[授与履歴](badges.md)の保持枠を表示件数に加算しない。projectFeeds でタブごとに統合し、行が変わらなければ前の配列を返して ReplyResolver の再通知循環を防ぐ。tests/awards.test.ts と tests/home-awards.mjs の open / open-warm で検証する。

## 前後のタイムライン

[前後のタイムラインの仕様](around-timeline.md)を参照。移動時の起点は SwipeActionModal に渡された外側の検証済み原本。URL は `/around/<イベントID>`。直接アクセスや履歴失効時は起動時の認証・リレー復元後に AroundPage が getEventPage で同じ ID を検証し、現在の条件で初期範囲を組み直す。履歴キー単独で起点を決めない。App と user/navigation が SPA 履歴を管理し、AroundPage は共通カードを使う。nostr/around の境界は照会した秒と未処理区間で管理する。finitePage では方向別の時間上限と離脱による中止を区別する。直接起動時は deferInitialFeeds で前後の照会を優先し、成否と離脱の各経路で startFeeds を呼ぶ。初回各方向の先頭照会だけは8秒の総予算を共有する。追加照会は購読枠待ちを応答待ちに含めない。実送信は createOutgoingMessageObservable で対象の REQ を識別する。枠待ち、分割中の容量上限、無応答リレー混在は tests/around.test.ts で継続取得まで確認する。ホームのストアや永続履歴へ書き戻さない。位置補正による scroll を利用者の移動と誤認すると追加後に表示がずれるため、カードの高さ確定後まで基準 ID を維持する。

回帰確認は npm test の tests/around.test.ts と、開発サーバー起動中の `node tests/home-awards.mjs around around-warm around-narrow around-narrow-warm-yaminabe`。後者は既存の Playwright 環境を利用する。

## 新規 kind 対応の標準チェック項目

特別な事情がない限り、新規表示対応ごとに以下を確認する。過去の実装記録より現在の共通判定・実際の挙動を優先する。

- 共通カード、投稿詳細モーダル、イベント単独ページで内容を確認する。適用できる Quote、Reference 本文と一覧、Repost、返信先プレビューでも実際の内容を表示する。表示専用の埋め込みにはフッターを重ねず、詳細を開いた後の操作を別に検証する。
- Reply、Repost、Quote、Reaction、Zap、🎭 とスワイプメニューの対象を確認する。外側の投稿者、元イベントの著者、宛先、座標、固定版 ID を区別する。ボタン表示、送信内容、再受信、参照解決、返信スレッド、自分宛て判定、変更・削除の反映を個別にテストする。
- TL の直接購読は kind ごとに判断する。表示可能な kind 一覧を購読フィルターへ流用しない。既存の取得上限、検証、ミュート、CW、保護指定を維持する。
- 通常／こたつ、PC／モバイルの実画面で、投稿詳細と単独ページを含めて操作する。確認モーダルの決定ボタンを含む配色・影・余白、モバイル入力の文字サイズを確認する。模擬 Signer とローカルリレーを使い、実送金・実投稿を行わない。
- 規格上の制約、操作対象の曖昧さ、保護指定、送金先未確認などの例外は有効化せず、理由と未確認範囲を資料と完了報告に残す。[記事の検証例](articles.md) を参照。

有限取得では src/nostr/grace.ts を使い、検証済み候補が得られた場合だけ後続応答の待機を制限する。未完了を未登録と解釈しない。常時購読と集計用の投票・Zapレシートは対象外。絵文字セットは同時購読を増やさず各候補後500msまで。詳細は [カスタム絵文字](custom-emoji.md) を参照。

確認日：2026-12-20（日本時間）。この文書は実装指示ではなく、現在のコード・README・関連docsを基にした現行状態の要約。過去の段階別記録と異なる場合は、本書の現行仕様と実コードを優先する。

## kind:30030の保守

[カスタム絵文字セット](custom-emoji.md)は共通表示対象。ホームの直接購読には追加しない。src/post/addressTarget.ts は30030とsfx-song限定の30078について操作用座標を共有する。通常カード・埋め込みではEmojiSetBodyをCW・ミュートの内側で使う。追加はCustomEmojiStore.addから本人の10030に公開aタグを追記する。署名前後のread先再照会と原本・アカウント照合を維持する。カード表示でのリスト取得は禁止。

## 闇鍋モードの保守

「闇鍋にする」はこたつ直下の共通スイッチ。初期OFF、localStorageの `nosquerade:yaminabe:<pubkey>` に保存し、kind:30078の許可リストに加えない。AccountController → watchFollowTimeline → setTimeline の明示フラグだけでホームのauthors省略を許可する。空のフォロー集合を闇鍋の判定に使わない。自分宛て・Reactionには元のフォロー集合を渡す。

[ホーム購読](follow-timeline.md)と[キャッシュ境界](timeline-persistence.md)を参照。変更時は tests/follow-timeline.test.ts のローカルリレーで旧購読終了・遅延イベント・高流速・保存分離を確認し、設定の表示順、両テーマ、同期対象外も検証する。

## 1. 最初に確認すること

- 実リポジトリ：`/Users/haniwar/nosquerade_v2`（`~/nosquerade_v2/`）。チャット用のDocuments配下のcwdと混同せず、Git・npmはこのリポジトリで実行する。
- 作業ブランチは**main**。利用者から変更指示があるまで新しい作業ブランチは作らない。
- 未コミット変更を勝手に破棄・stash・巻き戻ししない。変更前に原因・共通実装・影響範囲を確認する。
- commit・push・デプロイは、その作業に対する利用者の指示を確認する。前回のcommit／push指示は完了済みで、今後の作業の包括的な許可ではない。
- 引き継ぎを理由に新規機能へ進まない。

```sh
cd ~/nosquerade_v2
git branch --show-current
git status --short
git log -5 --oneline
git remote -v
```

## 2. Git・完了状況

| 項目 | 確認した状態 |
| --- | --- |
| ブランチ | `main` |
| 作業開始時のHEAD | `c6da27c`（引き継ぎ文書を追跡対象に追加） |
| origin | `https://github.com/haniwarrior/nosquerade_v2.git` |
| 作業開始時 | 作業ツリーはクリーン。ローカル追跡参照 origin/main は `734cd13`（メンション投稿と＋メニュー）で、mainが1件先行。再fetchはしていない |
| 今回の変更 | JP-04の受信・表示・再生。未コミット、未デプロイ |

### JP-04の引き継ぎ

[第7段階の仕様と検証方法](sfx-song.md#第7段階-jp-04-フォーク曲)を参照。src/song/forkTags.ts で参照を判定し、src/song/forks.ts で再生時だけ固定IDを解決する。原曲込み16イベント、8秒、検査JSON合計1MiB、合成32本、実再生8本まで。親欠損時はJP-04本文に従い部分合成を避け、新形式は自曲だけに戻す。旧形式は親分を含むので安全性の確認に失敗したら鳴らさない。正しい参照と有効な歌詞行がある空tracksのみ、検証後に親の音を鳴らす。JP-08の歌詞表示は行わない。

npm test 919件成功・失敗0。ビルドと git diff --check 成功。模擬AudioContextの実Appで320／375／1280px×両テーマ、OfflineAudioContextで8トラックの混合出力とピークを確認した。実機での音質・音切れ、公開リレーでの長いチェーンは未確認。

### メンション投稿の引き継ぎ

[投稿フォーム](composer.md#メンション投稿)と src/compose/mentions.ts を参照。共有下書きの挿入範囲と公開鍵を使い、同じ名前・同じ表示本文でも別の宛先を混同しない。選択時と送信開始時の必要な境界だけ半角スペースを入力欄に反映する。kind:1／1111の送信用本文を作成し、既存のタグ生成、署名・再試行を通す。受信側・設定同期に追加はない。

候補表示は共有 ProfileUser と15件ページング、CWと共通の ComposeDialog を利用。名前検索は取得済みに限る。メニュー追加時は tests/content-warning-ui.tsx、tests/poll-compose-ui.tsx の順序検証と tests/mention-compose.html の通常／こたつ両テーマでの操作・computed style を確認する。

### 手動設定同期の引き継ぎ

最初に[設定同期](preference-sync.md)と `src/preferenceSync/` を確認する。設定トップの確認操作だけで本人のkind:30078、dタグ `nosquerade_preference` を読み書きする。平文の17項目限定。クエリ付きリレーURLがある場合は署名前に保存を中止する。10002を再公開しない。絵文字は読み込み済み状態だけを保存する。sfx-songの表示・TL購読条件を広げない。

「メディアアップロード」の下に共通の区切り線と「設定を同期する」の見出しを置き、「リレーから読み込む」「リレーに保存する」を表示する。確認画面はフォローと共通のConfirmDialog。中央下通知は既存のswipe-action-noticeを使い、新着ボタンの背景・ぼかしとカード色を組み合わせる。表示位置と3秒のタイマーを維持する。

## 3. 構成・技術スタック

- React 19系＋TypeScript（package.jsonはReact `^19.2.0`、TS `~5.9.3`）、Vite。Node **24.22.1**を`.nvmrc`／enginesで指定。依存の実解決はpackage-lock.jsonを優先し、更新は別指示とする。
- rx-nostr **3.7.8**＋RxJS **7.8.2**、`@rx-nostr/crypto` **3.1.6**でNostr通信・署名検証。暗号化は既存SignerのAPIを使用し、独自実装しない。
- NIP-07／NossKey（`nosskey-iframe` 0.2.0）、IndexedDB＋localStorage、Web Audio API。
- CSSは独自の共通トークンと通常／こたつテーマ。外部UI／アニメーションライブラリは追加していない。スワイプはWeb Animations API。
- Markdownはmarked、絵文字はemoji-picker-element 1.29.1＋日本語データ1.8.0。Unicode候補はEmoji 17固定、選択時のVS／ZWJ等を保持する。
- 単体・通信試験は`tsx --test`、ローカルWebSocketはws、IndexedDB試験はfake-indexeddb。実UI試験はViteから`tests/*.html`を開く。
- Cloudflare Workers Static Assets。`wrangler.jsonc`の`assets.directory=./dist`、`not_found_handling=single-page-application`を利用する。nevent／naddr直接アクセス用に別バックエンドを追加していない。

| 主な場所 | 責務 |
| --- | --- |
| `src/main.tsx` | React外で共有クライアント・Controllerを生成、認証／ライフサイクルを接続 |
| `src/App.tsx` | 画面・Context・詳細／操作モーダル・設定・通知の統合 |
| `src/nostr/` | 通信プール、取得・署名検証・NIP-11予算・Repository・in-flight／previewキュー |
| `src/timeline/`, `src/replyFilter/`, `src/persistence/` | ホーム／自分宛て、厳密判定、表示と保留、親証拠、アカウント別復元 |
| `src/account/`, `src/profile/`, `src/user/` | Signer・認証・設定、プロフィール共有キャッシュ、SPA履歴 |
| `src/post/`, `src/reference/`, `src/article/`, `src/detail/`, `src/event/` | 本文／参照分類、記事、詳細履歴、単独ページの表示能力 |
| `src/components/`, `src/styles/`, `src/swipeMenu/` | 共通カード／モーダル／入力／ボタン、テーマ、操作と更新保留 |
| `src/bookmarks/` | 明示操作だけの10003取得・更新、参照・並び順・検索キャッシュ |
| `src/mute/`, `src/downrating/` | NIP-51ミュート、ローカル低評価と警告操作 |
| `src/compose/`, `src/poll/`, `src/zap/`, `src/song/` | 投稿下書き、アンケート、Zap、sfx-songの各共有Controller |
| `tests/`, `docs/` | 署名済みfixture・模擬通信・実UI試験、仕様と段階別記録 |

## 4. 現在利用できる主な機能

通常／返信／引用／リポスト／Reaction、NIP-22返信、Poll作成・投票・結果、NIP-36 CW、カスタム絵文字、プロフィール・フォロー、ユーザーページ、固定IDと座標のイベント単独ページ、Quote／Reference、NIP-51ミュート、ローカル低評価、sfx-song、ブックマークが実装済み。

表示能力の共通判定は`src/event/data.ts`。基本kindは1／6／7／8／16／20／21／22／1068／1111／30023／30030に、**kind:30078のsfx-song名前空間だけ**を加える。他の30078・sfx-packを対応済みにしない。取得資格・描画資格・送信資格・TL購読対象を混同しない。未対応kindも検証済み原本なら共通カードで表示するが、任意のcontentをPostBodyへ流さない。

- `/note1…`／`/nevent1…`は固定イベント、`/naddr1…`は有限取得で得られた座標の最新版。naddrはID取得へ置換しない。
- 通常本文の参照は独立カード、埋め込み内は短いリンクで再帰を抑止。Reference32件、一覧は5件ずつ、詳細履歴32ページ。
- CWは表示インスタンスごとに初期非表示。詳細を開いただけでは解除しない。解除前に本文・メディア・子参照をマウントしない。
- ミュート対象は確認できたpの著者。外側と内側の著者を分けて判定。一般的な追加UIは未実装だが、**低評価警告の「ミュート」からのNIP-44非公開追加は実装済み**。通常一覧／ユーザーページから解除できる。
- 低評価はアカウント・対象別のローカル保存のみ。黄5点／赤で選択必須警告、プロフィール情報を共有表示。Nostrへ低評価イベントは送らない。
- sfx-songは独自の有界再生エンジン。共通SVG再生／一時停止、同時1曲、実IDごとの再生状態。SPA移動やカード消滅では継続し、ログアウト・アカウント切替・作者ミュート・pagehideでは停止する。モバイル背景移行では一時停止し、勝手に再開しない。

## 5. ブックマークの確定仕様

### 保存対象・暗号化・更新

- 現行形式は本人の**kind:10003**。公開はtags、非公開は自己宛NIP-44暗号化content内のタグ配列。既存NIP-04は読み取り互換。新しい非公開保存とprivate変更はNIP-44のみ。
- 新規保存範囲はアカウント別・既定非公開。スイッチ変更はローカル自動保存だけ。既存の公開範囲は変更しない。
- 通常／固定版はe、最新版座標はa。明示された固定版を勝手にaへ変えない。Repostの通常スワイプは**外側ラッパー**を保存する。
- eとaは意味が異なるので、同じ取得IDになっても別項目。リレーヒント違いだけでは別扱いにせず、公開／非公開の重複は1行・両アイコン。
- 公開・非公開の両方を確認し、登録済みなら署名・送信せず「既に登録されています」。新規タグは末尾へ追加。解除は両範囲の同一キー全重複を削除し、元イベントのkind:5は送らない。
- 対象外のタグ・未知タグ・追加値・順序を保持。変更しないprivateは元の暗号文を保持。復号失敗を空とみなさず、公開保存へフォールバックしない。
- 署名前後の原本ID・アカウント／Signer照合、署名結果の検証、write先の肯定的OKを維持。受理1件以上で成功。
- 公開失敗は元のbaseが変わらなければ同じ署名済みIDを再試行。既知の新版を上書きしない。保存範囲を変更した後で古い公開用署名を再送しない。
- 旧kind:30001・d=bookmarkは**別イベント・読み取り専用**。10003が正常に未発見のときのみ確認。自動移行・合併・上書き・旧形式の解除はしない。旧形式だけがある場合、追加も安全に中止する。30003カテゴリ管理は対象外。

### 取得条件（最重要）

リスト取得は登録ボタン・一覧へ入る操作・解除・競合確認だけ。起動・ログイン・TL・カード描画・スワイプ展開・スイッチ変更では**10003取得0件**を維持する。

| 操作 | 現行の条件 |
| --- | --- |
| 閲覧 | 今回または保持済みの検証済み原本から最新版を選択。全通信失敗でも有効な保持版があれば注意文付きで表示 |
| 既存更新 | 有効な受信原本、または有効な保持原本＋今回1件以上のEOSE。不正／容量超過応答を根拠にしない。署名前後の照合は維持 |
| 新規作成 | 10003と旧30001の未登録を全取得先の正常EOSEで確認。省略・不正・失敗があれば作成しない |

取得は共有プールのread先だけ、公開はwrite先。各有限取得は8秒・最大8リレー・limit最大3（NIP-11で縮小）。write-only先を読み取りへ無条件追加しない。全取得失敗を「空リスト」に変えない。ミュートは保持原本だけでも更新できる経路があるが、ブックマークは今回の受信またはEOSEを必要とする、やや保守的な条件。

### 一覧・検索・UI

- 設定内に専用画面。15件／ページ、通常は表示ページの参照だけを低優先度・逐次取得。
- 元日時、SVG地球／鍵、安全な最大3行の簡易テキスト。記事はタイトル＋plain、曲は曲名、Reactionは既存の安全な変換、Repostは解決できる内側1段。媒体・演奏・投票・PostFooterを一覧に追加しない。
- CW／ミュート本文はプレビューと検索から保護。取得不能・未対応でも登録を勝手に消さず、解除できる。not-foundから削除済みを断定しない。
- 各配列を逆順にし決定的に統合。自端末で確認できた新規登録を先頭へ置く。端末間の厳密な登録時刻・順序は保証しない。
- 検索は大文字小文字を区別しない意味のある全文部分一致。生JSON／巨大な音符配列は検索しない。250ms後に開始、キャッシュ優先、1回30項目・同時1件、続行は明示操作。kind:6元投稿は各項目につき追加最大1件。
- 不完全な検索は確認済み数・部分結果を表示。「該当なし」と断定しない。検索変更・解除・離脱・アカウント変更でconsumerを中止。
- eはnevent、aはnaddrの既存SPAへ遷移。ページ・検索語・結果・スクロールを可能な限り復元。長いdなどNIP-19で表現不能なら理由を出し、解除は残す。
- 設定行は共通横並び、スイッチ44×26px。検索高さ44px、320／375pxでcomputed font-size 16px、1280pxでは14px。こたつは共通暖色トークン。
- 一覧の解除は共有SwipeMenuCardのカスタム1ボタン。**44×44px円形の×、aria-label「登録解除」、文字24px、引き出し68px**。共通枠線分1px以内で中央。
- PC右端は**透明12px**（枠・padding・影なし）、タッチ開始領域は既存28px。SVGは右padding24px内で操作領域と重ならない。
- 登録／登録済み／解除の通知は既存の画面下中央・3秒。コピー等の選択モーダル中・キャンセル後はメニューを保持し、成功時だけ既存アニメーションで閉じる。

## 6. 直近の不具合と修正

### 取得不能

初期のBookmarkControllerは、イベント検証・保持版比較より先に`complete=false`／`limited=true`等を拒否していた。有効な原本があっても一部timeout／CLOSEDで失敗し、read設定が9件以上なら8件上限による省略で必ず拒否された。

閲覧・既存更新・未登録確認を分離し、検証済みの受信原本と保持版を比較する現行条件へ変更。IndexedDBの保持原本も明示操作時に再検証して復元する。旧形式は有効な10003取得を妨げない。初期認証／リレー復元待ちの早期停止時も案内・再取得を表示する。

実環境で利用者から「登録・読み込みが成功するようになった」と確認済み。ただし元の端末で、具体的にどのリレーが未応答／CLOSED／上限対象だったかのログまでは未取得。ローカルWSで同じ拒否条件と修正後の登録・解除を再現済み。

### 設定行・入力・エラーUI

縦配置のプロフィール用`follow-control`を設定行へ流用し、検索には共通入力のfont／padding／背景／高さが未適用だった。スイッチも固定色だった。

`repost-settings`、`broadcast-switch`、共有`settings-input`、`--font-input-size`等を適用。設定と注釈を同じグループ、エラー文と再取得を別ブロックにした。ズーム禁止viewportは追加していない。

### 一覧スワイプの縦長装飾

`.account-panel button`／hoverが透明edgeにも一致し、詳細度と読込順でpadding・border・背景・角丸が競合した。解除には共有円形クラスがなく、修正前は44×90px・padding8×12px・角丸12pxで「登録解除」が縦折り返し。

汎用設定ボタン装飾から`.post-swipe__edge`／`.post-swipe__copy`を除外。解除を`button-neutral post-swipe__copy`で共通化し、専用サイズ指定を削除。!importantや隠すだけの覆いは使わず、背面の共通DOMは維持した。

6条件（320／375／1280px×通常／こたつ）の開閉スクリーンショット・実矩形・computed styleを確認済み。背面同外形、中央配置、SVG非重複、カード／後続位置不変、PC・タッチ相当・キーボード・ghost click抑止を検証した。

## 7. 通信・保存・キャッシュの維持事項

| 対象 | 現行の基本予算・方針 |
| --- | --- |
| ホーム初回履歴 | 各readで通常kind:1/6/1111/1068に90、Generic Repost kind:16に10。分割しても合計を増やさない |
| 自分宛て | kind:1/1111・#p本人の100候補＋ライブ。表示は検証済みReply／Mentionだけ、Reactionを追加しない |
| Reaction | 既存の独立100件取得。通常投稿／Repostの実操作対象の証拠を使う |
| TLメモリ | 表示／保留各200件・各4MiB、既知ID2000。先頭8px基準で反映、タブ別保留を維持 |
| EventRepository | 共有LRU50件／2MiB、ID／座標のin-flight共有。preview同時1・待機32、手動foreground優先 |
| 座標参照 | 作者・kind・d照合、8秒の有限取得、候補のcreated_at最大・同値ID最小。全EOSEと部分応答を区別し、部分でも有効候補があれば採用。座標キャッシュ60秒 |
| ProfileRepository | 256件／256KiB、待機32。取得・名前・アイコン表示を画面ごとに複製しない |
| TL永続化 | `nosquerade-timeline`、アカウント別・最大3アカウント。ホーム100件／4MiB、受信箱100件・親証拠込み2MiB。復元時に署名・宛先・親証拠を再検証 |
| ブックマークIDB | `nosquerade-bookmarks`、3アカウント、原本64KiB／4096タグ、復号込み約128KiB＋管理領域／アカウント |
| ブックマーク補助設定 | localStorage単一項目、3アカウント、順序512キー／64KiBまで |
| ブックマーク検索メモリ | 原本100件／2MiB＋テキスト索引4096件／2MiB。アカウント分離。座標60秒・エラー30秒・expiration優先。容量到達は部分検索と表示し、通常ページ閲覧は止めない |

- Reactの再レンダリングやStrictModeごとに通信プールを作らない。NIP-11の購読・REQサイズ・limit・subId制約を維持する。
- ID、署名、著者、kind、日時、expiration、サイズ、参照先の照合を緩めない。イベントは通常64KiB、kind:3のみ既存512KiB例外。
- 原本content／tagsを表示のために変更しない。表示用データ・Repost証拠・受信元情報は別管理。
- 無制限キャッシュ、常時ポーリング、専用プール、固定sleep／timeout延長での対症療法を追加しない。
- CW前・画面外の不要な解析／メディア／埋め込み取得を避ける。ブックマークも隠す前に曲JSONを解析しない。
- ミュート／ブックマークの復号済みタグは利用者の許可によりローカル平文保存可。ただし検証済み原本ID・created_at・暗号文SHA-256に結び付け、異なる版・別アカウントでは再利用しない。秘密鍵・共有鍵・認証情報は保存しない。
- キャッシュ保存失敗とNostrの受理を区別する。署名済み原本の再試行、アカウント切替・logout・pagehide・HMRのabort／unsubscribe／disposeを維持する。

## 8. 共通UI・操作規則

- **確認モーダルの実行ボタンを含む全ボタンを、通常とこたつの両テーマに対応させる。** 新規・変更時は共通クラスとテーマトークンを優先する。実行ボタンは `button-primary` を使い、通常は青、こたつはリレー保存と同じ暖色を確認する。個別の固定色や `!important` で上書きしない。
- PC・モバイルの両方で実際にモーダルを開き、通常時、hover、active、disabled、focus-visibleの背景・文字・枠・影を画面とcomputed styleで確認する。ボタン列の左右と下に外側の影が切れない余白を確保する。Portal先の要素と同じ共通クラスを使う他画面も検証する。[ボタン検証手順](button-theme.md)を参照。

- テキスト入力は`--shadow-input`の**内側の影**、ボタンは`--shadow-button`の**外側の影**。意図的な除外（透明edge・switch・本文リンク等）は維持。個別の色・影の複製や!importantで競合を隠さない。
- `button-neutral`、共有トークン、通常／こたつ、hover／active／disabled／focus、`prefers-reduced-motion`を使う。設定の汎用button装飾をスワイプ用部品へ戻さない。
- `modal-titlebar`は14px・weight400・上下8px、左右28pxの同幅トラックで中央配置。native dialogのtop layer、下スワイプ・Escape・背景クリック・フォーカス復元・body固定の既存処理を再利用する。ただし低評価警告は選択必須の例外。
- 本文「全文を表示」とCWの展開ボタンは本文幅約2/3・中央。CWは警告理由をボタン内だけに表示し、理由が空なら「内容を表示」。長い理由は折り返す。
- ReferenceはQuotePreviewの表示範囲による取得制御を保ち、Quote・Repostと同じ複数行本文と長文の中間省略を使用する。親本文はReferenceを含む全体高で中間省略する。境界をまたぐカードは単位ごと除外し、区間別に省略しない。10件の実投稿は `tests/references.html?rank` で確認する。子参照はリンクに留め、曲は専用カードを維持する。長文の先頭／末尾省略、展開後ボタン消去、スクロール保持を維持。
- モバイル編集欄は`--font-input-size`によるcomputed 16px以上。ユーザーのズームは無効化しない。visualViewport監視・キーボード非表示制御は共通処理を使う。
- 通常メニューは他者4ボタン224px／自分3ボタン172px／未ログイン2ボタン120px。44px・gap8px、PC12px・touch28px、260ms・overshoot8px。複数同時openは禁止、旧closeと新openは同時進行。
- TL更新保留は`holdUpdates`の既存リース。受信は止めず、最後の閉じアニメーション終了まで保持。独立した新着バッファを追加しない。
- Repostのフッターは元イベント、スワイプのコピー／移動／低評価／ブックマークは外側イベント。混同しない。
- コピーはnpub、ID＋kindのnevent（author／relay／nostr:なし）、原本JSON。座標を生成できる場合はnaddrコピー／移動も既存共通処理を使う。kindバッジもneventコピー。
- 下部配置は44＋16＋64＋12＋64＋16＋44＝260pxを共通寸法で中央基準。音楽／タブはスクロールでもopacity1、投稿表示ボタンだけ既存隠れ率連動。safe-area・キーボード・タブなし画面でも位置を維持。

## 9. 直近の主要変更ファイル・読む順序

最初に[README](../README.md)、[bookmarks](bookmarks.md)、[swipe-menu](swipe-menu.md)。

| ファイル | 確認すること |
| --- | --- |
| `src/bookmarks/controller.ts` | 明示取得、保持版再検証、view/update条件、暗号化、競合、再試行、肯定的OK、セッションガード |
| `src/bookmarks/data.ts` | e/aキー・重複／公開範囲・順序・固定／最新版・ページ識別子 |
| `src/bookmarks/preferences.ts`, `view.ts` | アカウント別設定と有界索引、検索・プレビューの保護、逐次取得と中断 |
| `BookmarkList.tsx`, `styles/bookmarks.css` | 15件、検索、SVG、解除カスタムメニュー、戻り状態 |
| `SwipeMenuCard.tsx`, `SwipeActionModal.tsx`, `swipeMenu/{context,controller,dismiss}.ts` | 共通操作・幅・native dialog・保留リース・フォーカス |
| `styles/{account,swipe-menu,base,tokens,kotatsu}.css` | selector責務・共通円形・透明edge・入力／テーマ規則 |
| `main.tsx`, `App.tsx`, `AccountPanel.tsx` | 共有Controller生成、設定導線、履歴・通知・ライフサイクル |
| `nostr/{client,replaceable,publish}.ts` | 共有read／write、有限クエリ、NIP-11、送信対象10003 |
| `mute/{data,database}.ts` | privateタグ検証・暗号方式・cache bind、既定10000のまま10003へ再利用 |
| `post/{eventLink,coordinate}.ts` | 既存NIP-19エンコーダ、kind任意の固定ID、安全なhint・座標 |
| `detail/controller.ts`, `PostDetailModal.tsx`, `EventPage.tsx` | 固定版情報を操作へ引き継ぐ |

関連文書：[references](references.md)、[event-pages](event-pages.md)、[mute-support](mute-support.md)、[downrating](downrating.md)、[inbox-tabs](inbox-tabs.md)、[timeline-persistence](timeline-persistence.md)、[button-theme](button-theme.md)、[content-warning](content-warning.md)、[sfx-song](sfx-song.md)、[reaction-publishing](reaction-publishing.md)、[zap-support](zap-support.md)、[polls](polls.md)。

## 10. 最新検証と再現方法

手動設定同期追加後は `npm test` 897件成功、失敗0。ビルドと `git diff --check` 成功。既存のZap importと大きなchunkの警告あり。設定同期UIは320／375／1280px×通常／こたつ、コピー操作は375px両テーマ、ブックマークは375pxで確認。実署名・公開リレー・実機間の同期は未確認。再現手順は[設定同期](preference-sync.md)を参照。

以下はブックマーク実装時の検証記録（`deb4d39`、874件成功）。

- 署名済みfixture・模擬Signer・fake IndexedDB・ローカルWebSocketで、部分／全応答、CLOSED、全失敗、キャッシュ復元・破損拒否、重複、公開／非公開、NIP-04、競合、同一署名再試行、保存範囲変更、取消を検証。
- ブックマークUI：320／375／1280px×通常／こたつの6条件で実矩形・computed style・開閉スクリーンショットを確認。44×44円形、12px透明edge、68px中央、SVG非重複、位置不変、タッチ相当・キーボード・解除と誤遷移防止を確認。
- 実Appの設定→一覧→検索2ページ目→nevent→ブラウザー戻るで、ページ・検索語・結果を復元。起動時の10003取得0件も確認。
- 既存スワイプUIの375pxこたつで、詳細・履歴・下スワイプ・反動・保留・CW／Quote／Reference／Repost／Poll・reduced-motionを確認。2／3／4ボタンにも退行なし。

```sh
npm test
npm run build
git diff --check
npm run dev
```

表示されたローカルURLに以下を付ける。ポートは固定しない。検証用に起動したサーバーは前回終了時に停止したが、利用者の既存プロセスがあるかは別途確認する。

- `/tests/bookmarks.html?width=320`（375／1280も指定可）：自動試験、出力JSONのpassを確認。内部で両テーマを測定。
- 同URLに`&manual`、または`&manual&kotatsu`：実コンポーネントの静止・手動確認。
- `/tests/bookmarks-app.html`：実Appの設定／SPA／戻るの試験。
- `/tests/swipe-menu.html?width=375&kotatsu`：共通スワイプの既存試験。
- 単体・通信：`tests/bookmarks.test.ts`／`bookmarks-network.test.ts`。UI実装は`bookmarks-ui.tsx`／`bookmarks-app-ui.tsx`。

スクリーンショットは前セッションで実際に取得・確認したが、画像ファイルをリポジトリへ追加してはいない。新セッションで必要なら上記から再取得する。ブラウザーUI試験はnpm testとは別。実リレーへの自動テスト投稿、実アカウント署名、実Zap・送金は行わない。

## 11. 未確認・既知の制約・次の確認候補

- 利用者の実環境ではブックマーク取得・登録の成功報告がある。一覧スワイプの最終表示修正はローカル画像・自動試験までで、利用者端末での最終確認報告はまだない。
- iPhone Safari／PWAの実指スワイプ、IME、自動ズーム、VoiceOver、実NIP-07／NossKeyの承認・復号・キャンセル、他クライアントの10003との相互運用は未確認。
- 新規作成は部分応答や省略があると止まる。特にreadが9件以上で8件に省略された場合、既存リストの閲覧・更新は可能だが、完全な未登録確認はできず新規作成は停止する。これを空リスト扱いで回避しない。
- Nostrの完全なCAS／全ネットワーク最新版／端末間順序保証はない。有限取得の候補内で選択する。未発見を削除済みと断定しない。
- 旧30001は読み取り専用、30003・カテゴリ・個別範囲変更は未対応。標準対象以外のkind保存はアプリ拡張で、他クライアント互換性は保証しない。
- 検索は上限付きの部分検索になる場合がある。自動で全件走査・無限リトライへ変えない。NIP-19へ収まらない長いdの遷移不能は案内し、解除導線を維持する。
- sfx-songの実際の聴き比べ、音量・ノイズ・音切れ、画面ロック・OS音声中断、他クライアントとの実送受信、実ウォレットへの復帰・Zapレシートは実機確認事項。
- 既存ビルド警告の解消や大規模分割は今回の対象外で、依頼なしにリファクタリングしない。

必要な場合だけ開発用`?diagnostics=1`を使う。`bookmarks.query`／`bookmarks.relay`でview/update・応答数・省略・原本有無・リレーorigin・状態を確認できる。秘密鍵・本文・暗号文・復号タグ・検索語を追加ログへ出さない。通常利用でログや常時監視を増やさない。

## 12. 過去記録を読むときの注意

- bookmarks文書の初回868件／「未commit」は**当時の履歴**。ブックマーク実装時は取得・UI修正込み874件、`deb4d39`がcommit／push済み。
- 古いReference記録の「naddr未対応」「kind総当たり」「未対応kind拒否」「参照を末尾だけに配置」は現在と異なる。後続の汎用取得・naddr・本文内ブロック表示が有効。
- ミュートの「private平文を永続化しない」「復号は手動だけ」「保留・警告UIあり」は初期段階。現在は自動復号とID・暗号文ハッシュに結び付くキャッシュ、通常表示優先、一般の保留UI撤去済み。
- ミュートの一般的な追加UI未実装と、低評価警告の非公開追加実装済みを区別する。
- 旧スワイプのダミーコピー／2ボタンだけ／常に120pxは履歴。現在はコピー・移動・低評価・ブックマークを利用し、状態と画面に応じて幅が変わる。
- sfx-song第1〜4段階の「送信不可／🎭だけ」や、音楽・タブのスクロール時opacity0.35は後続段階で置換済み。現在は共通フッター操作・SVG・中央260px配置・音楽／タブopacity1。
- docs内の古いテスト件数・ブランチ名・commit／push未実施という文言を、現在のGit状態として扱わない。まず実Gitを確認する。

## ハッシュタグ対応

[ハッシュタグ仕様](hashtags.md)を参照。投稿と表示は `src/post/hashtag.ts` を共有する。新しい表示kindを追加するときは `src/event/data.ts` の表示判定・検索候補と名前空間のテストを合わせて確認する。ホーム購読kindは独立して扱う。タグ検索は `src/user/pageQuery.ts` の有限取得を共有プールで使う。ユーザーページ用のリレー探索を開始しない。通常／こたつの両テーマで本文とMarkdownのリンク、戻る・追加取得ボタンを確認する。

## タッチ更新とチェックボックス

[引っ張って更新](timeline-persistence.md#引っ張って更新)は PullRefresh → client.refreshFeed → TimelineStore.replaceFeed。部分成功・空のEOSEで対象だけ交換し、全失敗なら旧表示と保存履歴を残す。共有EventRepositoryや別タブをresetしない。テストは pull-refresh.test.ts、timeline-persistence.test.ts、tests/pull.html（?warm）、tests/inbox-tabs-ui.html（?kotatsu）。

チェックボックスとラジオボタンは設定、リレー編集、投票、投票作成で共通のbase.cssを使用。リレー設定の選択色は tests/relay-settings.html?run=1 で両テーマを確認する。ネイティブinputの操作性を残し、OSの標準アクセントに依存せずチェックと枠を描画する。通常とこたつで実描画、無効状態、フォーカス、テーマ切替を確認する。強制配色では標準描画を尊重する。スライドスイッチは別部品。

PullRefresh は main 直下のフォームと data-home-stream だけをフレームごとに動かす。固定ボタンやモーダルを含む main 自体には transform を付けない。通常位置では transform を解除する。tests/pull.html と tests/inbox-tabs-ui.html でスピナー、固定要素と戻り位置を検証する。

## NIP-58 第1段階

表示専用。受け取り・管理・署名・公開は対象外。BadgeReader の部分取得結果や表示用キャッシュを編集原本に使わない。tests/badges.test.ts と tests/user-pages.html?run&badges を確認する。本人・こたつの確認には &signed&warm を加える。 詳細は[バッジ仕様](badges.md)を参照。

## NIP-58 第2段階

[授与の表示・受け取り・暗号化保留同期](badges.md)を追加。第1段階の表示用キャッシュと公開原本は引き続き分離する。src/user/awards.ts が操作状態、awardLists.ts が本人原本と暗号化保留データ、AwardCard.tsx が共通表示を扱う。設定同期への追加や kind:8 全体のホーム購読は禁止。テストは tests/awards.test.ts と tests/awards.html、既存ユーザーページのゲスト・本人の両方を維持する。

### ホーム操作と新着の回帰防止

両タブの表示判定と通知には TimelineStore.projectFeeds を共用する。表示行だけでなく新着保留件数にも授与を含め、再評価だけで再通知しない。授与カード単体のテストでは ReplyResolver を含む通知の循環を検出できないため、[実ホームの操作と新着検証](badges.md)も実行する。

### kind:8 の表示判定

PostCard から postPresentation に渡す際に授与の p タグを消さない。埋め込みは AwardPreview で内外の data-state を分離する。ホームの一般購読に8を含めない。変更時は [授与の検証](badges.md) と tests/home-awards.mjs の通常シナリオを実行し、ReplyResolver と TimelineStore の再通知ループも確認する。

### 保留同期の回帰確認

[バッジの照会と再通知](badges.md) を参照。tests/awards.test.ts で未登録と部分応答・全失敗、5分の復帰制御、未同期の維持、署名済み再送を確認する。tests/home-awards.mjs の mixed は4接続で EOSE、無応答、AUTH、CLOSED を分け、実ホームの操作後も初回同期1回、Signer の暗号・署名呼び出し0回を検証する。
