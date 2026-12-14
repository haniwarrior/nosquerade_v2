# Repost送信・ブロードキャスト・ファイル選択キャンセル（2026-10-27）

2026-11-15更新：kind:7自身への4操作と参照表示を追加しました。以下には初期実装の記録も含みます。現在の対象範囲・制約は[kind:7操作の開発記録](reaction-event-actions.md)を参照してください。

現在はUnicodeリアクションの送信・変更・公開鍵別復元に対応しています。以下の記録の当時の未実装事項は[Reaction送信・復元](reaction-publishing.md)で更新しています。Reactionバッジは`♡ Reaction`、🖋️は下部中央、投稿オーバーレイ終了時には本文を残して対象モードを解除します。

## 生成と操作対象

タイムラインのkind:1／kind:6と詳細モーダルのRepostフッターをbuttonに変更。1回の操作で処理を開始し、専用入力フォーム・確認画面・成功通知は追加しない。Likeは表示専用のまま、内側プレビューにフッターを追加しない。

`resolveComposeTarget`をReply／Quoteと共有し、kind:6では元kind:1のみを対象とする。既存リポジトリの検証済み埋め込み、保持イベント、共有LRU、ID指定検索を再利用する。ID・署名・kind・期限の検証に失敗した場合は送信しない。取得用の新しい常時購読はない。

[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)のeタグとそのリレーURLはMUST、著者pタグと通常投稿の署名済みJSON埋め込みは推奨。`repostPayload`はe（元ID、安全なhint）とp（元著者）を作り、設定「kind:6のcontentを空にする」がON（初期値）なら `content: ""`、OFFなら署名済み元kind:1全体をJSON文字列化して格納する。kind:6カードからの再リポストにも適用し、kind:16には適用しない。設定は切替時にlocalStorageの `nosquerade:empty-repost-content:<hex pubkey>` へbooleanで自動保存する。未保存・不正値はON。ブロードキャストとは独立し、空でも元投稿を再送できる（保護時を除く）。受信元を保持するeventSourceを優先し、不明なら既存参照のsafeRelayHintで検証したヒントを使用。URL不明なら空や架空URLで補わずエラーにする。対象イベントは改変しない。

