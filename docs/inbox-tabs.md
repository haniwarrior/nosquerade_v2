# 返信・メンションの独立フィルタと自分宛てタブ（2026-11-19）

## 判定と設定

既存のReplyRelation／replyTarget／referenceMatchesによる直接親確認と、MentionバッジのmentionTargetsを再利用する。NIP-10の通知pやNIP-22のルートPを直接親の著者と推測しない。本文の有効なnostr:npub／nostr:nprofile、裸npub、旧#[index]のp参照は明示的Mentionで、pタグ単独は対象外。イベント原本・署名・送信形式は変更しない。

ホームでは返信とMentionを独立して判定し、どちらかに一致すれば表示する。複数Mentionは1人でも一致すればよい。どちらでもない既存投稿は従来どおり。各scopeはall／following／own／none、初期all。followingは投稿者と、直接親またはいずれかのMention先がフォロー中（または本人）であることを求める。フォロー外の投稿者については、その種類のincludeOwnがONかつ本人宛ての場合だけ採用する。

自分宛てタブは本人への検証済み直接返信または明示的Mentionに限定する。ホームscopeは無視し、返信・MentionそれぞれのincludeOwnだけを適用する。OFFでもフォロー中と取得済み本人の投稿は対象。両方に該当すればここでもOR。IDで重複排除する。

- 返信：既存 `nosquerade:reply-filter:<pubkey>` のscope／includeOwnと既存初期値をそのまま利用。
- Mention：独立した `nosquerade:mention-filter:<pubkey>` に同じ形式、初期all／true。
- 設定トップに独立した4択と「自分宛ての返信をすべて表示」「自分宛てのメンションをすべて表示」を配置。scope noneでもチェックは操作可能。
- Preferences保存に失敗した場合は設定値を更新せず既存方式のエラーを表示。アカウント切替は既存Controllerの設定読み込みとresetを利用する。

## 取得・検証・上限

既存 `replyInbox.ts` の任意購読を拡張し、現在のreadリレー、共通rx-nostr接続、NIP-11の購読計画をそのまま使う。返信かMentionのincludeOwnがONならscopeによらず有効にする。両方OFFならフォロー購読で得られるものだけを対象とする。

```json
{"kinds":[1,1111],"#p":["<ログイン公開鍵>"],"limit":20}
```

既存と同じリレーごとの有限履歴20件とライブ受信で、タブごとの購読・全件ページング・ポーリングは追加しない。tab切替やscope変更によるREQ再発行はない。接続・アカウント・readリレー・authors／購読計画や、両includeOwnを合わせた有効状態の変化時のみ既存方式で更新する。NIP-11の枠不足なら任意購読を省略し、ホームへ大量の警告を出さない。

受信は既存のID・署名・時刻・サイズ・期限検証を通し、#pだけでは採用しない。親不明の直接返信は既存ReplyResolverの共有EventRepositoryで照合する。1並列、待機16ID、60秒に20開始、同じIDの再試行間隔60秒・試行記録128IDを維持。未確認候補は32件／512KiB。親証拠は50件／512KiB。明示的Mentionは本文の共通解析で確認でき、名前取得は判定に不要。

通常ホームの履歴100件と既存表示・保留予算は削減しない。フォロー外の自分宛ては既存の各20件／512KiB枠内。自分宛て専用のメモリ枠は表示100件／2MiB、保留100件／2MiBで、新しいイベント原本コピーではなく同じ検証済みイベントの参照を保持する。上限を超えれば新しい順を優先する。別の無制限キャッシュや取得キューは作らない。

## 表示・保留・位置復元

Appの既存ホーム領域を切り替え、☷（アクセシブルネーム「タイムライン」）／@（「自分宛て」）をログイン中ホームにだけ表示する。設定・ユーザーページ・ログアウト状態には表示しない。通常／こたつの共通色・影・角丸を利用し、safe-areaと既存ComposerのvisualViewport観測値を共有する。

