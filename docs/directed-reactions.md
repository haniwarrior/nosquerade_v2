# 自分宛ヘッダーとNIP-25 Reaction（2026-10-25）

2026-11-15更新：kind:7自身への4操作と参照表示を追加しました。以下には初期実装の記録も含みます。現在の対象範囲・制約は[kind:7操作の開発記録](reaction-event-actions.md)を参照してください。

現在はUnicodeリアクションの送信・変更・公開鍵別復元に対応しています。以下の記録の当時の未実装事項は[Reaction送信・復元](reaction-publishing.md)で更新しています。Reactionバッジは`♡ Reaction`、🖋️は下部中央、投稿オーバーレイ終了時には本文を残して対象モードを解除します。

## 調査・仕様

既存はkind:1/6の作者指定フォローREQ、同じrx-nostrインスタンスの有限参照取得、独立したTimelineStore、PostDisplayStateのstandard、PostBodyの原文トークンとNIP-30描画を使用していた。旧版の `/Users/haniwar/nosquerade/src/style.css` の `.post-top--me` は #fff7ed。添付画像に合わせ、この色をヘッダーだけへ適用した。旧版・Wayne's Noteの実装は変更・流用していない。

確認した一次資料：

- [NIP-10](https://github.com/nostr-protocol/nips/blob/master/10.md)：返信のeタグ、著者ヒント（5番目の要素）、スレッド参加者pタグ。
- [NIP-25](https://github.com/nostr-protocol/nips/blob/master/25.md)：最後のe/pタグ、kタグ、+／空／-とカスタム絵文字。
- 利用中のrx-nostr 3.7.8：`node_modules/rx-nostr/dist/config/config.d.ts`、`rx-nostr.js` のNIP-11購読容量処理と署名／フィルター／期限検証。createRxForwardReq、useの明示リレー指定、既存Nip11Registry、標準再接続を利用。追加パッケージなし。

## 自分宛判定

`src/post/presentation.ts` で、PostDisplayStateをstandard／directedへ拡張した。ログイン公開鍵はAppから通常カードと詳細へ同じように渡し、CSSの `--color-directed` を `src/styles/tokens.css` に定義する。本文・枠・フッター・バッジの色は変更しない。未ログイン・無効な公開鍵は常にstandard。

- Reply：既存replyTargetが特定できる返信だけを対象とする。有効なスレッドpタグ、直接の返信先に一致するNIP-10著者ヒント、または保持済みの返信先著者を比較する。同じ返信先IDの矛盾した著者ヒント、不正なヒント、既知の著者と矛盾するヒントは採用しない。pタグだけの通常投稿は対象外。
- Mention：既存のNIP-19復号とNIP-08検証を使い、原文から参照先公開鍵集合を得る。自分の鍵が実際に含まれる場合だけ強調する。描画上限や省略位置、名前取得には依存しない。復号結果の弱参照共有は維持する。
- Quote／Repost：既存の対象判定を利用し、元投稿IDに一致するkind:1の著者を比較する。保持済み／共有キャッシュのpeekか、QuotePreviewの既存取得結果を使う。埋め込みRepostも既存embeddedNoteのID・署名検証後に利用する。pタグや未検証JSONだけでは確定しない。未取得はstandardで、元投稿解決後にReact状態を更新する。
- 自分が投稿したという理由だけでは強調しない。複数条件でもdirectedは1種類。内側プレビューの日時帯は従来のグレーのまま。

`PostCard.tsx` の既存Quote／Repost判定結果をpresentationへ渡し、重複判定を避ける。QuotePreviewのonResolvedは表示用通知だけで、REQは追加しない。`getKnownEvent` は同期の読み取り専用peek。詳細の固定ヘッダー・本文のみスクロール・履歴と位置復元は変更していない。

## Reactionの購読と資源配分

`src/nostr/reactions.ts` は、ログイン所有者の `kinds:[7], #p:[owner], limit:100` を各readリレーに最大1購読だけ作る。kind:1/6のauthorsフィルターと混ぜず、同じrx-nostr接続プールへ明示的なreadリレー指定で登録する。EOSE後も新着を受信し、CLOSEDは解除して独自再試行しない。NIP-11キャッシュ／処理中の取得を共有し、別のHTTP探索は行わない。

フォロー投稿は従来どおり最大32分割、リレー上限から個別取得用3枠を残す。Reactionは、実際の全著者分割数＋3枠＋Reactionの1枠がmax_subscriptions以内に収まる場合のみ開始する。Reactionのためにフォロー側の容量・人数・limitを減らさない。公表枠の不足、REQサイズ・subId長・max_limitの制限、CLOSED・開始失敗・EOSE待機は上限付きのリレー別状態としてTimelineStoreへ保持し、タイムライン上へ表示する。

NIP-11未公表時は既存のサイズ上限（64KiB、アプリ上限512KiB）を用いる。Reactionは1本のみで、フォロー最大32本に加えて最大33本の常時購読となる。個別取得用の3枠は従来どおり別に確保する。リレーの公表上限自体はrx-nostr標準のキューでも尊重される。NIP-11待機上限は既存と同じ1500ms、開始／EOSE診断は8秒。ポーリング・独自再接続なし。

`watchFollowTimeline` の追加コールバックから `setReactionAccount` を呼ぶ。初回kind:3の結果が確定するまでは開始を待ち、空・未登録・取得失敗が確定したログインアカウントでもReactionは受信する。同じフォロー集合・UI状態更新・同じリレー設定でREQを増やさない。フォロー対象が実際に変わった場合は枠を再計画し、Reactionも必要な再構築を1回行う。同一アカウントの取得済みReactionは保持する。ログアウト・アカウント変更・read先変更・終了時は旧購読を解除し、非同期NIP-11応答で旧購読を開始しない。

## 宛先・信頼境界

署名・ID・64KiB上限・日時（10分を超える未来を拒否）は既存verifiedEvent、期限・フィルター一致はrx-nostr標準を通す。Reaction側でも期限を再確認する。

`src/post/reaction.ts` のreactionTargetは最後のeタグと最後のpタグを検証し、最後のpがログイン鍵と一致する場合のみ採用する。最後のタグが壊れている場合は以前のタグへ推測で戻らない。eの著者ヒントがある場合も整合を確認し、kが1以外・矛盾・不正の場合やaddressable参照は対象外。k省略は古い形式として許容する。既知の対象がkind:1以外、または別著者なら除外する。

対象をこの判定のために取得しない。対象未取得なら有効なe/pタグで表示し、後から既存の投稿受信・参照取得で矛盾が分かった場合は除外する。EventRepositoryに読み取り専用peekと新しいキャッシュ結果の通知を追加し、保持・保留中のReactionを再検証する。キャッシュ件数50・2MiB、参照取得のキュー、プロフィールLRU、ヒント制限は変更しない。

## 保持と表示

kind:7自身のID・created_atで通常投稿と同じソート・重複排除・新着保留に入れる。初回候補はフォロー100件／Reaction100件を予算内で取得し、kind横断で最新100件を選んで保持する。遅延履歴・保留反映にもこの制限を適用し、その後も全体の表示最大200件・保留最大200件・各4MiB・最近2000IDを共有する。リアクション対象を独立したkind:1としてタイムラインに追加しない。

`ReactionBody.tsx` は+／空を❤️、-を👎へ表示上変換し、その他の短い文字列・Unicode絵文字はReactの安全な文字列として中央に表示する。32コードポイント超、JSON状の内容、制御文字は代替表示にする。単一shortcode（最大100文字）は別扱いで、PostBodyとイベント自身のemojiタグを使い、従来のURL検証・遅延画像・失敗時のshortcode復元を利用する。通常のプロフィール／URLトークンとして解析して追加取得することはない。元contentは変更しない。

Reactionバッジは `❤︎ Reaction`（U+2764＋U+FE0E）、赤〜ピンクのバッジ。後述の追加修正で対象投稿を開くbuttonへ変更した。Reactionカードにはフッター・プロフィール表示を追加しない。通常・Quote・Repostのフッターは維持する。フォロー0件・失敗でもReactionが表示できるようAppの描画条件をログイン状態と分離した。

## テストと制約

`tests/directed-reaction.test.ts`：Reply・スレッド参加者・著者ヒントと矛盾、Mention全参照先、Quote／Primal／Repostの未取得・取得済み・所有者変更、Reactionタグ・変換・安全な描画・フッターなし、保留・重複・各200件・バイト上限、合算履歴100件、遅れて判明した矛盾の除外、account bindingを確認する。

`tests/reaction-network.test.ts`：実rx-nostrと署名付きローカルWebSocketで、#p限定・limit100・1ソケット共有・NIP-11取得共有、フォロー外からの受信、壊れたID／署名／対象タグ／未来日時／期限／サイズの拒否、送信やAUTHなし、対象／プロフィールの自動取得なし、保留と重複、同一設定でREQ不変、資源不足・CLOSEDで再試行なし、1000人5分割のフォロー完全性優先、アカウント／read先切替、遅延NIP-11の解除、既存キャッシュによる矛盾除外を検証する。

`tests/reactions.html?run=1`：模擬アカウントで自分宛の色と元投稿取得後の更新、内側の色不変、Reaction値・カスタム画像・失敗代替・フッターなし・本文は操作なし、詳細の固定領域とスクロール復元、保留／重複、ログアウトを確認する。Nostr通信なし（外部絵文字画像あり）。

実リレーのNIP-11情報や拒否・接続状態により、Reactionを受信できないリレーがある。フォロー0件では余分なフォローREQは作らないが、初回のkind:3確定を待つため、従来の取得待機時間は残る。NIP-11未公表時にはリレー固有の未公開制約を事前に保証できない。k省略・対象未取得の古いReactionでは対象kindを確定できないため、後から得たキャッシュとの整合を確認する方式とする。

実リレーと実NIP-07拡張による新機能の実測、iOS実機のセーフエリア・動的アドレスバーは未確認。Like集計・送信、ユーザープロフィール取得、通知用新規リレー探索は未実装。Reaction参照先表示は後述の追加修正で対応。旧版・Wayne's Noteは変更せず、commit・pushは行わない。

## 最終確認（2026-10-25）

- `npm test`：108件成功、失敗・スキップなし（既存単体・署名付きローカルWebSocket統合を含む）。
- `npm run build`：TypeScript／Vite本番ビルド成功。`git diff --check`：成功。
- Safariの模擬UI：新機能は707×641と320×500で成功。実際に詳細本文を末尾までスクロールし、ヘッダー・フッター位置と閉じた後の位置復元を確認。320px幅でReactionの中央表示・橙色帯・フッターなしを目視確認。
- 既存UI：layout（長文・Mention・フッター・詳細固定領域）、bodies（名前・URL・カスタム絵文字等）、repostsの自動検証成功。repliesの位置保持／単一モーダル、browserの新着保留／明示反映／重複排除、quotesの取得と位置保持も成功。accountsでは模擬ログイン、設定階層、kind:10002候補表示、フォロー一覧と手動再取得を確認。各画面の全手動分岐を網羅したものではなく、その他の状態遷移は自動テストで検証。

変更ファイル：`src/post/{body,mention,presentation,reaction}.ts`、`src/components/{PostCard,PostDetailModal,QuotePreview,ReactionBody}.tsx`、`src/nostr/{client,repository,reactions}.ts`、`src/timeline/{store,follow}.ts`、`src/{App,main}.tsx`、`src/styles/{tokens,post-card}.css`、`tests/{directed-reaction,reaction-network}.test.ts`、`tests/reactions.{html,tsx}`、`README.md`、`docs/post-footer.md`、本記録。

## 追加修正：Reactionバッジから対象投稿を表示（2026-10-25）

- `reactionReference` は既存 `reactionTarget` のID／宛先検証をそのまま使用し、最後のeタグのヒントを `safeRelayHint` で検証する。参照には期待する著者（ログイン鍵）を付ける。通常の宛先判定・kind:7購読・保持上限は変更しない。
- `PostCard` のReactionバッジをbuttonへ変更。文字列・色・サイズを維持し、無効な参照・未ログイン・操作ハンドラーなしではdisabled。本文・カスタム画像は操作不可で、フッターも追加しない。
- `App` から既存 `DetailController` を `reaction` 種別で開く。タイトル／読み込み／失敗メッセージだけを追加し、既存の単一モーダル・Reply／Quote履歴・戻る・固定ヘッダー／フッター・スクロール復元を共有する。
- 表示時の先読みなし。クリック時のみ既存 `EventRepository.get` を利用し、表示・保留中→共有LRU→既存ID指定取得の順に処理する。現在のread先・安全なヒント・8秒タイムアウト・キャンセル・接続／取得上限は従来のまま。新しい購読方式や送信機能は追加しない。
- 既存取得で署名・ID・kind・期限等を検証し、詳細ControllerでもReaction対象のID／kind:1／期待する著者を確認する。矛盾する対象はモーダルに表示せず取得失敗にする。共有キャッシュの更新通知による既存再検証で矛盾するReactionも除外する。取得対象はタイムラインへ挿入しない。ログアウト・切替時は既存のアカウント変更処理で詳細取得を中止し、遅い応答を無視する。

今回の変更箇所：`src/post/{reaction,reply}.ts`、`src/components/{PostCard,PostDetailModal}.tsx`、`src/App.tsx`、`src/detail/controller.ts`、`src/styles/post-card.css`、`tests/reaction-detail.test.ts`、`tests/directed-reaction.test.ts`、`tests/reactions.tsx`、`README.md`、本記録。前段階の未commit変更は保持する。

テスト：`tests/reaction-detail.test.ts` を追加し、安全な最後のeヒント、不正ID・宛先・ログアウト時のdisabled、保持／保留・LRU優先、未取得時の参照引き渡し、Reply／Quoteへの移動と戻る、ID／kind／著者矛盾、not-found／timeout／network表示、キャンセル後の応答無視、矛盾するReactionの除外を確認。既存の署名付きWebSocketテストで取得・ヒント・CLOSE・タイムアウトと通信枠も再検証する。

`npm test`：112件成功。`npm run build`、`git diff --check`：成功。実リレー・実NIP-07拡張・iOS実機での追加操作は未確認。commit・pushは行わない。

追加操作のブラウザー検証：SafariのPC幅（1069×651）および320×500で、本文はクリック不可・バッジから対象表示・キャッシュ利用で追加取得なし・未取得時だけ個別取得・Reply／Quoteへ移動して戻る・対象をタイムラインへ挿入しない・スクロール復元を確認。両サイズでnot-found／timeoutメッセージと取得中ログアウトによるモーダル終了・取得中止も成功。失敗ケースのUIは模擬応答を使い、実通信のタイムアウト・解除は既存ローカルWebSocket統合テストで確認する。

現在の履歴選択・起動境界は [focus-history-video.md](focus-history-video.md) を参照。種類別の50件枠は廃止し、取得候補と最終表示を分離した。

## Reaction通知の送信者フッター

kind:7にも既存のPostFooterを表示し、🎭だけを右端に配置する。他の投稿操作はdisabled表示ではなく描画しない。🎭はkind:7自身のpubkeyを既存UserInfoContextへ渡し、対象投稿の著者ではなくリアクション送信者を表示する。Reactionバッジと本文の動作は維持する。共通CSSをそのまま使い、通常／こたつテーマ、狭幅、詳細カードの固定フッターも共通化する。描画に伴う新規取得やReference機能は追加しない。過去の「フッターなし」はこの変更で置き換えた。

## kind:7自身への操作追加（2026-11-15）

通知のフッターをReply/Repost/Quote/Reaction/🎭へ統合した。4操作は通知イベント自身、Reactionバッジは元投稿を対象とする。Replyはroot7を保持する1111、Repostは16、Quoteは1、Reactionは7。通知と参照表示の判定、状態の対象kind/ID、保存復元、有限取得と検証は共通化し、通常TLへroot7のCommentや単独7を無条件に追加しない。[詳細・検証・制約](reaction-event-actions.md)を参照。
