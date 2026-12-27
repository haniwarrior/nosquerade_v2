# イベント単独ページ

`/nevent1…` と `/note1…` を開くと、指定したイベントを既存のPostCardで1件表示する。未ログインで閲覧でき、アンケートの結果表示も利用できる。署名を伴う返信・投稿・Reaction・投票・Zapは、従来のアカウント／Signer判定を使う。専用の認証・署名・送信処理は追加しない。

## 調査結果と共通化

既存のユーザーページは `user/navigation.tsx` のhistory entry・64件以内の位置Map、Appのホーム非表示／マウント維持、共有の「← 戻る」と背景を利用していた。ゲストでも共有rx-nostr接続とEventRepository自体は利用可能だった。一方、既存の詳細／Quote用の取得はkind:1等に制限され、kind:6／16の外側イベントやkind不明の単独URLをそのまま扱えなかった。

`EventRepository.getPage` を追加し、同じ取得・in-flight共有・検証・メモリキャッシュを使用する。別の接続や購読クライアントを設けず、通常のQuote／Reference／詳細用の対象kind制限も維持する。単独ページは `EventPage` が状態を管理し、描画・本文・フッターはPostCardに任せる。

## NIP-19と対象

[公式NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md)のbech32、最大5000文字、TLV境界、32バイトID・著者、4バイトbig-endian kind、重複する必須フィールドを検査する。未知TLVは無視する。既存Quote用デコーダーを `post/eventLink.ts` に抽出して共有し、Quote側の対象kind判定は従来のまま保つ。

安全なリレーヒントは既存safeRelayHintで検証し、資格情報・IP・ローカルホスト等を採用しない。neventの複数ヒントは最大3件まで使用する。著者・kindヒントがある場合は取得イベントとの一致を確認する。hintがないnote形式もIDを使って解決する。

対応kindは1、6、7、8、16、20、21、22、1068、1111、30023、30030と30078のsfx-song。1111は既存の参照表示条件、メディア・記事・Reaction・アンケートは既存の構造検証を使う。30023は指定IDの固定版として扱い、勝手に最新版へ置き換えない。kindヒントだけでは未対応と判定しない。取得・検証済み原本が未対応の場合に限り、共通PostCardで日時・kind/コピーのバッジ・「未対応のイベントです」・ユーザー情報操作を表示する。未知contentは解析しない。

6は既存のRepost参照タグ、16はresolveGenericRepostの元ID・kind・著者・署名・埋め込みJSON・期限等の検証を使用する。16の元イベントは共有Repositoryで有限取得する。表示中の証拠を一時的に削除しないよう、再検証用のwrapperを介して証拠を更新する。元イベントをホームTLへ別挿入しない。

## 通信・キャッシュ・状態

- ID指定・limit:1のワンショット取得。kindヒントありならkinds、著者ヒントありならauthorsも設定する。kind不明でも複数kindの総当たりはせず、同じIDの1要求で形式を確認する。
- 現在のreadリレーと安全なヒントを合わせ、ページ取得は最大8宛先。既存の起動中ヒント8宛先予算を共有する。再帰的なリレー探索・NIP-65探索・常時購読・ポーリングは追加しない。
- 既存の8秒締切、EOSE／CLOSED／エラー／AbortSignalでREQを解放する。署名・ID・著者・kind・日時・expiration・64KiBを検証する。取得境界で不正イベントを受理しない。
- Repositoryの50件／2MiBの上限を共有する。kind:16はdecoded元イベントの証拠も容量に加算する。新規の永続キャッシュやスキーマは追加しない。
- 表示は読み込み中、不正URL、未発見、取得失敗、未対応kindを区別する。未発見は全取得先がEOSEを返した場合であり、CLOSED・タイムアウトを未発見と誤認しない。未発見／取得失敗には再試行ボタンを設ける。
- 離脱時は自分の取得を中止する。同じin-flightを使う他の利用者が残っていれば続行し、最後の利用者が離れたときに中止する。遅い結果を画面やキャッシュに反映しない。BFCache復帰では有限取得を再開できる。

## ルーティング・操作・見た目

既存useUserRouteへイベントルートを追加する。戻る／進む、直接アクセス時のホームへの安全な戻り、設定画面往復は同じ履歴処理を使う。URLが変わったときに画面を切り替え、非同期のカード配置後に同じ位置Mapから再度スクロールを復元する。ホームのDOMと選択タブ・保留・投稿下書きを維持し、単独ページの座標をホームの永続位置へ保存しない。

