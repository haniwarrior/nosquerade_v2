# 第1段階 実装・検証記録

現在の初回履歴はkind1/6/7合算の最新100件です。以下の当時の件数記録とは区別し、取得予算・遅延・新着の現行仕様は [focus-history-video.md](focus-history-video.md) を参照してください。

実施日：2026-10-21（日本時間）。アプリ名はnosquerade。実装先は `/Users/haniwar/nosquerade_v2/`。

## 実装前の調査

### 旧nosquerade

- `/Users/haniwar/nosquerade/index.html`：アプリ名、ヘッダー、中央タイムライン、既存アイコン参照。
- `/Users/haniwar/nosquerade/src/style.css:1`：基本色、本文フォント、最大820px・余白16px。
- 同`:47`：白いカード、角丸12px、余白12px、境界線#e6e6e9、上下10px、影。
- 同`:58`：日時帯（角丸8px、余白4px 8px、背景#f8fafc）。
- 同`:98`：本文16px、行高1.5、改行保持と折返し。
- `/Users/haniwar/nosquerade/src/ui/components/cardTop.js`：日時表示形式。
- `/Users/haniwar/nosquerade/icons/`：favicon・192px・512pxアイコンを新版public/iconsへ再利用。旧LICENSEの著作権表示を同梱。

CSSは必要な値と形状のみ参照して新規に分割実装。旧版の通信・認証・状態管理・DOM操作はコピーしていない。投稿入力・操作ボタン・ログインなどは今回の画面に含めない。

### Wayne's Note（現行ソースを優先）

- `/Users/haniwar/Wayne's Note/src/domain/relays.ts:12`：現在のDEFAULT_RELAYSは以下の3件（元アプリではread/writeともtrue）。
  - `wss://yabu.me`
  - `wss://nos.lol`
  - `wss://relay.nostr.wirednet.jp`
- `/Users/haniwar/Wayne's Note/src/adapters/browserStorage.ts`：手動リレー設定はlocalStorageの`wayne:relays:<pubkey>`に保存。公開鍵別。空配列も意図的な手動設定として扱う。不正形式や読み出し失敗は手動設定なしとして扱う。
- `/Users/haniwar/Wayne's Note/src/application/relaySettings.ts`：選択順は手動設定→NIP-07拡張の任意getRelays→デフォルト。拡張API不在・エラー・有効設定0件でデフォルトを適用。手動設定無視オプションもある。
- `/Users/haniwar/Wayne's Note/src/adapters/nip07.ts`：getRelaysは任意APIとして検出、タイムアウトと失敗に対応。
- `/Users/haniwar/Wayne's Note/docs/phase4.md:90`およびREADME.md：kind:10002は明示的な読込・承認による置換と公開保存。自動取得・自動保存はなく、上記の優先順には加わらない。
- `/Users/haniwar/Wayne's Note/src/application/social.ts`：ゲスト閲覧はデフォルトのreadリレーを使用。
- 過去のdocs/phase2.mdにはrelay.damus.ioが記載されるが、現行定数ではnos.lolへ変更済み。今回採用したのは現行の3件。

nosqueradeでは3件のURLだけを採用し、読み取り専用とする。Wayne's Noteの設定・アカウント・通信実装は利用しない。

## rx-nostrの確認根拠

npmレジストリで最新版を確認し、rx-nostr 3.7.8 / @rx-nostr/crypto 3.1.6を固定。v3公式文書とインストールされた当該バージョンのソース・型定義を照合した。

- https://penpenpng.github.io/rx-nostr/ja/v3/subscribe-event.html ：Forwardは同一subIdで継続し、unsubscribe/disposeで終了。EOSEでは終了しない。
- https://penpenpng.github.io/rx-nostr/ja/v3/reconnection.html ：標準の指数バックオフ＋ジッター、再接続時のREQ復元。
- https://penpenpng.github.io/rx-nostr/ja/v3/verifier.html ：verifierの設定。
- `node_modules/rx-nostr/src/config/config.ts` ：retry・検証・有効期限確認・NIP-11の設定。
- `node_modules/rx-nostr/src/rx-nostr/interface.ts` ：use、接続状態監視、unsubscribe/disposeの契約。
- `node_modules/rx-nostr/src/config/signer.ts` ：既定のNIP-07 signerを使わず、明示的な読み取り専用signerを設定。

1つのForward `{kinds:[1],limit:50}` を各リレーへ送る。履歴用と新着用の購読を二重化しない。再接続時も履歴は最大50件/リレーであり、無制限なsince範囲の履歴を要求しない。完全なオフライン区間の補完より負荷上限を優先する。

## 検証結果

- `npm run build`：TypeScript型チェックとVite本番ビルド成功。
- `npm test`：7件成功（状態管理6件と署名付きWebSocket統合試験1件）。
- 履歴3リレー相当150件のマージ→最新50件、降順、イベント全フィールド保持。
- 同一ID重複排除、kind:6除外、不正署名除外。
- ローカルWebSocket試験：接続1本/REQ1本、EOSE後のライブ受信、切断後の再接続時もREQ1本、再送履歴の重複なし。
- AUTHチャレンジに対する署名・投稿がないこと、stopを2回呼んでも安全、CLOSE送信と全ソケット終了を確認。
- 長時間相当の多数イベントによる表示・保留の件数上限、バイト上限を検証。
- 開発サーバーのHTTP 200を確認。
- Safariの実画面で3/3リレー接続を確認。日時と本文だけのカード表示、先頭での実投稿の自動追加、閲覧中の新着件数ボタン、ボタンでの反映を目視確認。
- Safariレスポンシブデザインモード320×740pxと1280px幅で検証。実投稿と長いURLの折返しを確認。
- 通信しないブラウザー検証画面で320px：scrollY 600→600、カード座標811→811、横溢れなし。1280px：scrollY 600→600、カード座標289→289、横溢れなし。どちらも自動追加・重複排除・実際の新着ボタン反映成功（反映後scrollY=0）。

## 制約・追加確認

- 実機iPhone/Android、各ブラウザーの網羅試験は未実施。スマートフォン幅はSafariのレスポンシブモードで確認。
- リレーの稼働・投稿取得数は外部サービスの状態に依存する。
- 長期切断中の50件超/リレー、保留200件超や4MiB超、64KiB超のイベントの完全保持は行わない。上限超過の保留は最新を優先し「以上」と表示する。
- 保存はメモリのみ。再読み込み時は最新の履歴から開始する。
- メディア埋込、URLリンク化、投稿種別による装飾、プロフィール取得は今回の範囲外。本文はReactの文字列として表示し、HTMLとして実行しない。
- 開発プレビューは検証後停止する。READMEの手順で起動できる。
- commit・push・デプロイは実施していない。
