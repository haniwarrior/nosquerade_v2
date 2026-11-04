# kind:1／1111へのclientタグ付与

## 投稿と設定

[NIP-89のclientタグ](https://github.com/nostr-protocol/nips/blob/master/89.md#client-tag)に従い、通常・Reply・Quoteの新規kind:1、およびNIP-22返信の新規kind:1111へ次のタグを付与する。アプリ名・アドレス・リレーヒントは指定どおり固定し、kind:31990自体を作成・送信しない。

```json
["client", "nosquerade", "31990:f08a93704245801d7e5e6377f878e9c3ea2dfdf7419dc89efcf2b5d7a5f627d9:nosquerade", "wss://relay-jp.haniwar.com"]
```

設定トップの「投稿にクライアント名を付ける」は既存のこたつ・ブロードキャストと同じswitchクラスを使う。初期値ON。`Preferences`経由で`nosquerade:include-client-tag:<公開鍵>`へJSON booleanを保存し、未保存・不正データ・読み取り失敗ではONへ戻す。ログイン・アカウント変更時に現在の公開鍵の設定を復元し、ログアウト時は既定値へ戻す。未ログイン操作は保存しない。

保存失敗では状態を切り替えず、設定行に専用エラーを表示する。設定変更だけで署名・送信・本文変更・購読再構築は行わない。

## 共通生成と署名

`src/compose/controller.ts`の共通`send()`を拡張した。フォームごとの分岐や、Reply／Quote生成関数の変更はない。

- 既存`composePayload`と添付の`imeta`生成後、新しく署名する場合だけ`postClientTags`を呼ぶ。
- helperはclient以外のタグと順序を維持し、既存clientタグがあっても重複しないよう整理する。ONなら指定タグ1件、OFFなら0件。入力配列や固定定数を変更せず、新しい配列を使う。
- 本文、引用URI、NIP-10のe/p、NIP-27参照、q、imeta、emoji等を変更しない。下書きにclient情報を追加しない。
- 追加タグを含めたサイズ検査後、NIP-07へ渡す。拡張へ渡すデータは従来どおりcloneし、署名結果のkind・著者・本文・タグ・時刻・ID・署名の一致確認も維持する。
- kind:6のRepost、kind:7のReaction、補助削除、Blossom認可の各生成・署名経路には適用しない。Repostの元イベントをブロードキャストするときも、既存のID・署名・タグをそのまま送る。

## 失敗と再送

再送キャッシュの一致判定は、公開鍵・本文・既存の返信／引用／添付タグを使い、client設定は含めない。署名済みキャッシュに一致する場合は、タグを組み直さず、そのイベントを再利用する。

そのため、ONで署名後に送信失敗→OFFへ切り替え→再送した場合でも、ONで署名した元のタグ・時刻・ID・署名を維持する。OFF→ONも同様。署名待ち中に設定が変わっても、その署名要求のテンプレートは変更しない。変更は次に新規署名する投稿へ反映する。

本文・対象・添付の実変更、アカウント／writeリレー変更などによる従来のキャッシュ破棄方針は変更しない。署名が完了していない拒否・不正結果には再送イベントがないため、次の署名時の設定を使う。送信先と肯定的OKによる成功判定も維持する。

## 変更ファイル

- `src/compose/clientTag.ts`：固定タグと新規kind:1／1111共通の付与helper
- `src/compose/controller.ts`：設定状態・復元・保存と、共通署名前付与・再送整合
- `src/account/preferences.ts`：公開鍵別booleanの保存／読み取り
- `src/components/RepostSettings.tsx`：設定トップの既存スイッチ形式で追加
- `tests/client-tag-publishing.test.ts`：新規の付与・設定・署名・再送回帰テスト
- `tests/compose.test.ts`、`tests/upload-queue.test.ts`、`tests/video-upload.test.ts`：既定ONの期待値と添付タグ検証を更新
- `README.md`、`docs/client-tag-display.md`：送信設定への説明・参照を更新

## 検証

ローカルの固定テスト鍵、模擬NIP-07、模擬publisherで以下を検証する。公開リレーへの投稿、実拡張への署名要求、kind:31990の発行は行わない。

- 指定タグの完全一致、最大1件、入力タグ不変
- 通常／Reply／QuoteそれぞれONとOFF、署名前テンプレートと署名済みイベントの一致
- 本文・NIP-10／NIP-27／q／p・添付imetaの保持。helperではemojiを含む既存タグの保持も確認
- 公開鍵別保存・復元、再生成したControllerの復元、ログアウト・切替、既定ON、不正保存データ、保存失敗
- 通常／Reply／Quoteそれぞれ、失敗後ON→OFFとOFF→ONでも同一ID・同一署名を再利用。次の新規投稿は変更後の設定を使う
- 署名待ち中の切り替えでもテンプレート／署名済み再送イベントを変更しない
- 拡張がclientタグを削除して返した署名結果を拒否
- kind:6・kind:7にタグを追加せず、ブロードキャスト元イベントも不変
- 設定スイッチの文字列、checked状態、保存失敗表示のReact描画

`npm test`：232件すべて成功（今回追加16件）。`npm run build`：成功。`git diff --check`：成功。受信表示・クライアント情報取得／キャッシュ、こたつAA、背景、モーダル、スクロール処理は変更しない。

## kind:1111対応（2026-11-04）

前回はComposerControllerでpayload.kind===1の場合にだけhelperを呼び、NIP-22を対象外としていた。kind:1/1111の生成経路で共通のpostClientTagsを呼ぶ方式へ変更。NIP-22のE/K/P/e/k/pと添付imetaの生成後、新規署名前にだけ付与する。kind:6/7は別の既存経路のままで対象外。署名済み再試行はこの処理を通らず、設定変更後も元のkind・tags・ID・sigを維持する。署名拡張がclientタグを削除した場合も既存の完全一致検査で拒否し、下書きを保持する。受信表示は [client-tag-display.md](client-tag-display.md) を参照。

検証：`npm test` 360件成功（今回9件追加）、`npm run build`成功（既存の500kB超チャンク警告のみ）、`git diff --check`成功。公開リレーへのテスト投稿は行わず、署名済み模擬イベント・ローカルWebSocket・Reactのサーバー描画テストを使用。実ブラウザーでの今回のvia表示は未確認。
