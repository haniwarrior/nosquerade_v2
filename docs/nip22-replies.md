# NIP-22返信（kind:1111）

## 対応範囲・仕様確認

2026-11-04に [NIP-22](https://github.com/nostr-protocol/nips/blob/master/22.md)、[NIP-10](https://github.com/nostr-protocol/nips/blob/master/10.md)、[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md) の現行仕様を確認。kind:1起点の返信スレッドだけを扱う。NIP-22では大文字タグが起点、小文字タグが直接親。kind:1への既存NIP-10返信と、kind:1→kind:1→kind:1111→kind:1111／kind:1→kind:1111→kind:1111の混在を扱う。

kind:30023・ファイル・動画・URLなどへのComment、A/I/a/iによる別スコープ、起点不明のコメントは表示・送信しない。NIP-22の全用途への対応ではない。

## 受信と参照の検証

- kind:1は従来のNIP-10解析をそのまま使用。解析とルート抽出の実装は `src/post/nip10.ts` へ移し、従来の `replyTarget`／`threadRoot` 公開関数は維持。
- kind:1111は `src/post/comment.ts` で E/K/P/e/k がそれぞれ1件、K=1、k=1または1111、有効なID・著者、pタグを検査。E[3]があればPと一致。e[3]があればその著者のpタグが必要。e[3]がない場合はpの著者が1人のときだけ採用する。複数pはMentionとして許容するが同じ公開鍵の重複pは不採用。
- 欠落・重複・矛盾・自己参照は不採用。E=eの直接返信では親と起点の著者も一致させる。親が1111ならE=eは拒否。不正なヒントは除去し、本文やイベントのtagsは変更しない。
- タイムラインでは現在のフォロー著者とkindを配送時にも検査。既存のrx-nostr verifierでサイズ・ID/ハッシュ・署名・created_atを検証し、有効期限も検査する。
- **受信時には親・起点を一括取得しない。** 未保持の参照について保証できるのはタグ上の宣言が対応範囲内で整合していること。保持済み親・起点と矛盾すれば除外し、後から親を取得した場合も既存ストアの再検査を行う。
- 直接親の参照は `EventReference` に expectedKind／expectedAuthor／threadRoot として正規化。詳細取得は親のID・kind・著者と照合し、親1111の起点一致／親1のNIP-10起点一致も検査。宣言と異なる親は詳細モーダルに採用しない。実在しない親・起点を生成しない。
- 任意のpタグでは自分宛返信にしない。NIP-22の直接親著者と一致した場合だけ直接返信として強調する。本文のMentionは別条件で、既存と同じオレンジ系ヘッダーを使う。

## 通信・表示・保存上限

フォロー投稿のREQを `kinds:[1,6,1111]` に拡張。接続先は現在のreadリレー、authorsはフォロー集合。NIP-11のサイズ・購読数制限と最大32分割を維持し、全分割の履歴limit合計は各リレー100。1111専用REQ／追加100件枠は作らない。Reactionの既存kind:7受信枠（各リレー最大100候補）は変更せず、種類を合わせた表示用履歴は従来どおり最新100。表示200件、保留200件、それぞれ4MiB、既知ID2000件は維持する。

親の取得は既存rxプール・保持中/保留中イベント・共有LRU（50件／2MiB）を使用。ID指定limit:1、kindは親に合わせて1または1111。8秒タイムアウト・EOSE・CLOSED・キャンセルで解除する。背景取得は1並列／待機32、個別詳細は1件の既存枠、安全な一時ヒント先は既存最大8の共通予算。アカウント変更・ログアウトでは既存の取得中止とキャッシュクリアを使用する。同じ取得を共有しても、各利用者ごとに期待著者・起点を照合する。

IndexedDBは生イベントを保存する既存version:1のまま対応でき、スキーマ変更・既存データ削除は不要。復元時に署名・ID・期限・著者・NIP-22対応範囲・保持済み親との整合を再検査する。保存100件／アカウント4MiB／最大3アカウントは維持。

ユーザーページも同じ投稿REQに1111を含め、表示は30件単位。非対応Commentを表示候補から除外しても、生の取得件数を使って履歴境界の完了を判断する。既存のinclusive until・重複排除・最大960の同秒重なり取得・最大8リレーのNIP-65探索・メモリキャッシュ（8ユーザー／各300件／合計4MiB／15分）を維持する。

## 設定と送信

設定トップに「kind:1111で返信」を追加。初期OFF、公開鍵別localStorage `nosquerade:reply-kind1111:<pubkey>`、booleanのみ復元。スイッチの共通デザイン・影除外・aria-checkedを利用し、指定の注釈を表示する。

| 返信先 | OFF | ON |
|---|---|---|
| kind:1 | kind:1（従来NIP-10） | kind:1111 |
| kind:1111 | kind:1111 | kind:1111 |

1111生成は `src/compose/comment.ts` で E/K/P と直接親e/k/pを構築。kind:1起点への直接返信では起点=親。NIP-10スレッドの親は既存のルートタグから起点を選び、共有の有限取得で実イベントのID・kind・著者・署名・期限と非返信であることを確認する。1111の親は有効な起点宣言を引き継ぎ、起点実イベントも同様に確認する。起点照会は最大1IDで、親チェーンの再帰探索はしない。曖昧なルート・見つからない起点では署名せず、エラーと下書きを保持する。取得済みならキャッシュで完結する。

ヒントは既存検証を通した値だけを使い、不明なら空文字。親pと本文中の明示的なユーザーMentionのpを区別し、親のtagsを丸ごとコピーしない。添付imetaは既存生成を継続。本文の絵文字・URL・メディア・名前置換・折りたたみは共通PostBodyを使い、元contentは不変。こたつモードON時のAAはkind:1とkind:1111に同じ行単位の処理を適用する。kind:6本体には適用せず、内側プレビューは表示する元イベントのkindに従う。

**clientタグはkind:1111にも対応。** 設定「投稿にクライアント名を付ける」がONならkind:1と1111の新規署名前に同じnosqueradeタグを1件付け、OFFなら付けない。署名済み再送では設定変更後も元イベントを再利用する。受信はkind:1/6/1111の外側カード・詳細・ユーザーページで共通のvia表示・有限なkind:31990解決とキャッシュを使う。kind:6/7送信と内側プレビューの範囲は変更しない。

ComposerControllerの既存署名・公開経路を利用。新規送信開始時に返信設定を固定し、拡張の返したkind・タグ・本文・日時・署名・IDを照合。現在のwriteリレーの肯定的OKが1件以上で成功。全失敗・署名拒否では下書きと対象を保持。署名済み再試行は設定ON/OFF後も同じkind・署名・IDを再利用し、二重送信を防止する。アカウントや接続設定の変更では既存の世代管理で古い応答を無効にする。Blossom処理は変更しない。

## UIと既存操作

専用デザイン・モーダルは増やさず、PostCardと既存の単一詳細モーダルを使用。Reply/Mention、フッター、通常/暖色テーマ、長文省略、詳細本文だけのスクロール、履歴32件・循環防止・フォーカスとスクロール復元を維持。

kind:1111に対しては返信を有効化。**kind:1111を対象とするQuote・Repost・Reaction送信は今回追加せず、該当フッターボタンは無効。** それぞれの既存kind:1送信・通知・表示・独立バッジは維持する。投稿者情報は従来どおり本文カードに直接表示せず、既存の🎭操作を維持する。

## 変更ファイル

- 解析・表示：`src/post/comment.ts`（追加）、`src/post/nip10.ts`（NIP-10を分離）、`src/post/reply.ts`、`src/post/mention.ts`、`src/post/presentation.ts`
- 返信生成・設定：`src/compose/comment.ts`（追加）、`src/compose/target.ts`、`src/compose/resolve.ts`、`src/compose/controller.ts`、`src/account/preferences.ts`、`src/components/RepostSettings.tsx`
- UI接続：`src/App.tsx`、`src/main.tsx`、`src/components/PostFooter.tsx`、`src/detail/controller.ts`
- 通信・参照：`src/nostr/timelinePlan.ts`、`src/nostr/timelineSubscription.ts`、`src/nostr/lookup.ts`、`src/nostr/repository.ts`、`src/nostr/previewQueue.ts`、`src/nostr/publish.ts`
- 保持・復元：`src/timeline/store.ts`、`src/persistence/data.ts`、`src/user/pageQuery.ts`、`src/user/pageCache.ts`
- テスト：`tests/nip22.test.ts`、`tests/nip22-publishing.test.ts`、`tests/nip22-network.test.ts`、`tests/nip22-ui{,-narrow}.html`、`tests/nip22-ui.tsx`を追加。既存client/follow-timeline/reaction-network/repost-networkテストのREQ期待値を更新。

## 検証と制約

- `npm test`：348件成功（既存326＋追加22）。署名済み模擬イベント、ローカルWebSocket、fake-indexeddbを使用。
- `npm run build`：成功。既存同様の500kB超チャンク警告あり。
- `git diff --check`：成功。
- Safariの `/tests/nip22-ui.html?run=1`（1025px）と `/tests/nip22-ui-narrow.html`（320px iframe）でPASSを確認。通常テーマで設定・返信・詳細操作、こたつテーマのカード/バッジ外観を確認。固定ヘッダー/フッターと本文の実スクロール、遡り/戻ると本文位置、詳細からのオーバーレイ、下書き、設定OFFでも1111親への模擬送信、ONでkind1親への模擬送信、キャッシュ追加取得ゼロ・横はみ出しなしを検証。
- iPhone Safari実機と実際の拡張・外部リレーでの相互運用は未確認。公開リレーへのテスト投稿は行っていない。
- 未取得参照の実在・実際の起点は受信タグだけでは保証できない。追加通信を抑えるため、保持済み/操作時の検証を使う。対応外のスコープ、複数候補で親著者を決められないComment、起点不明のNIP-10返信は扱わない。起点取得に失敗すれば1111送信を中止し、勝手にkind:1へフォールバックしない。

## 追補：こたつAAの適用修正

PostBodyのkind:1限定条件をkind:1／1111共通へ変更し、上記AA方針を訂正。定数・行分割・選択処理は共通のまま、空白行を除きURL行も装飾する。kind:6本体・内側プレビュー・イベント内容・署名・送信経路は変更しない。回帰テストを追加し全351件成功、ビルド・差分チェック成功。SafariのPC/320px用検証にもAAのON/OFF確認を追加。詳細は [kotatsu-mode.md](kotatsu-mode.md) を参照。

## 追補：clientタグの送受信

kind:1111除外を撤廃。送信は共通postClientTags、受信は共通clientTag／ClientAttributionを利用する。設定ON/OFF・署名済み再送の不変性、kind:1/6/1111表示・共有descriptor取得とキャッシュの回帰テストを追加し、全360件・ビルド・差分チェック成功。新しい購読方式や予算は追加せず、既存の表示範囲による遅延取得を維持。詳細はclientタグの送信・表示記録を参照。

## 返信表示フィルタ

NIP-22の直接親を既存referenceMatchesで照合し、NIP-10と共通のホーム表示条件を適用します。P/pや任意Mentionから親著者を推測せず、追加の自分宛受信は実親が本人と確認できたものだけ採用します。NIP-22のkind:1起点制限・詳細遡り・送信・clientタグ・AAは変更しません。詳細は [reply-filter.md](reply-filter.md) を参照してください。

## 外部CommentのQuote／Reference表示（2026-11-14）

通常TL・ユーザーページ一覧・返信生成の`commentThread`／`supportedComment`／`supportedPost`の対応範囲は維持する。一方、明示的な引用・参照先は`displayableComment`と新しい`commentDisplay.ts`のスコープ構造検証を通して表示できるようにした。`EventReference.purpose='display'`はQuote／Referenceの有限取得にだけ付与し、通常の取得・返信経路には使用しない。threadRoot付き参照は従来の返信起点検査を必ず使う。

追加の表示対象は、NIP-73の小文字ハッシュタグ（K/k=`#`）、HTTP/HTTPS URL（K/k=`web`、認証情報・fragmentなし）、構造を検証できるイベントID／addressスコープ。大文字・小文字スコープとK/kの一意性、必要な著者、ID・kind・addressの整合、同一起点への直接Commentまたはkind:1111の親を検査する。その他のNIP-73識別子（podcast/ISBN等）は今回対象外で、安全に拒否する。外部リソース自体の存在・内容は取得検証しない。

表示できても投稿操作は拡張しない。外部CommentのReplyはフッターで無効、Quote／Repostも既存のkind制限に従う。Reactionは既存の対象kind判定、Zapは既存supportedComment判定を維持。🎭や本文リンク、プロフィール参照は通常の表示操作を利用する。返信スレッドとしての親たどりを新たに作らず、外部スコープをフォローTLやユーザーページ一覧へ挿入しない。送信・Zapロジックは変更していない。

Repositoryの共通LRUには検証済み表示用イベントを保存するが、通常peekでは外部Commentを返さない。キャッシュ／同時取得の共有後も利用者ごとにkind・著者・用途・threadRootを検査し、表示経路から通常経路へ適用範囲が漏れないようにする。署名・ID・サイズ・日時・期限の既存検査も維持する。