投稿カード・フッター・本文・背景・右上の「← 戻る」は既存CSSを利用し、専用の背景やスクロールコンテナを追加しない。kind:7は既存詳細用のReaction対象判定を使い、閲覧者が受取人でなくても元イベントをバッジから開ける。6／16のフッターは従来どおり元イベントを操作する。アンケートも共有PollContext／PollControllerを利用する。

非同期取得後に現れたカード、および同じイベントへの再訪でも、カード配置完了を既存のReaction可視監視へ通知する。イベントIDが同じという理由で通知を省略せず、新しい監視や独立したReaction状態を追加しない。既存の不要な再取得抑制はOwnReactionStoreに任せる。

## SPA配信

既存 `wrangler.jsonc` の `assets.not_found_handling: single-page-application` をそのまま使う。[Cloudflare公式のSPA配信仕様](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/)により、対応するナビゲーションはindex.htmlへフォールバックする。Worker設定は変更しない。

ローカルのVite previewで `/`、有効なnote、neventへナビゲーション相当のHTTP GETを送り、すべて200・text/html・同一文書ハッシュになることを確認した。これはローカル配信の検証であり、本番Cloudflareのデプロイ・カスタムドメインでの結果を保証するものではない。

## テストと変更ファイル

- `tests/event-page.test.ts`：デコード、不正URL／TLV、各kind・wrapper、キャッシュ／in-flight共有、不正署名・ID・著者・kind・期限、未対応・未発見・失敗、中止、証拠を含む容量と再検証。
- `tests/event-page-network.test.ts`：実rx-nostrとローカルWebSocket。ゲストのID／kind／author指定、ヒント、REQ／CLOSE、キャッシュ優先、AUTH／EVENT送信なし、EOSE・CLOSED・タイムアウト・中止。
- `tests/event-pages.html`／`tests/event-pages.tsx`：実App／PostCard／アンケートを使ったオフラインUI。`tests/event-pages-server.ts`を起動すると、実際の深いURLも同じ模擬アプリへ配信でき、ブラウザーの直接アクセス・リロードを試せる。通常のVite設定や本番配信へは組み込まない。
- `tests/home-about.test.ts`：ユーザー／イベント両ページを除外する画面判定の変数名に既存の期待値を合わせた。

主な変更：`src/components/EventPage.tsx`、`src/event/data.ts`、`src/post/eventLink.ts`、`src/{App,main}.tsx`、`src/user/navigation.tsx`、`src/post/{quote,reply,comment}.ts`、`src/nostr/{repository,lookup,client}.ts`、上記テスト、READMEと関連記録。

公開リレーへの投稿、実アカウントへの署名要求、実Zap請求書発行・送金は行わない。実iPhone Safari／PWAと本番ドメインでの確認は未実施。既存の未コミット変更を保持し、commit／pushは行わない。

最終検証：`npm test`は673件成功（失敗0）、`npm run build`と`git diff --check`は成功。通常／こたつ×1280px／320pxのUI試験で、直接neventアクセス・noteのリロード、6/16/7/1111/1068のカード、URL・未発見・通信失敗・未対応kind、設定往復、back/forward、長文のスクロール、ホームの不変、非同期取得後と同じイベント再訪時のReaction可視取得、ゲスト結果表示・模擬ログイン後の投票を確認した。大きなチャンク・静的／動的import混在の既存ビルド警告は残る。

## 本文naddrプレビューの起動時回復（2026-12-06）

