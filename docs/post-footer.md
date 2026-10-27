# 投稿カードのフッター（表示のみ）

現在はUnicodeリアクションの送信・変更・公開鍵別復元に対応しています。以下の記録の当時の未実装事項は[Reaction送信・復元](reaction-publishing.md)で更新しています。Reactionバッジは`♡ Reaction`、🖋️は下部中央、投稿オーバーレイ終了時には本文を残して対象モードを解除します。

現在はRepostフッターからのkind:6送信と、公開鍵別の任意ブロードキャスト設定に対応しています。以下は導入当時の記録です。現行仕様は[Repost送信](repost-publishing.md)を参照してください。

## 旧版の調査

- `/Users/haniwar/nosquerade/src/ui/components/cardBottom.js`：renderCardBottomがdiv.post-bot → div.post-actionsの中へ4つのbutton、伸縮スペーサー、右端buttonを配置する。左から↩︎／⇄／“ ”／♡、右端🎭。ReplyはU+21A9＋U+FE0E、QuoteはU+201C／U+201D。
- `/Users/haniwar/nosquerade/src/style.css` 135～195行付近：上余白10px、基本48×24px、8px角丸、#e6e6e9の1px枠、白背景、14px文字、2px 2px 3px -1px #0002の影。間隔8px、420px以下は6px。旧版にはhover／active／fav済みピンクの演出がある。
- `/Users/haniwar/nosquerade/src/ui/timeline.js`：reactionを除いて共通フッターを使用。通常・Reply・Quote・Repostに種類別の基本レイアウト差はない。
- `/Users/haniwar/nosquerade/src/ui/components/PostDetailModal.js`：詳細にもrenderCardBottomを使用。
- 🎭は旧コードではUser／open-user-infoというユーザー情報操作だった。新版は依頼どおりreactionの識別子だけを付け、操作は実装しない。
- 外部画像やアイコンライブラリではなくUnicodeとシステムフォント。旧版ルートLICENSEはMIT、package.jsonのlicense表記はISC。今回は新しいReact表示とCSSを実装し、旧版の操作・通信・状態管理コードや画像素材は取り込まない。依存パッケージの追加なし。

## 新版の変更

`src/components/PostFooter.tsx`を通常カード・詳細カードで共用する。footer.post-card__footer内に、順序を固定した5つのspanを描画する。各spanはdata-post-action（reply／repost／quote／like／reaction）で識別でき、role=imgと未実装を含むラベルを持つ。操作ボタンではなく、tabindex・クリック処理・キーボード処理・署名／通信依存は一切持たない。将来は操作ごとに実際のbuttonへ置き換えられる。

`src/components/PostCard.tsx`は種類を問わず外側カード末尾に同じPostFooterを配置する。詳細では既存のpost-card__contentとfooterが兄弟のままで、CSSのflex固定領域として動く。既存の固定ヘッダー・本文スクロール・位置復元を変更しない。QuotePreviewは編集せず、内側には追加しない。

`src/styles/post-card.css`にフッターの表示スタイルを追加。旧版の寸法・上余白・色・影を再現し、カーソルはdefault、hover／active演出なし。旧版の固定幅flexでは狭い詳細カードで収まらないため、新版は4つの同幅列＋伸縮する空き列＋右端列のGridにする。十分な幅では48px、狭いカードでは5列を均等に縮め、24pxの高さ・6pxのモバイル間隔・右寄せを保つ。背景は白、記号色は既存の黒系トークン。ReplyのVS15を維持し、意図的な🎭以外を絵文字へ置き換えない。

詳細の既存post-card__footerスタイル（固定flexとセーフエリア分の下余白）をそのまま使い、本文専用のスクロール領域は変更していない。短文に残余スペースを引き伸ばして配分する処理は追加しない。

## 検証

- `tests/footer.test.ts`：5記号・順序・操作識別子・右端配置用クラス・VS15・非button／非リンク／フォーカス対象なし、通常／Reply／Quote／Repost／詳細の共通フッター、内側にフッターがないこと、描画時の取得なし。
- `tests/quote.test.ts`：通常投稿でQuoteバッジ／引用カードがないという検証をクラスで確認するように調整（フッターには常にQuoteラベルがあるため）。
- `tests/layout.tsx`：5要素の順序・24px高・左右配置・等間隔・カード内の収まり・背景と影・表示専用・クリック無反応を検証。Quote／Repost外側と内側の区別、詳細モーダル末尾スクロール時のフッター固定、戻る／閉じる、短文、既存バッジ・Mention・本文表示も確認する。

## 未実装

Reply作成・Repost送信・Quote作成・Like送信・リアクション選択はすべて未実装。NIP-07署名、イベント送信、モーダル／ポップアップ、ユーザーページ遷移は追加していない。iOS実機の表示・セーフエリア挙動は別途確認が必要。


## 検証結果・変更ファイル

`npm test` 93件成功、`npm run build` 成功、`git diff --check` 成功。Mac Safariの828×724pxと320×500pxで表示・操作検証成功。5つの高さ24px、左4つの等間隔、右端配置、各要素がカード内に収まること、外側のみの表示、クリック無反応、詳細モーダルでの固定と末尾スクロール、戻る・閉じる・背景位置復元を確認した。PC画面は添付画像と同じ白系の角丸枠・控えめな影を目視確認。実機iOSは未確認。

変更ファイル：`src/components/PostFooter.tsx`（追加）、`src/components/PostCard.tsx`、`src/styles/post-card.css`、`tests/footer.test.ts`（追加）、`tests/quote.test.ts`、`tests/layout.tsx`、`README.md`、本記録。旧版とWayne's Noteは変更していない。commit・pushなし。


後続のReaction対応ではkind:7のカードのみフッター対象外。kind:1／kind:6とその詳細の表示仕様は維持する。設計は `directed-reactions.md` を参照。

後続の簡易ユーザー情報対応で、右端🎭のみ投稿者情報を開くbuttonへ変更した。左4つは表示専用を維持する。詳細は [user-info.md](user-info.md)。
