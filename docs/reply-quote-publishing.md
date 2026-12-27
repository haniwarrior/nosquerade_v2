# 返信・引用投稿（2026-10-26）

2026-11-15更新：kind:7自身への4操作と参照表示を追加しました。以下には初期実装の記録も含みます。現在の対象範囲・制約は[kind:7操作の開発記録](reaction-event-actions.md)を参照してください。

現在はUnicodeリアクションの送信・変更・公開鍵別復元に対応しています。以下の記録の当時の未実装事項は[Reaction送信・復元](reaction-publishing.md)で更新しています。Reactionバッジは`♡ Reaction`、🖋️は下部中央、投稿オーバーレイ終了時には本文を残して対象モードを解除します。

現在はRepostフッターからのkind:6送信と、公開鍵別の任意ブロードキャスト設定に対応しています。以下は導入当時の記録です。現行仕様は[Repost送信](repost-publishing.md)を参照してください。

通常投稿のComposerController、NIP-07署名、writeリレー送信を拡張。肯定OKが1件で成功、全失敗は下書きとモード・添付を保持。同じ内容・タグでの明示的再試行は署名済みイベントを再利用し、対象／モード変更で無効化する。成功時のみ本文・モード・添付をクリアし、投稿オーバーレイを閉じる。成功通知、購読再構築は追加しない。

## UIと操作対象

通常カード・詳細のフッターReply／Quoteのみbuttonに変更。Repost／Likeは表示専用のまま。内側プレビューには操作を増やさない。kind:1は自身、kind:6はrepostTarget→既存のgetQuote（共有リポジトリ）で元kind:1を解決する。検証済み埋め込み・保持イベント・共有キャッシュ・既存ID指定取得を再利用。元投稿のID・kind・署名・期限を確認し、不明／失敗時は移行せず画面にエラー。連続選択時は前要求をabortし、await後もアカウント・abort・送信中状態を確認する。

表示中の通常投稿フォーム、または既存のフローティング投稿オーバーレイを共有し、対象を検証済みイベントとして状態に保持。1行の「返信先：」「引用元：」プレビューは改行を空白にしCSSのellipsisで省略、プレーンテキストのみ。追加プロフィール／メディア取得なし。×とEscapeは対象のみ解除、本文・添付URL・imetaを維持。オーバーレイでは最初のEscapeがモード解除、次が終了。ネイティブdialogの最前面を優先する。詳細の上からshowModalし、終了後は操作元へフォーカス復元、詳細本文・戻る履歴を維持する。既存の背景固定所有判定を使い、詳細の背景固定を解除しない。

旧版の読み取り参照：`~/nosquerade/src/ui/components/Composer.js` のターゲットバー／解除／プレースホルダー、`~/nosquerade/src/style.css:464`付近の背景・角丸・影・1行省略。旧版の状態・通信・タグ生成コードは移植していない。v2既存のフォームサイズとモーダルを維持している。

## タグ生成