ログイン・readリレー復元と単独ページの本文取得は非同期に進む。接続先変更で中断した座標プレビューは共有Repositoryのネットワーク世代通知に従って再開し、Referenceモーダルで取得した検証済み座標キャッシュも終了後のプレビューへ反映する。通常の通信失敗を無条件にリトライすることはない。note/neventの固定版とnaddrの取得可能な最新版の区別は維持する。詳細な原因・対照試験・通信上限・未確認事項は[Reference記録](references.md#単独ページ起動時のnaddr取得中断とキャッシュ反映2026-12-06)を参照。/naddr単独ページやkind:30078固有UIは追加しない。

## 座標参照の部分応答（2026-12-06）

閲覧用naddrは全EOSE、CLOSED等によるストリーム終了、既存8秒期限で受付を終了し、その時点までの検証済み候補から最新を採用する。一部未応答でも有効候補があれば成功し、全EOSEとは内部の取得証拠で区別する。最初のEVENTだけで終了せず、ID固定のnote/neventや更新前の厳密な確認は変更しない。期限には接続・rx-nostrの購読枠待ちを含むため、候補が一件も届かない状況は失敗し得る。詳細な診断項目、部分応答キャッシュ、ローカル通信試験と公開環境での未確認事項は[Reference記録](references.md)を参照。

## 認証復元と座標参照の開始（2026-12-07）

親のID取得は先行する。本文のnaddrはmainの共有準備状態を通じ、認証復元・read設定確定後に自動/手動とも開始する。未ログイン・復元失敗はゲストとして確定し、未キャッシュNIP-65だけ既存の設定照会終了を待つ。全接続・TL・プロフィールを待たず、取得開始後の8秒と既存予算を維持する。準備中は読み込み表示、離脱・キャンセルでは未実行のREQを開始しない。9件以上のread集合でも直近の有効応答元が再接続中に単なる配列順で8件上限の外へ落ちないようにした。具体的な実ログとの照合、対照試験、断定できない事項、JSON診断の項目は[Reference記録](references.md)末尾を参照。

## naddr単独ページ（2026-12-07）

`/naddr1…`を既存ルーターとEventPageへ追加した。`eventRoute`は既存decodeAddressReferenceで必須TLV・UTF-8・座標kind・公開鍵・identifier・安全なヒントを検証し、pageReferenceから共有Repository.getPageへ渡す。Addressableはkinds/authors/#d、通常Replaceableはkinds/authorsで有限取得する。通常Replaceableのidentifierは空文字だけを認める。取得可能な有効候補のcreated_at降順・同値ID辞書順昇順で選ぶ既存処理を使用し、全ネットワークの最新版を保証しない。解決後もURLはnaddrのまま。表示・操作は解決した署名済み原本の実IDを使い、記事は既存Markdown、未知kindは既存未対応カードを利用する。

認証復元/read設定確定の共有準備状態、ゲスト/失敗フォールバック、8秒・8リレー・部分応答・検証・60秒座標キャッシュ・共有LRU・in-flight共有は変更しない。本文参照とページは同じ座標キーで共有する。ネットワーク世代の通知で中断時の取得を再開し、通常の失敗は明示再試行のみ。ページ離脱でconsumerを解除する。常時更新・専用CSS・独立プール・永続キャッシュは追加しない。

ルーターは同じ座標への移動を重複履歴にせず、固定IDと座標を別の参照として扱う。既存の戻る/進む、位置Map、設定往復、ホームの保持を利用する。kindバッジは引き続き実ID+kindのneventをコピーする。Workersのsingle-page-application設定は既に全パスを処理するため変更しない。本番配信・iPhone実機での最終確認は別途必要。

追加回帰: tests/naddr-event-page.test.ts（生成/不正座標/TLV上限、ルート、準備待ち、本文との共有、未対応原本、キャンセル、失敗後再試行）。既存naddr-startup.htmlにaddress・articleパラメーターを追加し、実App/認証復元/PostCardと署名済みローカルリレーで直接ページ・メニュー4項目・Clipboard失敗/再試行・同一座標移動の履歴を確認する。

検証結果（2026-12-07）：`npm test` 804件成功、`npm run build`成功、`git diff --check`成功。既存の大きなchunk/静的・動的import混在警告は残る。実App＋署名済みローカル模擬リレーでnaddr直接ページ・再読み込み、ログイン/ゲスト/認証失敗、30023記事/30078未対応、320/375/1280px、通常/こたつ、4項目のコピー失敗再試行・成功通知・同一座標移動を確認した。既存nevent起動の座標取得試験はpreview1回・起動中破棄0回。既存5画面メニュー試験（320pxこたつ）も成功。ローカルViteでroot/note/nevent/naddrのHTTP 200・同じHTMLを確認。これらは模擬環境の結果であり、公開リレーの最新版保証・本番Cloudflare・iPhone Safari実機の確認ではない。公開イベント投稿/実Signer/デプロイは実施しない。

## バッジ授与

kind:8 は[授与カード](badges.md)の拡大表示を使う。本人宛てで確認済みなら保留中でも受け取れる。

[kind:8 の授与](badges.md) は他人宛ても閲覧可能。未ログイン時は通常色で、本人用操作は表示しない。

[記事](articles.md) の note／nevent は固定版、naddr は最新版として操作する。表示済みの版を返信とリアクションの e に使う。