[NIP-70](https://github.com/nostr-protocol/nips/blob/master/70.md)では保護イベントの埋め込みは禁止（MUST NOT）。要素が1つだけの`["-"]`を保護タグと判定する。`["-", "anything"]`は仕様上の保護タグとみなさない。保護元へのkind:6は送信可能だがcontentは空、元イベントのブロードキャストは設定にかかわらず行わない。省略の通知は出さず、設定値も変えない。

[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)の署名対象フィールドと署名結果を照合し、既存のID・署名検証を行う。[NIP-10](https://github.com/nostr-protocol/nips/blob/master/10.md)の返信タグは変更しない。[NIP-25](https://github.com/nostr-protocol/nips/blob/master/25.md)の今後の送信にも対象解決を共用できるが、今回Reaction送信は追加しない。[NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md)の新しい探索や送信先拡張は行わず、現在のwrite設定だけを使う。

## 設定と送信順序

設定トップの「リポストと同時にブロードキャストする」はbutton＋role=switch／aria-checkedのスライドスイッチ。オフはつまみ左・グレー、オンは右・紫。TabとSpace／Enterで操作でき、既存の入力方法別フォーカス制御を使う。動きを減らす設定ではアニメーションを省略する。

初期値はオフ。`nosquerade:repost-broadcast:<hex pubkey>`にbooleanを独立保存し、既存の画像・リレー設定キーを変更しない。切替時は保存を先に行い、例外時はUIの値を変更せず保存エラーを表示する。ログアウトはオフ、別アカウントではそのアカウントの保存値を復元する。

操作開始時のアカウント・write先・content設定・ブロードキャスト設定をスナップショットにする。kind:6をNIP-07で署名し、既存のrx-nostr送信機構でwriteリレーだけに送る。1件以上の肯定OKで成功、全失敗はエラー。同じアカウント・対象・content・タグの明示的再試行は署名済みkind:6を再利用する。設定変更でcontentが変われば新たに署名する。別対象・アカウント・write設定変更時には再利用しない。

ブロードキャストがオンなら、kind:6成功後にのみ、元kind:1を同じwrite先へ元のID/pubkey/created_at/kind/tags/content/sigのまま送る。元イベントにNIP-07の再署名をしない。補助送信の拒否・例外・タイムアウトはリポスト成功を取り消さず、UI警告・通常コンソール出力もない。テスト・診断から`lastBroadcastResult`を参照できる。両送信とも既存の8秒・肯定OK判定・一時接続解放を使用し、再試行ループ・タイムライン再購読・人工的挿入を行わない。

Controllerのbusy／signing状態を通常投稿・アップロードと共有し、送信中は同一／別対象の二重操作を防ぐ。該当Repostボタンに控えめな「…」とaria-busyを表示する。アカウントやwrite設定変更・ページ終了は既存AbortSignalと世代判定で古い取得・署名・送信結果を破棄する。リポスト成功は編集中の本文・返信／引用対象・添付・通常投稿完了回数を変更しない。フッター購読は送信関連状態だけを比較し、本文入力だけで全カードのフッターを再描画しない。

## ファイル選択キャンセルの実測と修正

SafariのOSファイル選択を実際に開いて調査した。

1. キャンセルボタンから発生したinputの`cancel`がReactの親dialogのonCancelへ伝播し、以前は返信／引用対象解除や通常フォーム終了として処理されていた。
2. OSピッカーをEscapeで閉じる場合には、inputだけでなく背後のdialog自身にも`cancel`が届くことを確認した。発生元の判定だけでは通常フォームが閉じてしまった。

修正は2段階：dialog自身のcancelだけを終了候補とし、さらにFilePickerGuardをファイル選択開始直前に有効にする。選択中に背後へ届いたEscape／cancel／背景clickではモード解除や終了をしない。inputのcancel／changeで次の描画フレームにガードを解除し、終了時の同一イベント列を吸収する。例外・アンマウントでも解放し、古い選択の解除予約が次の選択に干渉しない。グローバルな無条件Escape停止、長い固定待機、blurだけでの終了判定は追加しない。

通常利用のEscape二段階、×、背景クリック、フォーカス復元・スクロール・詳細履歴は維持。空の選択では既存uploadFilesが何もせず戻るため、新しいアップロードや署名要求・エラーを発生させない。

## 変更ファイル

- `src/compose/repost.ts`：NIP-18生成／NIP-70判定
- `src/compose/controller.ts`：リポスト状態、署名再利用、補助送信、設定保持
- `src/compose/repostContext.ts`、`src/App.tsx`：共通操作入口と既存対象取得の連携
- `src/components/PostFooter.tsx`：Repost操作／送信中／失敗表示
- `src/nostr/publish.ts`：既存送信機構でkind:6を許可、期限切れを除外
- `src/account/preferences.ts`：独立した公開鍵別設定
- `src/components/RepostSettings.tsx`、`AccountPanel.tsx`、`src/styles/account.css`：設定スイッチ
- `src/compose/filePicker.ts`、`src/components/Composer.tsx`：OSピッカー中だけのガード
- `tests/repost-publishing.test.ts`、`tests/file-picker.test.ts`：生成・保護・キャッシュ・競合・保存・キャンセル帰還の回帰テスト
- `tests/publish-network.test.ts`：実ローカルWebSocketで送信順序・write限定・接続／REQ数を検証
- `tests/repost-publish-ui.html`／`.tsx`：外部送信しない模擬署名・送信・アップロードのSafari検証用ページ
- README、本記録および既存の関連記録への現行仕様案内

## 検証・未確認事項

Safari 1017pxと320×500相当でスイッチ保存／ポインター枠抑止・キーボード枠、Repost二重操作抑止と元イベント送信、inline／overlay選択、詳細の重なり・スクロール保持、本文・対象の維持を模擬UIで検証。

OSピッカーも実操作し、キャンセルボタン・Escapeの双方でフォームと返信対象が残ること、通常モードでも閉じないこと、ピッカー終了後のEscapeは本来の解除／終了に戻ることを確認。320pxでも実ピッカーをキャンセルして対象維持を確認した。ローカルの既存テスト動画media-video.mp4をOSピッカーで正常選択し、模擬Blossom経由のURL追記と返信モード維持も確認。実Blossomへはアップロードしていない。

公開リレーへの自動投稿・元イベントの無断再配信は行っていない。実NIP-07拡張・実リレーでのリポスト／ブロードキャスト、他クライアントでの受信、実iOS／AndroidおよびSafari以外のOSピッカー挙動は未確認。cancelイベント非対応の旧ブラウザーは対象外。ヒント不明、サイズ上限超過、元投稿が取れない場合は安全に失敗する。ブロードキャスト失敗時の自動再試行はしない。

最終確認：`npm test` 173件成功、`npm run build`成功、`git diff --check`成功（2026-10-27）。

## Generic Repost送信（2026-11-14）

kind:1→6は維持し、通常対応済み1111→16（e/p/k、署名済み元イベントJSON）を共通処理へ追加。外部Commentとその他kindは送信しない。保護元イベントは空content・非broadcast、署名済み再送の比較にはkindも含める。詳細は [generic-reposts.md](generic-reposts.md)。

## kind:30023記事の追加対応

kind16の記事も対象。a座標の最新版参照とe＋完全JSONの固定版参照を分離し、再リポスト・詳細フッターでも方式を保持する。記事プレビューはplain、詳細は遅延Markdown。NIP70では固定版送信を停止し、元記事broadcastも禁止する。[仕様・検証・制約](articles.md)を参照。

## kind:7自身への操作追加（2026-11-15）

通知のフッターをReply/Repost/Quote/Reaction/🎭へ統合した。4操作は通知イベント自身、Reactionバッジは元投稿を対象とする。Replyはroot7を保持する1111、Repostは16、Quoteは1、Reactionは7。通知と参照表示の判定、状態の対象kind/ID、保存復元、有限取得と検証は共通化し、通常TLへroot7のCommentや単独7を無条件に追加しない。[詳細・検証・制約](reaction-event-actions.md)を参照。