- [NIP-10](https://github.com/nostr-protocol/nips/blob/master/10.md)：起点への直接返信はrootのみ（現行仕様のSHOULD）。スレッド途中では確実なrootを継承して直接対象をreplyで記載。明示rootが矛盾／不正な場合や、単独replyでroot不明な場合はrootを推測しない。旧位置形式は既存replyTargetで返信と確認できる場合のみ先頭を使用し、明示的本文参照は除く。eタグの著者が分かる場合は第5要素にも付与。
- 有効な対象著者と対象のpタグを参加者として継承（NIP-10推奨）、重複・自分を除く。他のタグはコピーしない。
- [NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)：引用はq（ID／hint／著者）と著者pのみ。返信用eを追加しない。署名直前に本文末尾へ同じIDのnostr:noteを追加する。編集下書きを書き換えず、既存Quote表示で参照リンクを除去できる。
- [NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md)のnote（32byte ID）を既存@scure/baseでエンコード。
- [NIP-92](https://github.com/nostr-protocol/nips/blob/master/92.md)の既存添付imetaを併用。画像・動画の逐次アップロード、設定、制限は変更しない。
- [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)の署名後フィールド一致・ID／署名検証は既存のまま。

## リレーヒント

既存の検証済み受信経路（タイムライン・ID取得）の実際の受信元をWeakMapでイベントと別に保持する。イベントのcontent/tagsは変更せず、イベントが解放されれば付随情報も回収可能。操作対象の安全な実受信元を優先し、不明ならRepostの既存の安全な参照ヒントを使用。継承rootにはそのrootタグの検証済みhintのみを使用。不正／ローカル／平文WSは既存safeRelayHintで除外。不明は空文字。

[NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md)のread/writeの意味を確認したが、対象著者のリレー探索や通知先への投稿先拡張は今回行わない。現在のwrite設定のみへ送信する。ヒントを理由に接続設定を変更しない。[NIP-25](https://github.com/nostr-protocol/nips/blob/master/25.md)の将来の対象解決にも使える分離にし、kind:7送信自体は未実装。

## 変更ファイル

- src/compose/target.ts：返信／引用タグ・署名前本文の純粋生成
- src/compose/resolve.ts：kind:6→元kind:1の検証／解決
- src/compose/context.ts：フッター操作の共有入口
- src/compose/controller.ts：対象状態・下書き・署名再利用・成功解除
- src/nostr/eventSource.ts、lookup.ts、timelineSubscription.ts：既存受信元の保持（追加REQなし）
- src/App.tsx：競合キャンセル・操作元・エラー・既存オーバーレイ連携
- src/components/Composer.tsx、PostCard.tsx、PostFooter.tsx、PostDetailModal.tsx：プレビュー／操作／詳細エラー
- src/styles/composer.css：1行ターゲットバー
- src/components/ImageSettings.tsx：表示ラベルのみ「アップロード先」へ
- tests/compose-target.test.ts、reply-compose.html/.tsx：追加回帰／Safari用ローカル模擬UI
- tests/settings-ui.test.ts、blossom-ui.tsx：ラベル期待値更新
- README.md、本記録

## 検証と制約

`npm test` 157件成功、`npm run build`成功、`git diff --check`成功。
署名付き模擬イベント、共有リポジトリ、署名・送信ポートを使い、root/legacy/曖昧root、参加者、q/対応URI、原文不変、Repost埋め込み・キャッシュ・失敗・abort、実受信元hint優先、署名再利用と対象変更、添付imeta保持を追加検証。既存ローカルWebSocket/HTTP統合テストも全実行。
Safariの1017px幅と320×500相当で通常／Repost元／詳細からの操作、プレビュー末尾省略、本文保持、Escape二段階、ネイティブdialog重なり、詳細本文位置保持をローカル模擬UIで確認。320pxの実画面でターゲットバー・入力・アイコンが収まること、ポインターで不要なリングがないことも確認。

公開リレーへはテスト投稿していない。実NIP-07拡張による返信／引用の送信、他クライアントでの受信表示、実iOSキーボード／Safariは未確認。rootが不明なら途中スレッドのrootは追加しない。実受信元を持たない埋め込みや過去キャッシュは検証済み参照hintがなければ空にする。引用コメントの空送信は既存フォーム同様不可。Repost／Reaction送信は未実装。

## フォーム表示先とクローズ配置の修正

Reply／Quote操作開始時に `composePlacement` で通常フォームのtextareaを一度測定する。固定ヘッダーとvisualViewportを除いた可視部分がtextarea高の60%以上（必要量は最大48px）あればinline、それ未満・画面外ならoverlay。フォーム全体ではなく編集可能部分を基準にする。詳細を含むdialog内からの操作と、既存の投稿オーバーレイ表示中はoverlayを優先。追加のスクロール監視・IntersectionObserverは作らず、フローティングボタンの既存監視も変更しない。

判定結果を非同期解決前に保存し、対象取得中にスクロールしても解決完了時の位置で表示先を変更しない。通常フォームへはpreventScrollでフォーカスを戻し、自動スクロールを追加しない。対象切替は同じControllerを使用し、開いているオーバーレイを閉じ直さずに内容だけを更新する。下書き・添付・タグ・署名・送信処理は変更していない。

調査した4つの記号ボタン（投稿フォーム終了・対象解除・投稿詳細終了・ユーザー情報終了）はすべてU+00D7の×で、小文字xはなかった。配置は通常の文字行／フォントのベースライン依存で、detail/user-infoにはpaddingの明示リセットもなかった。共通 `button.close-control` でinline-flex／両軸center／padding:0／line-height:1／Arial,sans-serifを指定し、各ボタンの既存の幅・高さ・色・背景・枠・影を維持する。無条件のoutline除去やtransformによる個別補正は追加しない。MediaModalは仕様どおりクローズボタンなし。

今回の変更：`src/compose/placement.ts`、`src/App.tsx`、`src/components/Composer.tsx`、`PostDetailModal.tsx`、`UserInfoModal.tsx`、`src/styles/base.css`、`tests/compose-placement.test.ts`、`tests/reply-compose.tsx`、README、本記録。

検証：`npm test` 159件成功、`npm run build`成功、`git diff --check`成功。新規テストはtextareaの十分／不十分な部分表示、固定ヘッダー被覆、画面外、操作開始時の判定保持、既存overlay／詳細優先を確認。Safari 1017pxと320×500で表示中Reply・Quoteはinline、画面外はoverlay、Repost元解決、詳細からのoverlay、×の共通配置、本文・スクロール保持、Escape二段階をローカル模擬UIで確認。320pxのユーザー情報モーダルもスクリーンショットで×の中央配置を確認。実iOS端末は未確認。旧版・Wayne's Noteは変更していない。commit/pushなし。

## kind:7自身への操作追加（2026-11-15）

通知のフッターをReply/Repost/Quote/Reaction/🎭へ統合した。4操作は通知イベント自身、Reactionバッジは元投稿を対象とする。Replyはroot7を保持する1111、Repostは16、Quoteは1、Reactionは7。通知と参照表示の判定、状態の対象kind/ID、保存復元、有限取得と検証は共通化し、通常TLへroot7のCommentや単独7を無条件に追加しない。[詳細・検証・制約](reaction-event-actions.md)を参照。

[記事](articles.md) は設定にかかわらず kind:1111 で返信し、引用は元の版指定を維持する。記事の座標 q と固定版 ID の q は別の参照である。
