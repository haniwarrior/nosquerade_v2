# 簡易ユーザー情報モーダル（2026-10-25）

## 構成と対象

`src/components/UserInfoModal.tsx` に共通モーダル・表示行・デフォルトアイコン付きUserAvatarを追加。`src/user/context.ts` からAppの開閉状態へ、対象の公開鍵と安全なヒント・操作元要素だけを渡す。ユーザーページ、フォロー操作、プロフィール編集、about／websiteなどは追加しない。

`PostCard` の緑色「💬 Mention」は色・文字列・判定条件を維持してbuttonに変更する。`src/post/mention.ts` の `mentionReferences` が元本文の参照位置を使い、NIP-19参照と旧#[index]の有効p参照を混ぜて登場順へ整列する。公開鍵で重複を除き、後から同じ鍵の安全なヒントが見つかった場合は順序を変えず補完する。通知だけのpタグ、eタグのmention、qタグを対象にせず、表示トークンや省略状態を使わない。NIP-19復号は既存本文解析のWeakMapを共用する。hasMentionと自分宛Mentionの判定も同じ結果を利用する。

`PostFooter` の右端🎭だけをbuttonに変更し、外側イベント自身のpubkey1件を渡す。Quote／Repostの元投稿者を推測しない。他の4操作はspanのままで、内側プレビュー・Reactionにはフッターを追加しない。アイコン自体にリンク・button・クリック処理を付けない。

## プロフィール取得とキャッシュ

`src/profile/data.ts` に `ProfileInfo` と独立した基本情報解析を追加する。

| 項目 | 取得・代替 |
| --- | --- |
| 本文用label | 既存のusername → name → displayName → display_name、最大128コードポイントを維持 |
| モーダルusername | nameを優先し、欠落時のみusername互換。どちらもなければ短縮npub |
| モーダルdisplayname | display_nameを優先し、欠落時のみdisplayName互換。両方なければ2行目を表示しない |
| picture | 既存HTTP/HTTPS URL検証を再利用。認証情報・危険なスキーム・不正URLを拒否 |

名前2項目は原文文字列を保持し、Reactの通常テキストで描画する。保存時の長さ切り詰めやHTML／Markdown解釈をせず、CSSのnowrap／overflow／ellipsisで各1行に収める。52pxアイコンは縮まず丸型に切り抜き、object-fit:coverで比率を保つ。pictureなし・失敗時は同じSVGアイコンへ戻し、失敗URLの自動再試行をしない。

`profileInfoQuery` は既存のkind:0作者限定・limit3・最新イベント選択・安全なヒント・8秒締切と共有rx-nostrプールをそのまま利用する。ID・署名・著者・日時・サイズ・期限の既存検証は変更しない。`profileQuery` の本文名APIも互換ラッパーとして残す。

`ProfileRepository` を情報オブジェクト保持へ拡張し、get（本文名）とgetInfo（モーダル）で同じ公開鍵ジョブ・キャッシュを共用する。元イベントやabout等はキャッシュへ保持しない。256件／128KiB、同時1件＋待機32件、肯定5分／否定1分の上限を維持し、名前・画像URLも含むJSONのUTF-8サイズ＋既存のキー管理分を計上する。単独で上限を超える結果はその取得へ返すがキャッシュには残さない。モーダルだけ閉じても本文の別consumerがいれば共有取得を中止せず、最後のconsumerが消えた時だけ中止する。

一覧は公開鍵から先に全行を作り、IntersectionObserverで画面に見える行だけ取得する。スクロールで非表示になった行の未完了consumerは中止し、表示情報も解放して巨大な別キャッシュを作らない。再表示時は共有LRUを利用する。ポーリング・無制限再試行・大量の一括取得・常時購読は追加しない。リレー／アカウント切替時の既存キャッシュclearは情報APIにも適用する。

## モーダルと既存画面

最大幅420px、白系・角丸・影、左右16px以上の余白、動的画面高とsafe areaの高さ制限。×を置く上部は固定し、複数ユーザーの一覧だけを縦スクロールする。名前列のmin-widthを0にして横スクロールを防ぐ。

native dialogのshowModal()で既存詳細より後にtop layerへ追加し、背景を操作不可にする。cancelはpreventDefault／stopPropagationし、ユーザー情報だけを閉じる。内部クリックで閉じず、背景・×でも閉じられる。詳細がbodyを固定済みならそのロックを上書き・解除せず、詳細の履歴・本文scrollTop・固定領域はそのままにする。終了時は操作元へpreventScrollでフォーカスを戻す。ページからの表示時は既存メディアと同じbody固定・位置復元を行う。メディア／ユーザー情報は同時に複数開かず、互いを上書きせず終了して切り替える。ログアウト／アカウント変更でも終了する。

## 検証結果