既存のAppスクロールリスナーで8pxより下ならopacity .35、先頭なら1。停止タイマーはなく半透明でも操作可能。reduced-motion時は遷移を停止。🖋️は既存の下部中央位置とフォーム可視割合によるフェードを維持し、タブ分の56pxだけ上へ空ける。本文末尾にもタブとsafe-areaの余白を確保する。

各タブに表示・新着保留・上端状態を持ち、非表示タブへの新着は保留する。初回の自分宛て切替では受信済み保留を表示し先頭から開始する。以後は新着ボタンまたはそのタブの先頭到達時に反映する。片方の新着を他方の閲覧中に挿入しない。

切替前の投稿ID・画面上top・scrollYをタブ別に記録し、既存captureReplyAnchor／restoreReplyAnchorから本文測定後の一度だけの復元を使う。新しいスクロールコンテナや毎スクロールのカード測定は追加しない。高速切替時の古い復元cleanupは、選択中タブが一致する場合だけpauseを解除する。モーダルのbody固定と既存フォーカス復元は変更しない。

## 保存と制約

DBのversion・schema・通常ホーム100件／4MiB・3アカウントの既存上限は維持する。フォロー外の明示的本人Mentionも既存枠内で署名等を検証して保存・復元する。通常ホームの永続アンカーを自分宛ての位置で上書きしない。

自分宛て専用一覧全体とタブごとの位置はセッション内のメモリ保持で、専用IndexedDBは追加しない。リロード後は通常ホームの検証済みキャッシュと親証拠、および有限#p取得から再構成するため、専用一覧の全件・位置の永続復元は保証しない。アカウント切替・ログアウトでは専用一覧と位置を破棄する。

#pのないフォロー外の裸npub Mentionや直接返信は追加購読で発見できない。readリレーの保存状況、履歴20件、購読枠、親の取得・証拠上限による未発見／未確認もある。推測で自分宛て扱いにせず、完全な通知一覧を保証しない。外部スコープCommentなど既存の通常カード対象外を広げない。

## 関連ファイルと検証

- 判定：`replyFilter/data.ts`、親照合：`replyFilter/resolver.ts`、取得：`nostr/replyInbox.ts`／`client.ts`。
- 設定：`account/preferences.ts`、`compose/controller.ts`、`components/RepostSettings.tsx`、同期：`main.tsx`。
- 保持・投影：`timeline/store.ts`、保存：`persistence/data.ts`／`scroll.ts`。
- UI：`App.tsx`、`styles/feed-tabs.css`／`composer.css`、既存viewport観測：`compose/floating.ts`。
- `tests/mention-inbox.test.ts`：署名済み1／1111、scopeの直積・OR・複数Mention・pのみ除外、保持上限、独立Preferences、既存DB形式の復元。
- `tests/reply-filter-network.test.ts`：ローカルリレーで#pの明示的Mention受信、scope noneでも自分宛て対象、REQ重複なし・同一接続・解除・NIP-11制約。
- `tests/timeline-scroll.test.ts`：自分宛ての位置でホーム永続アンカーを上書きしない。
- `tests/inbox-tabs-ui.html`：通信しない実Appのブラウザーテスト。タブ選択・独立設定・新着保留・実カード矩形による両タブ位置復元・設定往復・🖋️との非重複・ログアウト・横はみ出しを確認。`?kotatsu`で暖色テーマ。

ブラウザーUIは1280px／320px、通常／こたつの4組合せでPASS。既存返信UIも1280px／320pxで詳細維持・設定往復・ユーザーページ除外・位置復元・通信ゼロを確認した。`npm test`は616件成功、`npm run build`成功、`git diff --check`成功。ビルドには既存のチャンクサイズとZapモジュールの静的／動的import併用の警告が残る。合成されたローカルイベントによる検証であり、iPhone Safari実機のsafe-area、ソフトキーボード、タッチ・慣性スクロールは未確認。公開リレーへの投稿・署名要求・送金は行わない。


