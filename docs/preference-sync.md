# アプリ設定の端末間同期

ログイン後、設定トップの「メディアアップロード」の下の区切り線に続く「設定を同期する」で、「リレーから読み込む」または「リレーに保存する」を選ぶ。確認ダイアログで確定したときだけ処理する。キャンセルやEscapeでは設定を変更せず、署名・通信もしない。起動・ログイン・設定変更・復帰による自動同期はない。

**設定は公開される。** リレーURL、Zap額、カスタムリアクションのURLも第三者が読める。使用中またはアプリ内設定のリレーURLにクエリがあれば、保存全体を署名前に中止する。URLのパスなどに秘密情報を含めないこと。

## イベントと許可リスト

本人のkind:30078に `["d","nosquerade_preference"]` を1個付ける。contentは次のような平文JSON文字列。バージョン番号は持たない。sfx-songの購読・表示条件には加えない。

```json
{
  "relayMode": "app",
  "appRelays": [{"url": "wss://relay.example", "read": true, "write": true}],
  "privateSave": true,
  "includeClientTag": true,
  "emptyRepostContent": true,
  "broadcast": false,
  "defaultReaction": "🌱",
  "defaultSats": 21,
  "warningSats": 1000,
  "customEmojiLoaded": false,
  "replyScope": "all",
  "replyIncludeOwn": true,
  "mentionScope": "all",
  "mentionIncludeOwn": true,
  "replyWithComment": false,
  "mediaServer": "https://cdn.nostrcheck.me",
  "imageQuality": 2
}
```

- `relayMode` は `app` または `nip65`。どちらでも `appRelays` はアプリ内の一覧。既存のWSS URL、重複、read/writeの検証を適用し、不正行があれば一覧全体を維持する。kind:10002原本は含めない。
- `privateSave` は新規ブックマークの非公開設定のみ。登録内容と順序は同期しない。
- `defaultReaction` はUnicode絵文字または `{shortcode,url,coordinate?}`。セット全体を含めない。Zap額は各1～100,000,000 satsの整数。
- 返信・メンションの範囲は各 `all`、`following`、`own`、`none`。自分宛ての例外は独立した真偽値。アップロード先は既存の3候補、画像縮小は整数1～4。
- `src/preferenceSync/data.ts` の17項目だけを組み立て、リレー行とリアクションも許可フィールドから作り直す。ストレージ全体を走査しない。ミュート、復号済みデータ、低評価、鍵、認証、履歴、プロフィール、こたつ、下書きなどは読み出して送らない。

## 通信と失敗時の動作

1. 保存時は既存のアカウント署名枠、NIP-07／NossKeyのSigner、共有publisherを使う。署名前後に本人と署名結果を検証し、操作時のwrite先から1件以上の肯定OKで成功。署名前に64KiBから署名等の余裕1KiBを引いた上限を適用。署名後も64KiBと既知のNIP-11制限を確認する。
2. 復元時は変更前のread先へ本人、kind、#dを指定して有限取得する。共有プールで最大8リレー、8秒、各limit最大3。署名、ID、著者、日時、期限、サイズ、dタグを検証し、部分応答でも有効候補のcreated_at最大、同値ならID最小を使う。全応答で未発見の場合と通信失敗を区別する。
3. 最新候補のJSONが壊れている場合は適用を中止する。欠落・未知項目は維持し、不正値と保存失敗は他の有効項目から切り離す。既存の各設定処理で保存・反映し、部分失敗を通知する。一括ロールバックは行わない。
4. kind:10002への切り替えには既存のリレー探索と検証済み保持版を使う。有効な原本を得られなければ現在の利用方式を維持し、部分失敗を通知する。10002は公開しない。有効なread先が変わった場合などは通常の接続・フォロー更新が走る。
5. `customEmojiLoaded` は本人の検証済みで未失効の10030があるかを表す。trueならリレー設定反映後に10030と参照先30030を既存手順で取得する。最大12セット、256絵文字、256KiB、45秒。未発見・失敗・上限到達は完全成功として扱わない。falseなら現在のアカウントの端末内定義だけを消す。欠落時は維持する。
6. ログアウト、アカウント変更、pagehide、HMRで進行中の処理を中止する。同期専用DB・専用リレー・常時購読・自動再試行はない。直近に観測した本人の時刻だけをメモリで参照し、同一秒の連続保存でも時刻を進める。別端末との同時更新や未応答リレーを含む最新版は保証しない。

## 再現方法

`npm test` で署名済みfixture、模擬Signer、ローカルWebSocketを使用する。UIは `npm run dev` が表示するURLに以下を付ける。

- `/tests/preference-sync.html` で320／375／1280pxの通常・こたつ両テーマを検証する。見出しはメディア設定と同じh3、実行ボタンはリレー保存と同じ配色。手動確認には `?width=375&manual` を付け、こたつの場合はさらに `&kotatsu` を付ける。幅はブラウザー側で指定する。
- `/tests/swipe-menu.html?width=375&actions` と末尾に `&kotatsu` を付けた画面でコピー通知を確認する。
- `/tests/bookmarks.html?width=375` でブックマーク解除を確認する。

実アカウントでの署名、公開リレーへのテスト投稿、実機での端末間同期は自動試験に含めない。

## 保留中のバッジ

[バッジの保留](badges.md)は別の d を使用する本人宛て暗号化自動同期。平文の設定JSONには含めない。