- `npm test`：119件成功、失敗・スキップなし。既存の単体・署名付きローカルWebSocket通信統合を含む。
- `npm run build`：TypeScript／Vite本番ビルド成功。`git diff --check`：成功。
- `tests/user-info.test.ts`：混在NIP-27／NIP-08の順序・重複整理・安全なヒント・通知除外・本文上限外の対象、独立した名前と互換フィールド、元文字列・イベント不変、pictureスキーム、本文／情報のジョブ・キャッシュ共有、consumer別中止、情報を含めたバイト上限、同時1件＋32待機・超過時の拒否・解除後の再取得を確認。
- `tests/profile-network.test.ts`：実rx-nostrと署名付きイベントで、本文名と情報APIの同時要求でも各リレーのkind:0 REQが1件ずつで、同じ接続・最新検証済みイベント・キャッシュを共用することを確認。既存の不正署名等・ヒント・中止・タイムアウト検証も成功。
- Safari `tests/users.html?run=1`：1054×681／320×500で成功。複数Mentionの順序と通知除外、独立フィールド、各1行ellipsisと52px丸型アイコン、picture欠落／失敗・プロフィール失敗、キャッシュ再利用、100対象の全行表示・可視行のみ取得・一覧だけのスクロール、不要consumer中止、通常／Quote／Repostの外側著者、左4操作の非操作、詳細上への重なり、フォーカス／位置／履歴保持、メディアとの共存を確認。実際のEscapeでもユーザー情報だけが閉じ、詳細が残ることを確認した。
- 320×500で既存 `tests/media.html?run=1` と更新した `tests/layout.html?run=1` も成功。画像／動画、長文省略・展開、Webリンク、Mention、固定ヘッダー／フッター、スクロール復元に回帰なし。旧テストの「Mention・5操作すべて非操作」という期待だけを今回の新仕様へ更新し、他の4操作の非操作検証は維持した。

変更箇所：`src/components/{UserInfoModal,PostCard,PostFooter}.tsx`、`src/user/context.ts`、`src/styles/user-info.css`、`src/{App,main}.tsx`、`src/nostr/client.ts`、`src/profile/{data,query,repository}.ts`、`src/post/{body,mention}.ts`、`tests/{user-info,footer,mention,profile-network}.test.ts`、`tests/{users.html,users.tsx,layout.tsx}`、`README.md`、`docs/{user-info,mention-badge,post-footer}.md`。

## 制約・未確認事項

実リレー・実NIP-07拡張を伴う新UIの利用、iOS実機のsafe area／動的アドレスバー、Chrome・Firefoxの実表示は未確認。外部pictureの配信制限・mixed content等の失敗はデフォルトアイコンへ戻す。本文中の名前のクリック、アイコンからの移動、プロフィール更新・ユーザーページは対象外。非常に大きい一覧も全対象を表示するが、見えていないプロフィールは先読みしない。既存のキューが埋まっている場合は最低限の公開鍵表示を維持する。新しい常時購読・署名・送信は追加していない。

旧nosquerade・Wayne's Noteは変更せず、commit・pushは行わない。

## 修正：終了後のフォーカス枠（2026-10-25）

Safariで、マウスからユーザー情報を開いて×で閉じた後にも操作元が`:focus-visible`へ一致し、既存の`button:focus-visible`の2px・青灰色outlineが表示されることを実測した。全体CSSは元からfocus-visibleを使っており、それだけの変更では解決しなかった。ボタンの通常枠・影とoutlineが重なって太い二重枠に見えていた。

- `src/user/focus.ts`：ユーザー情報dialogの表示中だけpointerdown／keydownで直近の入力方法を記録する。終了時は従来どおりpreventScrollで操作元へfocusする。pointer終了時だけ操作元に一時的なdata属性を付け、次のキーボード操作またはblurで解除する。イベントは終了時／解除時に取り外し、WeakMapで同じ要素への重複登録も防ぐ。
- `PostCard`・`PostFooter`・`src/user/context.ts`・`App`：操作元クリックのdetailから初期入力方法を渡す（キーボード／支援技術のclickはkeyboardとして扱う）。モーダル中に操作方法が変わった場合は最後の操作を優先する。Escapeはkeyboardとして扱う。
- `UserInfoModal`：復元は専用helperへ委譲するだけで、native dialogの重なり・閉じ方・body固定と位置復元は維持する。
- `src/styles/user-info.css`：一時属性のあるMention／🎭だけoutlineを抑制する。全ボタンへのoutline:noneやblurは行わず、既存のfocus-visibleルールとほかのボタンの表示を維持する。

検証：`npm test`121件成功、`npm run build`成功、`git diff --check`成功。`tests/user-focus.test.ts`で入力切替・preventScroll・属性解除・重複復元・listener解除を確認。Safariの1054×681／320×500で`tests/user-focus.html?run=1`が成功し、🎭／Mention各々の×／背景終了、フォーカス維持、pointer枠なし、Tabによる抑制解除、Escape復元とキーボード枠を確認した。実マウス操作でも枠なし、SafariのOption+Tab（ボタンも移動対象にする標準操作）・Space・Escapeでは2px枠が表示されることを実測。Safariの通常Tabの移動対象はブラウザー設定に従い、設定自体は変更しない。iOS実機のタップは未確認で、pointerイベントとスマートフォン相当の幅での検証に留まる。

既存`tests/users.html?run=1`も320×500で再成功。詳細との重なり、本文scrollTopと履歴、操作元へのフォーカス、メディアとの共存、プロフィール取得・キャッシュ・中止に回帰なし。今回もcommit・pushは行わない。
