# clientタグ表示とバックグラウンド警告（2026-10-29）

送信するkind:1へのタグ付与と公開鍵別ON/OFF設定は、後続の[clientタグ送信の記録](client-tag-publishing.md)を参照。本記録の受信・URL解決処理は変更していない。

## 解釈と表示

[NIP-89](https://github.com/nostr-protocol/nips/blob/master/89.md)のclientタグ（name/address/hint）と、kind:31990のNIP-01形式メタデータを参照する。名前はタグからそのままReactテキスト描画し、メタデータの名前へ差し替えない。自己申告のタグであり、実際の使用アプリやサイト所有者を証明する機能ではない。

- 対象は外側のkind:1とkind:6。Quote/Repost内側プレビューとkind:7は対象外。単独詳細で開いたkind:1は対象。
- 名前はtrim後非空、最大256文字、制御文字や双方向制御を拒否。タグがなければ行自体を作らない。
- 完全一致の重複タグは1つへ集約。異なるclientタグが複数あれば曖昧さを避け、名前を含めて表示しない。
- `31990:<64文字小文字hex公開鍵>:<識別子>`を解析する。識別子は空も許可し、コロンを含めて保持、最大512文字。アドレスが不正でも有効な名前だけは表示する。ヒントは既存のWSS検証を使う。
- 本文エリア末尾、フッターの手前に独立した`.post-client`を描画。11px・グレー・右寄せ・折り返し可。上margin/padding、枠、背景、影、下線を追加しない。リンク前後で同じ書体・行高。
- `PostBody`の文字列・tokens・content・tagsには触れない。こたつAAの対象に含めず、イベントID／行からの既存AA選択を維持。中間省略は本文だけに適用、client行は常に後続する。詳細では既存の本文スクロール領域内に置き、固定ヘッダー／フッターは変更しない。

## URL解決

`clientInfo/query.ts`で現在のreadリレーと、安全性検証・共有の生涯8ヒント枠を通った一時リレーヒントを候補にする。ヒントはデフォルトへ保存しない。接続は既存rx-nostr 3.7.8プールを共有する。

1. kind:31990を`authors`と`#d`で限定して取得する。
2. 接続側の既存`verifiedEvent`でID・署名・サイズ・時刻を検証。kind・著者・最初のdタグ・期限を再確認し、取得範囲で最新を選ぶ。同時刻は小さいIDを優先する。選択イベントも署名・IDを再検証する。
3. JSONオブジェクトの`website`を検証する。URLがなければ、検証済みの該当kind:31990が存在する場合だけ同じ著者のkind:0を取得し、同じ方法で最新の`website`を調べる。descriptorが未発見の場合、無関係な公開鍵のプロフィールをアプリ扱いしない。
4. `web`タグやテンプレート、クライアント名からURLを推測しない。検索エンジン・HEAD・リンク先の事前fetchは使わない。

HTTPS限定。資格情報・制御文字・バックスラッシュ、単一ホスト名、localhost／local等のローカル名前空間、全IPリテラル（公開IPも含む）、IPv6、URL正規化でIPになる整数／16進形式を拒否する。DNSの実際の解決先を事前検査・固定する仕組みは持たず、任意ドメインの将来のDNS変更まで保証するものではない。

検証済みURLがあるときだけ通常の`a target="_blank" rel="noopener noreferrer"`になる。クリック処理やクリック起点のREQは設けない。未解決・失敗・安全なURLなしは名前だけのspanとし、警告や待機表示は追加しない。

## キャッシュと通信上限

- アドレス単位の共有LRU。結果は5分、URLなし／失敗は1分。128件・キーとURLと固定オーバーヘッドを含む概算128KiBを上限に古いものから破棄。
- 同一取得中の要求を共有。能動ジョブ1件、待機16件。待機が満杯なら名前だけ表示し、無制限に溜めない。
- 各ジョブは最大4リレー（有効なヒントを優先し、残りをreadリレー順）。read設定が多数ある場合も全リレーへ無制限に展開しない。そのため、候補外のリレーにしか情報がなければリンク化できない。
- 最大2段階（31990→必要時0）、各リレー各段階limitは最大3。最大8 REQ、同時の追加購読は最大4。2段階を通じ合計8秒以内のdeadline。NIP-11待機（最大1.5秒）も含む。リレー未応答でも無限再試行・ポーリングはしない。
- NIP-11は既存Registryのキャッシュ／共有getOrFetchを利用。公表されたmax_subscriptions／max_message_length／max_subid_length／max_limitを参照し、既存のタイムライン計画、受信Reaction、自分のReaction復元と対話取得用の余裕を残せない場合は任意のclient取得を省略する。情報が取れない場合は既存REQサイズのフォールバックを使用し、実際のCLOSED拒否でも終了する。
- EOSE（backward request完了）、CLOSED、エラー、deadline、キャンセルで購読解除。rx-nostr既存の接続解放・バックオフに任せ、常時購読や独自再接続ループは追加しない。
- attribution行が表示範囲＋100pxへ入った時だけ開始。画面外／タブ非表示・設定表示・詳細表示による背後の非活性化で不要な要求を中止。共有要求は最後の利用者が離れた場合だけ中止。キャッシュ済みでもクリック起点の取得はない。
- アカウント変更、フォロー購読対象変更、readリレー変更、クライアント停止でclientジョブとキャッシュをクリア（同一対象の再通知ではクリアしない）。中止済み応答はキャッシュとUIへ反映しない。

## 警告の整理

`App.tsx`のReaction受信レポートをタイムラインに自動表示していた箇所を除去。通常画面の細かなリレー警告を増やさず、投稿がない場合のreadゼロ／全取得不能／待機など最低限の空状態は維持。

`RepostSettings.tsx`で設定トップへ直接出ていた`ownReactions.notice`を除去。内部noticeとsubscribeは保持し、リレー設定内の`ReactionDiagnostics`の折りたたみ欄で確認できるようにした。受信Reactionのreportも同欄へ渡す。タイムラインのリレーエラーは従来の「使用中の接続先」に残す。

明示的なフォロー再取得やkind:10002の候補確認に伴う部分取得の注意、設定保存エラー、ログイン失敗、投稿・リアクション送信失敗、こたつ設定保存失敗は維持。共通の警告コンポーネントや通信側のエラー記録・制限を削除していない。

## 変更ファイル

- `src/clientInfo/data.ts`：タグ・アドレス・website検証
- `src/clientInfo/query.ts`：有限の2段階取得・検証・NIP-11制約
- `src/clientInfo/repository.ts`：有界キャッシュ・共有・中止
- `src/clientInfo/visible.ts`：表示範囲・タブ非表示に応じた要求管理
- `src/components/ClientAttribution.tsx`：独立したmetadata行とネイティブリンク
- `src/components/PostCard.tsx`、`src/App.tsx`、`src/main.tsx`、`src/nostr/client.ts`：既存UI／接続の統合
- `src/components/ReactionDiagnostics.tsx`、`AccountPanel.tsx`、`RepostSettings.tsx`：警告配置整理
- `src/styles/post-card.css`：client行だけのスタイル
- `tests/client-tag.test.ts`、`tests/client-tag-network.test.ts`：解析・表示・可視範囲・キャッシュ・ローカルWS検証

## 検証

追加テストはタグの重複／競合、危険URL、Reactによる安全な描画、対象kindと外側のみの配置、リンク属性、AAの安定性、キャッシュ共有／期限／上限、待機上限、キャンセル、可視範囲とタブ非表示を確認する。

ローカルWebSocketで、実際のauthors/kinds/#d/limit、最新イベント選択、不正署名・ID・著者・dタグ・期限の除外、kind:0フォールバック、接続共有、一時ヒントとデフォルト非変更、NIP-11の容量／REQ制約、4リレーファンアウト、EOSE／CLOSED／timeout／abort時の終了、リレー・アカウント変更によるキャッシュ破棄を確認。公開リレーへのテスト投稿や実拡張の署名は行わない。

最終確認：`npm test`は216件成功（既存202件＋追加14件、失敗0）。`npm run build`成功。`git diff --check`成功。

Safari WebDriverの起動を試したがこの環境では起動せず、Safariの実画面（PC・320px）およびiPhone実機の検証は未実施。自動テストはReactのサーバー描画、可視範囲通知の模擬、ローカルWSであり、実ブラウザーの折り返し・省略展開・モーダル本文スクロール・下端描画の保証にはならない。最近のSafari修正に関するroot/body/背景レイヤー、スクロールロック、こたつCSSは変更していないが、実機の継続確認は必要。
