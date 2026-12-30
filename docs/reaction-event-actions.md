# kind:7自身へのReply／Repost／Quote／Reaction

受信した kind:7 の絵文字は [共通プレビュー](custom-emoji.md#受信リアクションと設定一覧の拡大表示) で拡大できる。kind:7 では PostCard と QuotePreview が使う ReactionBody 内に限定する。Reaction バッジとフッターの ♡ は従来の操作を維持する。

2026-11-15。開始時main、作業ツリーはclean（dd7ac1b）。現在のブランチを維持。commit/push/mergeは行わない。

## 調査結果と責務

従来は`post/reaction.ts`の宛先検証を経た自分宛通知としてのみkind7を表示し、PostFooterは🎭だけを選んでいた。resolveComposeTarget、CommentScope、reactionPayload／OwnReactionStore、EventReference・Repository・Quote/Reference取得はkind1（部分的に1111/30023）を前提としていた。

通知の宛先判定をそのまま全画面の表示資格にすると、別の受取人に対する正当なkind7をQuote/Repost詳細で表示できない。このため`post/reactionEvent.ts`のNIP25構造検証と、既存の通知宛先判定を分離した。表示・操作・フィード採用の対象を別々に判断し、通知用条件を一律に緩めない。

## イベント自身と元投稿

操作対象のNoteは常に検証済みkind7自身。`resolveComposeTarget`はkind7を直接返し、kind16なら検証済みRepost対象を返す。kind7のeタグを操作対象へ置き換える処理はない。

- フッター：kind7自身のID・pubkey・kindを使う。
- Reactionバッジ：kind7の最終e/p/kから元対象を抽出し、対応する1または7を開く。
- 🎭：通知／kind7詳細ではリアクション送信者、kind16外側ではリポスト実行者。
- Quote／Repostの外側の強調は引用・リポスト対象となったkind7の著者を使う。kind7の通知宛先pタグを外側の強調には使わない。

## フッターと共通表示

PostFooterにReply／Repost／Quote／Reaction／🎭を同じ順番で表示し、Zapは出さない。デザイン・busy・エラー・フォーカス・短押し/長押し/Shift+Enterは共通処理。kind16経由のReaction操作もwrapperを起点として渡すことで、対象はkind7でも送信中表示・エラーは操作した外側カードへ出る。

通知／Quote内側／Repost内側／kind7自身の詳細はReactionBodyを共有する。空/`+`は❤️、`-`は👎、Unicode、NIP30のshortcodeと安全なemojiタグを従来の整形・PostBodyで表示する。プレビューは日時＋ReactionBodyだけでフッター・バッジ・再帰カード・全体クリックを追加しない。

通知は宛先一致が必須。詳細とReference一覧では受取人が現在のviewerと異なっても、検証済みイベント自体を扱う。PostDetailModalにもReaction参照をfollowするハンドラーを渡し、単一履歴で元投稿→戻るができるようにした。固定ヘッダー／本文のみスクロール／固定フッター・背景固定・フォーカス復元は既存を再利用。

## Reply

kind7への直接返信は設定にかかわらずkind1111。`commentPayload`を共用する。

```
E = 対象kind7のID、relay、著者
K = 7
P = 対象kind7の著者
e = 対象kind7のID、relay、著者
k = 7
p = 対象kind7の著者
```

このCommentへの再返信はE/K/Pを維持し、e/k/pだけ直前の1111へ変更する。保存・署名前には既存の有限Repository経由でroot7のID・著者・kind・署名・期限を確認する。root1はNIP10の既存処理を維持する。

`commentThread`はroot kind=1/7を解析し、`replyableComment`は詳細／返信生成の資格を検査する。`supportedComment`は検証済みroot1/7のフォローTL・ユーザーページ表示に対応する。Generic Repost1111は別の`kind1RootComment`でroot1限定を維持する。外部スコープCommentへの新規Reply等も有効化しない。root7/parent7なら同じイベントIDを要求し、別のReactionを中間親に混入させない。

## Repost

kind7→kind16。e（kind7自身のID＋安全なrelay）、p（kind7送信者）、k=7、通常contentは完全な署名済みkind7 JSON。NIP70の厳密な`["-"]`がある場合は空contentとし、broadcastしない。埋め込み保護イベントは受信時も拒否。

受信側は既存GenericRepostResolver／EventRepositoryを使用。k=7あり、または完全に検証した埋め込みから安全に判別できるkなしに対応する。ID/署名/著者/kind/期限/未来日時/64KiBを検査。不正な非空埋め込みを別経路で救済しない。空contentは宣言済みkind7だけを有限取得し、元のkind1へ変換しない。

broadcast設定ONならkind16の肯定的OK後だけ検証済みkind7原本を再署名せず送信。OFFまたは保護なら16のみ。失敗時の署名済みID再利用、補助broadcast失敗で成功を取り消さない仕様は維持。1111/30023の記事版指定も変更しない。

## Quote／Reference

kind1のqタグはkind7自身のID・relay・著者を指す。本文末尾はkind7/著者を明示したNIP19 neventを付加する。kind1に対する既存note形式は維持。

受信は共通QuotePreview／Reference処理。明示kind7なら1回のID取得。kind未指定の古いnote/qは1→1111→7の有限なフォールバックへ拡張（最大3種、既存の同時数・待ち行列・各8秒以内）。kindの総当たり・常時購読はしない。Repost/Quoteバッジからkind7自身を開き、その詳細のReactionバッジで初めて元投稿へ移動する。

## Reactionの送信・変更・復元

新しいkind7のe/p/kは、対象となるkind7のID・送信者・`7`。NIP07/NossKey共通のSigner、署名結果検証、writeリレーの肯定的OKを使用する。デフォルト（未設定❤️）、Unicode、既存の長押し/Shift+Enterピッカーを共用。

NIP30送信のため、既存ピッカーへ取得済みの対象イベント／自分の現在のリアクションのemojiタグだけを渡す。安全なHTTPS URLとshortcodeを検証し、最大16件。ピッカーを開くまで候補画像の要素を作らず、絵文字セットの新規REQや探索はしない。shortcode/URLはkind7のcontent/emojiタグへ変換し、同じ共通署名・送信経路を使う。画像失敗時のshortcode表示もボタンの寸法内に収める。独自の絵文字ライブラリやギャラリーは追加しない。

OwnReactionStoreの内部キーを`対象kind:対象ID`にし、latest/knownの既定kindは1で旧呼び出し互換を保つ。k=7の状態を元kind1の状態として使わない。新規リアクションの受理後だけ、同じ対象kind/IDに対する旧kind7のIDをkind5で削除する。新規失敗・署名拒否では旧状態を維持。署名済み再試行も同じIDで、customの同じshortcodeでもURLが異なれば区別する。

永続化は従来のアカウント別署名済みイベント配列（512件/512KiB）のまま。kタグを再解析して復元し、署名・ID・期限・著者を再検証する。kなしの旧ローカル履歴は互換上kind1扱い。kなしの他クライアントの「kind7宛」リアクションまで推測して復元はしない。表示中/付近の対象IDを既存の復元REQへ渡し、同じIDをkind別に二重問い合わせしない。ログアウト・アカウント変更で両kindの状態と処理を破棄する。

## 通知・検証上の範囲

NIP25はe必須・p推奨・k任意なので、参照表示用の構造検証はpなしの正当なkind7も受ける。ただし元投稿の著者を確定できなければReactionバッジは操作不可。一般のunderlying kind/aタグも構造と整合性を検査できるが、その対象への新しい操作・取得は追加しない。バッジで移動できる元対象は現在対応するkind1/7に限定。

通知は従来の`#p=ログイン公開鍵`の購読を維持し、最終p・e[3]・k・取得済み対象の著者/kindを検査する。受信対象のpを含み、元対象kindが1/7の整合する通知だけを採用する。未検証kind7や対象矛盾は不採用。文字列配列でない不正tags、矛盾/重複k、不正ID・公開鍵を拒否する。通知のハイライトは通知宛先で、Repost/Quote外側のハイライトは対象イベント著者で区別する。

## 接続・保持・キャッシュ

通常TLの直接kindsは[1,6,1111]とkind16のまま。kind7の全件購読を追加しない。既存のrecipient通知購読だけを使う。初回90＋10、GenericResolver1worker/候補16/新規lookup20回毎分、preview1実行/待機32、LRU50件/2MiB、各イベント64KiB、TL/ユーザーページ4MiB等は維持。

ユーザーページも既存kind16取得で対象7を表示し、kind7単独の一覧取得は追加しない。IndexedDBのversion1/repostTargetsへ検証済みkind7を保存し、復元時に原本とwrapperを再検証。空contentでも署名済み保存targetがあれば復元でき、不正targetは採用しない。

追加テストで、同じキャッシュオブジェクトを再検証した際にWeakMapの古い検証成功が残る問題を発見。resolveGenericRepostの明示的な再検証開始時に証拠を破棄し、その回に合格した場合だけ再設定する。保存形式・上限は変更しない。

## 検証と制約

- `tests/kind7-operations.test.ts`：4操作の対象、direct/nested Reply、q/nevent7、Generic Repostの検証・表示・保護・broadcast・同一署名再送、state kind/ID分離、Unicode/custom、変更後削除、拒否/失敗/ログアウト、保存原本再検証、外側/内側ハイライト、Reference一覧の詳細判定。
- `tests/kind7-network.test.ts`：ローカルWSで実際の限定REQ/署名検証/取得共有/90＋10/既存socket/ユーザーページ/CLOSE/cancelと4種類のイベント公開・OK。公開リレーへは投稿しない。
- `tests/kind7-ui.html`通常1280pxと`kind7-mobile.html`こたつ320pxでPASS：5つの共通フッター、送信者🎭、Reactionバッジから元投稿、Quote/Repostの表示専用Reaction内側、kind7詳細→元投稿→戻る、固定領域・位置/焦点復元、4操作のNIPタグ、デフォルト🌱、Unicode/customピッカー、長押し後二重送信抑止、横はみ出しなし。模擬Signer/公開関数を使用。
- iPhone Safari/PWA実機、実NIP07/NossKeyの承認画面、外部リレー間での相互運用は未確認。カスタム絵文字の新規セット探索・任意URL入力は対象外。通信制限下の完全取得は保証しない。

## 仕様参照

[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)、[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)、[NIP-22](https://github.com/nostr-protocol/nips/blob/master/22.md)、[NIP-25](https://github.com/nostr-protocol/nips/blob/master/25.md)、[NIP-30](https://github.com/nostr-protocol/nips/blob/master/30.md)、[NIP-40](https://github.com/nostr-protocol/nips/blob/master/40.md)、[NIP-70](https://github.com/nostr-protocol/nips/blob/master/70.md)の一次資料を確認した。

## 最終結果・変更ファイル

npm test **579/579成功**、npm run build成功（既存のチャンクサイズ/動的import警告あり）、git diff --check成功。既存565件に14件の回帰テストを追加し、旧🎭専用フッターの期待値と不正tagsの拒否期待値を更新した。

- `README.md`
- `docs/directed-reactions.md`
- `docs/generic-reposts.md`
- `docs/nip22-replies.md`
- `docs/reaction-event-actions.md`
- `docs/reaction-publishing.md`
- `docs/reply-quote-publishing.md`
- `docs/repost-publishing.md`
- `src/App.tsx`
- `src/components/EmojiPickerModal.tsx`
- `src/components/PostCard.tsx`
- `src/components/PostDetailModal.tsx`
- `src/components/PostFooter.tsx`
- `src/components/QuotePreview.tsx`
- `src/components/ReactionAction.tsx`
- `src/components/ReactionBody.tsx`
- `src/compose/comment.ts`
- `src/compose/controller.ts`
- `src/compose/resolve.ts`
- `src/compose/target.ts`
- `src/detail/controller.ts`
- `src/nostr/genericReposts.ts`
- `src/nostr/publish.ts`
- `src/nostr/repository.ts`
- `src/nostr/validation.ts`
- `src/persistence/data.ts`
- `src/post/comment.ts`
- `src/post/presentation.ts`
- `src/post/quote.ts`
- `src/post/reaction.ts`
- `src/post/reactionEvent.ts`
- `src/post/reply.ts`
- `src/post/repost.ts`
- `src/post/repostEvidence.ts`
- `src/reaction/context.ts`
- `src/reaction/events.ts`
- `src/reaction/store.ts`
- `src/reference/lookup.ts`
- `src/styles/post-card.css`
- `tests/footer.test.ts`
- `tests/kind7-mobile.html`
- `tests/kind7-network.test.ts`
- `tests/kind7-operations.test.ts`
- `tests/kind7-ui.html`
- `tests/kind7-ui.tsx`
- `tests/reaction-detail.test.ts`

## Reply/Repost実送信経路の追加調査（2026-11-15）

### Reply：署名・受理・表示を分離

提示された署名済みkind:1111は、オフラインのID・署名・構造検証に成功した。E/K/P/e/k/pはkind:7への直接Commentとして解析できる。ただし返信先kind:7の実イベントと、当該送信のリレーOKログは提供されておらず、実リレーでの受理・保持や返信先との整合は未確認。

ComposerControllerは署名後のイベントを共通eventPublisherへ渡し、肯定的OKが1件以上ある場合のみ本文・返信先を解除する。全拒否、タイムアウト、送信例外はエラーとなり、下書きと対象を保持する。再試行は同じ署名済みイベントを使用する。送信処理の不具合は今回再現しておらず、推測による変更は加えていない。

ローカルWebSocketリレーと模擬Signerで、EVENT到着後もOK前には完了しないこと、OK後の完了、別ソケットによる同じリレーへのID指定REQと同一イベントの取得・署名検証を確認した。全拒否・無応答・署名後の送信例外と同一ID再送も検証する。これは公開リレー・実Signerによる確認ではない。

この調査時点ではsupportedCommentがkind:1ルート限定だったため、受理されたkind:7ルートCommentも通常TLには表示されなかった。後述の表示拡張でこの制限を撤廃した。他クライアントの表示対応と、今回の実送信の受理は未確定。実送信をさらに調べるには、同じイベントIDに対するリレーごとのOK結果が必要。

### Repost：Reaction専用購読の受信元記録漏れ

通常TL・個別取得と異なり、subscribeReactionsは受信したイベントをeventSourceへ記録せずStoreへ渡していた。Storeは同じオブジェクトを保持しており、コピーで失われたのではなく入口で未記録だった。そのためresolveRepostTargetのrelayHintが空になり、repostPayloadが署名前に安全側で拒否していた。

専用購読の検証済み受信パケットのfromを、既存recordEventSourceでStore格納前に記録する。署名済みcontent/tagsは変更せず、WeakMapの付随情報として保持する。安全性検証・購読条件・上限は変更しない。架空のリレーや固定の代替ヒントは追加しない。単純なstructuredCloneでは付随情報は移らず、永続化には既存sourcesサイドカーを使用する。

追加回帰テストtests/kind7-delivery.test.tsは、専用購読→Store→実受信元→対象解決→kind:16署名→EVENT→OKをローカルリレーで確認する。公開DNS形式の論理WSS URLをローカルWSへ接続するテスト用Socketを使用し、外部サービスには接続しない。修正前の受信元未定義による失敗と、修正後の成功を確認した。

今回の最終検証：`npm test` 581/581成功、`npm run build`成功、`git diff --check`成功。ビルドの既存のチャンク容量・静的/動的import併用警告は残る。公開リレーへのテスト投稿・実Signer操作・iPhone実機検証は行っていない。

## kind:7起点の返信をフォローTLへ表示（2026-11-15）

以前の除外原因は`supportedComment`のroot1限定条件。今回この表示制限を撤廃し、`replyableComment`と同じ厳密なroot1/7検査を通常表示に利用する。`commentThread`のタグ検査は緩めず、外部スコープや未対応kindは除外する。

用途別に`kind1RootComment`を分離し、Generic Repost対象とZapの既存範囲は維持した。Repostのペイロード・署名・公開処理、Reaction専用購読での受信元記録は変更しない。既存のReply送信・OK・失敗保持・同一ID再送テストも維持する。

TLとユーザーページは共通採用条件でroot7 Commentを表示し、Replyは直接親（7または1111）へ移動する。詳細内のkind:7のReactionバッジは元投稿へ移動する。既存の履歴・戻るを利用し、新しい購読や参照管理は追加しない。キャッシュは同じスキーマ・容量を使用し、replyParentsのkind:7も署名と構造を検証して復元する。

実公開リレーでの受理は未確認のまま。必要な場合は同一イベントIDのwriteリレーごとのOK true/falseと送信エラーを記録し、肯定的OKを受けたリレーへID指定REQを行う。署名ログだけを受理の証拠にはしない。通常画面への大量ログや自動の公開テスト投稿は追加していない。

最終検証：`npm test` 584/584成功、`npm run build`成功、`git diff --check`成功。既存のビルド容量・import警告は残る。デスクトップ/320pxの新規ブラウザーUI検証とiPhone実機検証は今回未実施。CSS・フォーカス・スクロール処理は変更していない。公開リレーへの投稿、実Signerの操作、commit/push/mergeは行っていない。

## kind:1111の3操作（2026-11-15）

前節で維持したGeneric Repostのroot1限定は、今回の追加仕様で撤廃した。有効なComment自身へのRepost/Quote/ReactionはactionableComment、通常TLとReplyは従来のsupportedComment/replyableCommentで分離する。kind1RootCommentは既存Zap範囲を維持するために残す。詳細はgeneric-reposts.md / nip22-replies.md / reaction-publishing.md参照。

## Quote強調・Zap拡張（2026-11-15）

kind:1111を引用した投稿の強調は、取得・検証済みComment自身の著者で判定する。kind:7のフッターにも既存Zapスロットを配置し、kind:7自身（Reactionの元投稿やp宛先ではない）を対象にする。kind:16は検証済み元イベントを対象にする。対象解決、記事座標、署名/請求書/レシート照合と復元はzap-support.mdの追記を参照。既存の4操作送信・通常TL・Replyは変更しない。

## sfx-songへのReaction（第5段階）

2026-12-12：kind7の対象として検証済みsfx-songを限定追加。e実ID／p作者／k30078／a正規座標を生成し、kind＋実IDで共有・復元する。自分宛Reactionは既存の独立受信で扱い、受信箱の通知種別は追加しない。既存の変更・新Reaction肯定的OK後の旧Reaction削除・失敗時保持・同一署名再送を使用する。 詳細・検証・制約は[sfx-songの第5段階記録](sfx-song.md)を参照。
