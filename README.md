# nosquerade

Nostr kind:1のタイムライン閲覧アプリ（第1段階）。React + TypeScript + Vite + rx-nostr。

## 起動

```sh
cd ~/nosquerade_v2
npm install
npm run dev
```

ブラウザーでViteが表示するURLを開く。スマートフォンから同一LANで試す場合は `npm run dev -- --host 0.0.0.0` を使い、MacのLANアドレスと表示されたポートで開く。

```sh
npm run build
npm test
```

Node.js 24.3.0で検証。依存バージョンはpackage-lock.jsonに固定。rx-nostr 3.7.8 / @rx-nostr/crypto 3.1.6を使用。

## 通信と保持

- デフォルトは wss://yabu.me / wss://nos.lol / wss://relay.nostr.wirednet.jp のみ。
- 各リレーに接続1本・Forward REQ 1本。フィルターは `{ kinds: [1], limit: 50 }`。初回履歴と新着受信を同一購読で扱うので、2つの購読の切替による取得の隙間がない。EOSE後も購読を続ける。
- 50は各リレーへの履歴上限。起動前の履歴はマージして新しい50件まで保持。起動秒以降のイベントはリアルタイムとして追加するため、初期化中に50件を超える場合がある。
- 再接続はrx-nostr標準の指数バックオフ＋ジッター（初期1000ms、連続5回まで）。独自再接続ループや定期再取得なし。再接続では最新50件を再要求し、保持中ID・最近2000IDで重複排除。
- 表示最大200件、保留最大200件。各リストはイベントJSONのUTF-8換算4MiB以内。ID履歴は最大2000個。64KiBを超えるイベント、および負値・非整数・10分を超える未来時刻は受け付けない。署名とIDは公式crypto verifier、フィルター一致・有効期限はrx-nostr標準で検証する。
- 先頭（scrollY <= 8px）では自動反映。閲覧中は表示配列に挿入・削除せず新着を別バッファへ保留。新着ボタンはレイアウト高さ0の固定領域に表示するため本文を押し下げない。ボタンで先頭へ戻って反映する。スクロールで先頭へ戻った場合も保留を反映し、自動反映を再開する。
- 保留上限を超えると新しいものを優先し「以上」と表示。表示上限を超えた古い投稿や、切断中に各リレーで50件を超えて流れた投稿の完全な回収は保証しない。無制限な履歴取得は行わない。
- NIP-07、kind:0、kind:10002、投稿、AUTH署名、設定の永続化は実装しない。NIP-11のリレー情報確認はrx-nostr標準で許可する。
- 通信クライアントはReactの外側で1回生成。再レンダリング・StrictModeのEffect再実行では生成しない。pagehideとHMR破棄時にunsubscribeとdisposeを実行。bfcache復帰時は1回再接続する。

## 構成

- `src/nostr/config.ts`：接続先・取得と保持の上限
- `src/nostr/client.ts`：rx-nostr購読と検証・解放
- `src/timeline/store.ts`：並び順・重複排除・表示と保留
- `src/components/PostCard.tsx`：日時と本文（Reactによる文字列表示）
- `src/App.tsx`：一覧・接続状態・新着反映
- `src/styles/`：トークン、基本、配置、カード
- `tests/`：状態テスト、署名付きイベントのローカルWebSocket試験、ブラウザー表示検証

`/tests/browser.html`はVite開発時の通信しない表示検証画面。本番ビルドには含まれない。「位置保持を検証」→実際の「新着1件を表示」→「反映結果を検証」で位置と反映を検証する。

## 参照と検証記録

詳細は `docs/phase1.md`。旧版・Wayne's Noteは読み取り専用で調査し、通信処理や状態管理のコードは流用していない。旧版から再利用したものは `public/icons/` のアプリアイコンのみ。