## 2026-11-19：キーボード時の非表示と磨りガラス

タブがキーボードの上へ追従して残っていたため、既存observeComposerのvisualViewport／resize監視・rAF測定を共用して表示状態も更新する。タブ専用のviewport／scroll監視やタイマーは追加しない。focusin／focusoutも同じ測定へまとめ、解除時にリスナーとrootの一時状態を消す。

編集可能なtextarea／テキスト系input／contenteditableへのフォーカスがあり、scaleがほぼ1で、現在のlayout viewportとvisual viewportの高さ差がmax(150px, layout高さの20%)を超える場合にキーボード表示と推定する。フォーカスだけ・小さなブラウザーUI伸縮・通常リサイズ／回転・ピンチズームを根拠に非表示にはしない。過去の画面高さを固定の基準として残さないため、回転前の高さと混同しない。閉じた後も入力欄にフォーカスが残るケースでは、高さの回復で再表示する。

rootのdata-home-keyboardでタブ全体をvisibility:hidden／pointer-events:noneとし、タップ・Tab移動・アクセシビリティツリーから除外する。DOMの削除、タブ変更、スクロール操作、下書き変更は行わず、下部余白も維持する。モーダルのスクロール所有権は変更しない。

🖋️の既存背景・6px blur・影を共通floating-glassトークンへ移し、同じ質感をタブへ適用した。選択タブだけ既存secondary色を薄く混ぜ、角丸・サイズ・配置を維持する。8px以下は通常不透明度、8px超は従来の.35、既存の自然なフェードとreduced-motion対応を維持。

ソフトキーボード検出はviewportによる推定で、両viewportが同じ高さへ縮むブラウザーや画面を覆わないフローティングキーボードは検出できない。iOS Safari／PWAの実機、キーボード中の回転や閉じるアニメーション、外部キーボードとの切替は要実機確認。ブラウザーテストは偽のvisualViewportイベントで表示・操作抑止・閉じた後の復帰・ブラウザーUI／ズームの除外・下書き／選択／scrollYの維持を検証するもので、実機確認の代替ではない。

今回の検証：`npm test` 617件成功、`npm run build`成功（既存のチャンク／import警告のみ）、`git diff --check`成功。1280px／320px×通常／こたつでブラウザーUIテストPASS。既存の新着保留・タブ別アンカー復元・設定往復・ログアウトと合わせて検証した。iPhone実機は未確認。


## 2026-11-20：選択タブ別の新着バナー

件数は既存のホームvisiblePendingCount／自分宛てinboxPendingCountを選択タブで切り替え、両タブの表記を「新着 n件を表示」へ統一した（ホームだけの「以上」を削除）。自分宛ての追加バッファは従来どおりkind:1／1111の直接返信・明示的Mentionのみ、同じIDは1件でkind:7は含まない。

ホーム先頭から@へ切り替えた場合、ホームのatTop=trueが残るため、非表示のホームへ新着が即挿入され保留が消えるケースを署名済みイベントの回帰テストで再現した。receiveの既存保留条件に「ホームが非選択」を加え、非表示タブの新着も保留する。既存のrevealPendingは選択タブのバッファだけを反映し、もう一方の保留を維持する。初回訪問や選択中タブの先頭到達時の既存反映は維持。新しい取得・購読・タイマーは追加せず、磨りガラスCSSとアンカー復元も変更しない。

`mention-inbox.test.ts`にホーム先頭を離れたケース、kind:7除外、返信＋Mention重複、フィルタ後件数、両方向の反映独立性を追加。ブラウザーUIでも通常投稿・Reaction・返信＋Mentionの新着を混在させ、@は1件／ホームは3件、各バナー操作がもう一方の保留へ影響しないことを確認する。

今回の検証結果：`npm test` 619件成功、`npm run build`成功（既存のチャンクサイズ／import警告あり）、`git diff --check`成功。1280px通常テーマ／320pxこたつテーマの実App UIテストPASS。iPhone実機は未確認。
