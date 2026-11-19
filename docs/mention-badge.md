# Mentionバッジ

## 旧版の読み取り専用調査

- `/Users/haniwar/nosquerade/src/ui/components/cardTop.js`：表示は「💬 Mention」。日時右側の種類バッジとして実装されている。
- `/Users/haniwar/nosquerade/src/style.css`：`.badge--mention` は文字#059669／背景#ecfdf5。共通badgeは12px、padding 2px 8px、1px currentColor枠線、999px角丸、薄い影。
- `/Users/haniwar/nosquerade/src/services/classify.js`：Replyを先に、Quoteを次に判定し、その後でプロフィール参照・スレッド参照・pタグだけでもMentionとする単一種類の分類。旧版は複数バッジの併存ではなく1つだけ表示し、バッジからユーザー情報を開く操作があった。

新版は外観だけを参考にし、旧版の判定・通信・状態管理・クリック処理は流用していない。今回の指定に従いpタグ単独判定とクリック機能を採用せず、Reply・Quoteと独立して併存させる。

## 判定と表示

- `src/post/mention.ts`：kind:1のみを対象とする純粋な判定。元content中のNIP-27ユーザー参照、または#[数字]がtags配列内の文字列pタグ・64桁小文字hex公開鍵を指す場合のみtrue。範囲外、安全な整数を超えるインデックス、不正タグ、e／qタグは無視する。pタグが本文から参照されない場合はfalse。
- `src/post/body.ts`：既存NIP-19復号・検証と同じ字句境界を再利用し、原文全体のプロフィール参照有無を判定する。描画用トークン数／プロフィール数上限では判定を打ち切らない。URL内に含まれる文字列はURLとして扱う。イベントに弱く紐付く復号結果を本文表示と共有し、同じ参照を不要に二重デコードしない。kind:0プロフィールLRU・取得数・通信処理は変更していない。
- `src/post/presentation.ts`：既存の表示判定へ独立したmentionフラグを追加。Replyの処理は変更しない。
- `src/components/PostCard.tsx`：日時右側の既存post-badges内でReply／Quoteの後ろにspanを1つ表示。ボタン・tabindex・イベントハンドラーは付けない。詳細カードにも同じヘッダーを使い、本文のスクロールに追従しない。QuotePreviewには追加せず、kind:6自身も対象外。
- `src/styles/post-card.css`：旧版の文字／背景／枠／角丸／影を再現。cursor:default、hover効果なし。既存flex-wrapを維持し、バッジ群のmin-width:0／max-width:100%で狭幅の折り返しを許可する。

## 検証

`tests/mention.test.ts`に6テストを追加：npub／nprofileとpタグなし、NIP-08、通知pタグの誤判定防止、壊れたbech32／TLV／タグ／インデックス、描画上限より後の参照、Reply／Quoteとの併存、表示専用span、kind:6除外、原文非破壊、描画時の追加取得なし。

`tests/layout.tsx`：プロフィール未確定・確定後・長文展開前後でバッジを維持し、クリックしてもモーダルを開かないことを検証。Reply・Quote・Mentionの3つを併存させ、内側プレビューには表示しないこと、狭幅の折り返し、詳細の末尾スクロールでもMentionを含むバッジ群が固定されることを確認する。

`tests/bodies.tsx`：プロフィール取得失敗のフォールバック表示中でもMentionバッジが維持されるケースを追加。

## 制約

今回の対象はnostr:npub／nostr:nprofileと旧#[index]ユーザー参照のみ。裸のnpub／nprofile、通常の@ユーザー名、イベント参照、pタグだけは対象外。旧#[index]の本文置換やユーザーページ遷移は追加しない。判定結果の弱参照キャッシュは、既存の本文解析と同様に取得済みイベントを不変データとして扱う前提。iOS実機での表示・セーフエリアの実測は別途必要。


## 結果と変更ファイル

`npm test` 91件成功、`npm run build` 成功、`git diff --check` 成功。Mac Safariの639×736pxと320×500pxで長文UI検証成功。Mentionを含む3バッジの併存・横はみ出しなし、クリック無反応、内側非表示、展開・名前解決前後の維持、詳細ヘッダー固定、取得回数不変を確認した。320×500pxの本文UI検証も成功し、プロフィール失敗時のバッジ維持と既存のURL・絵文字・Reply・位置復元を確認した。実機iOSは未確認。

変更：`src/post/mention.ts`、`src/post/body.ts`、`src/post/presentation.ts`、`src/components/PostCard.tsx`、`src/styles/post-card.css`、`tests/mention.test.ts`、`tests/layout.tsx`、`tests/bodies.tsx`、`README.md`、本記録。旧版・Wayne's Noteは変更せず、commit・pushも行っていない。

後続の簡易ユーザー情報対応で、Mentionバッジのみメンション対象を開くbuttonへ変更した。外観と判定条件は維持する。詳細は [user-info.md](user-info.md)。

## Reference対応時の更新（2026-11-13）

現在のバッジ文字列は`@ Mention`。既存の色・対象抽出・ユーザー情報モーダルを維持し、本文内Mentionも操作可能とした。表示名の統一とReferenceとの併存については [references.md](references.md) を参照。


## 2026-11-19：独立フィルタと自分宛てタブ

本文の明示的Mention対象を返す既存mentionTargetsをホームの独立メンションフィルタと自分宛てタブでも共用する。バッジ・本文の対象形式や取得方式は変更しない。pタグ単独は対象外。 詳細は [inbox-tabs.md](inbox-tabs.md)。
