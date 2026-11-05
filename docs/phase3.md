# 第3段階：ログイン・リレー設定・フォロー取得

実装・検証日：2026-10-22。既存の第1・第2段階を拡張。旧版とWayne's Noteは変更せず、通信・状態管理コードは流用していない。commit・pushは実施していない。

## 調査と採用仕様

Wayne's Noteの参照元：

- `/Users/haniwar/Wayne's Note/src/application/relaySettings.ts`
- `/Users/haniwar/Wayne's Note/src/adapters/browserStorage.ts`
- `/Users/haniwar/Wayne's Note/src/domain/relays.ts`
- `/Users/haniwar/Wayne's Note/src/application/notebook.ts`
- `/Users/haniwar/Wayne's Note/src/domain/nostr/events.ts`

手動設定 → 任意のgetRelays() → デフォルトの優先順位、公開鍵単位の保存、手動のサーバー読込を参考にした。空配列の手動設定も有効。デフォルト3件は変更していない。旧版はカード・淡い背景・角丸・青色ボタンのデザイン参照のみ。

仕様根拠：

- [NIP-07](https://github.com/nostr-protocol/nips/blob/master/07.md)：getPublicKey。getRelaysは実装差があるため任意扱い。
- [NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md)：kind:10002のrタグ。マーカー省略はread/write両方。
- [NIP-02](https://github.com/nostr-protocol/nips/blob/master/02.md)：kind:3のpタグ。最新版のリスト全体を採用する。
- [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)：置換可能イベントはcreated_at最大、同時刻はID辞書順最小。

rx-nostr 3.7.8 / @rx-nostr/crypto 3.1.6を維持。installed API/typeと実WebSocket試験に基づき既存プールを再利用した。npub変換用に既存の間接依存@scure/base 2.4.0を直接依存へ追加。その他の依存更新なし。

## 実装

### 認証と保持

`src/account/nip07.ts`、`preferences.ts`、`controller.ts`で管理。保存するのは公開鍵と復元希望のみ。復元時に拡張のgetPublicKeyで一致を確認し、不一致ならゲストへ戻す。秘密鍵・署名・送信処理は追加していない。拡張なし、拒否、不正鍵、15秒タイムアウト、保存失敗を表示する。

アカウント切替・ログアウト時に要求を中止し、フォロー・サーバー候補・設定ドラフトを破棄する。非同期応答には世代とAbortSignalの照合を行う。設定保存・手動取得でも拡張の鍵を再確認する。NIP-07には汎用のアカウント変更通知がないためポーリングはしない。別タブのセッション変更は安全側でログアウトする。ストレージ削除失敗時は、再読込で復元される可能性を警告する。

### リレー設定

`src/account/relays.ts`でWSS URLとread/writeを検証する。最大8件、重複・認証情報・不正URLを拒否。公開鍵別キー`nosquerade:relays:<pubkey>`へ保存する。空リストやread無効の設定も維持する。保存成功後のみ接続へ反映する。

`src/nostr/client.ts`の同じrx-nostrにsetDefaultRelaysを適用する。設定が同一なら何もしない。タイムラインのReact再レンダリングでは購読を作らず、既存Reply検索も独立して完了・中止できる。write設定は将来用の保持のみで、書込み・AUTH署名は行わない。

### kind:10002 / kind:3

`src/nostr/replaceable.ts`で本人のauthors・単一kind・limit:3を指定するBackward要求を発行。各リレーのEOSEまで待って検証済み最新1件を選ぶ。最大8秒、完了・中止時に購読解除する。複数イベントのリストを結合しない。タイムアウトで得られた最新版は部分結果と表示する。未検証イベントしかない応答を未登録と断定しない。

kind:10002はユーザーのボタン操作時のみ、現在のreadリレー＋既知のデフォルト3件へ並行照会する。read設定が空でも発見できる明示的なブートストラップであり、接続先へ恒久追加しない。Wayne's Noteの選択済みリレーでの手動読込を基本に、設定先だけでは見つからない場合に備えて既知リレーを同時利用する設計判断とした。全Nostr上の最新版を保証するものではない。

候補は最大32件まで表示・編集し、不正タグ・URLの除外件数を示す。適用上限は8件。現在の接続はプレビュー中に変更せず、明示的適用で手動設定として保存する。サーバー保存ボタンはない。

kind:3はログイン後とリレー設定変更後に各1回、以降は手動再読込のみ。現在のreadリレーだけを使用する。readが0件なら問い合わせず説明を表示し、デフォルトへ勝手に戻さない。有効なp公開鍵を重複排除して状態保持。未登録、登録済み空リスト、通信失敗を区別する。本文サイズ上限はkind:3のみ512KiB、他は既存64KiB。全件を状態に保持しつつ一覧UIは100件ずつページ表示する。プロフィール取得はない。

### UI

`src/components/AccountPanel.tsx`、`src/styles/account.css`を追加。ヘッダーにログイン・設定・フォロー・ログアウトを配置。npubは省略せず折り返す。設定・一覧は中央1カラム内で表示し、スマートフォンではリレー行を縦方向に整理する。タイムラインカードの投稿者非表示、Reply、PostDisplayStateを維持。ヘッダー高さに新着ボタン位置を追従させる。

## 変更ファイル

- 新規：`src/account/{controller,events,nip07,preferences,relays}.ts`
- 新規：`src/nostr/replaceable.ts`、`src/components/AccountPanel.tsx`、`src/styles/account.css`
- 変更：`src/main.tsx`、`src/App.tsx`、`src/nostr/client.ts`、`src/nostr/config.ts`、`src/timeline/store.ts`、`src/styles/layout.css`
- 新規テスト：`tests/account.test.ts`、`tests/account-network.test.ts`、`tests/accounts.html`、`tests/accounts.tsx`
- 更新：`package.json`、`package-lock.json`、`README.md`、本記録

## 検証結果

- `npm test`：29件成功（既存18件＋追加11件）。
- `npm run build`：TypeScript・Vite本番ビルド成功。
- `git diff --check`：成功。
- 追加テスト：設定優先順位、空手動設定、npub往復変換、復元鍵不一致、拒否・不正鍵・タイムアウト、アカウント分離、遅延応答無効化、サーバー候補の明示適用、保存失敗、未登録・空・失敗の区別。
- ローカルWebSocket＋実rx-nostr＋署名付きイベント：最新・同時刻ID選択、別著者・不正署名除外、authors/kind/limit、CLOSE、ブートストラップ一時利用、read0、同一設定で接続増殖なし、設定変更中のReply完了、旧ソケット解放、writeのみ接続しないことを確認。
- Safariの通信しないfixtureでPCおよび幅320pxを確認。ログイン、フォロー件数、手動設定編集・追加・保存、kind:10002プレビュー中の接続維持、明示適用、A/B切替、A設定の復元、ログアウトを操作した。自動kind:10002取得がないことも要求カウンターで確認。
- 既存のタイムライン並び順・重複排除・保留、Reply判定・キャッシュ・非同期競合・購読解除・位置保持関連テストも成功。

## 未確認・制約

実際のNIP-07拡張での許可ダイアログと公開リレー上の本人kind:3/10002取得は、この段階では未検証。実アカウントの権限操作は実施していない。スマートフォン実機は未確認で、Safariの幅320pxによる表示確認。これらは手元の拡張・実機で確認が必要。

最新イベントは問い合わせ先と時間内に取得できた範囲に限定。リレーのデータ欠落、切断、サイズ上限により完全取得は保証しない。kind:3の失敗時は既存一覧を維持し、取得不可を未登録と断定しない。NIP-07の遅延した許可ダイアログ自体はブラウザー拡張側のUIであり中止できないが、アプリは中止後の結果を採用しない。

手動・明示適用リレーはWSS形式を検証するが、公開DNS限定の自動Replyヒントとは異なり、ユーザーが指定するローカルWSSも許容する。安全でない自動ヒントの制約は従来どおり維持する。

後続UI変更でログインはホーム、ログアウトは設定トップ末尾、ヘッダーは⚙️へ移動。認証基盤は本段階の実装を維持し、現在の配置は [auth-ui.md](auth-ui.md) を参照。
