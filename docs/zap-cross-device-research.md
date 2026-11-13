# Zap 第5段階A：別ブラウザ・別端末での状態復元 調査・設計

調査日：2026-11-12（JST）。対象：nosquerade v2、開始ブランチ `main`、HEAD `17b4ef5`。開始時の作業ツリーはクリーン。これは第5段階Bの設計資料であり、以下の「提案」は未実装・未承認の仕様である。

## 1. 結論と前提

**条件付きで実現可能。送信履歴なしで発見した公開レシートを、現行第4段階と同じ根拠で検証することはできない。**

署名済み9734をdescriptionから復元し、本人の公開鍵・投稿・受取人・金額・BOLT11・description hashの整合性を検査できる。一方、送信当時のLNURLサービス公開鍵や、当時callbackから返された請求書との完全一致はローカル履歴なしには確認できない。現在のkind:0と初期LNURL応答を使う方式は、「現在取得した公開情報に一致する発行元の表明」を確認する方式であり、過去の鍵の対応関係を復元する方式ではない。

推奨は **既存送信履歴を維持し、公開由来の証拠を別形式で保存、共通の表示索引へ統合する構成**。探索は有限な `#P` と表示投稿の `#e` の組合せ。異なる根拠を内部で区別し、未確認を未払いとして扱わない。同じ金色表示に含める信頼水準は第5段階B着手前に決める必要がある。

NIP-57の発行サービスは支払成立を表明する主体であり、レシート／preimageが独立した第三者にLightningネットワーク上の決済成立を完全証明するわけではない。[NIP-57 Appendix E](https://github.com/nostr-protocol/nips/blob/master/57.md#appendix-e-zap-receipt-event)

## 2. 一次資料

今回取得した現行一次資料。オンライン仕様は更新され得るため、B実装時にも再確認する。

- [NIP-57](https://github.com/nostr-protocol/nips/blob/master/57.md)：A（9734）、E（9735）、F（照合）、G（zapタグ）。
- [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)：署名対象、タグの索引、REQ／EOSE、置換可能kind:0。
- [BOLT11](https://github.com/lightning/bolts/blob/master/11-payment-encoding.md)：署名、s/p/h、金額、feature、期限。
- [LUD-06](https://github.com/lnurl/luds/blob/luds/06.md)：初期応答とcallbackの区別。
- [LUD-16](https://github.com/lnurl/luds/blob/luds/16.md)：Lightningアドレスから初期情報URLへの変換。

NIP-19のnote/neventは今回の探索・署名照合の必須要素ではない。hexの投稿ID／公開鍵で処理できる。新しい識別子復号器を作る必要はない。

## 3. 現在の実装構造【コードで確認】

| ファイル・実在するAPI | 現在の責務・制限 |
| --- | --- |
| `src/zap/controller.ts` `ZapController.start/submit/execute` | 受取人と最新kind:0を確認、LNURL初期情報を再取得、共通Signerで9734を署名。callback前にZapRecordを永続化し、検証済み請求書を追加保存。送信するのはcallbackへのHTTP要求であり、9734をリレーへ公開しない |
| `src/zap/data.ts` `zapRecipient/zapEndpoint/zapResponse/checkedZapRefresh` | 対象投稿の受取先、lud16優先・lud06 fallback、HTTPS URL・BIP340鍵・初期応答検査。再取得時はendpointとnostrPubkeyを固定し、動的callbackは許容 |
| `src/zap/payment.ts` `verifyDescriptionInvoice/verifyInvoice` | bitcoinjs/bolt11 1.4.2による共通BOLT11検証。`verifyInvoice`は送信JSONとのh照合。`historical=true`は現在時点の請求書期限切れだけを許容し、支払用の経路とは区別 |
| `src/zap/history.ts` `ZapRecord/loadZapHistory/writeZapHistory/upsertZapRecord` | アカウント別、最大7日・50件・256KiB。request、requestJson、invoice、endpoint、サービス鍵、receiptなどを保存。request IDで重複排除、既存証拠を未確認試行より優先 |
| `src/zap/receipt.ts` `verifySavedZap/verifyZapReceipt/sameZapEvent` | 保存済み送信記録を暗号学的に再検証し、その記録と9735を照合する。独立した公開レシート検証APIは存在しない |
| `src/zap/receiptStore.ts` `ZapReceiptStore` | 検証済みZapRecordをproofsに保持。起動・アカウント／read変更・表示復帰で復元／有限取得。非表示・ログアウト・切替はabort＋epoch。`confirmed(target,kind)`は本人・期限・receiptを検査 |
| `src/nostr/zapReceipts.ts` `zapReceiptQuery` | ローカル記録起点の `kinds:[9735], authors:[記録したサービス鍵], #e, #p, since`。#Pは要求しない。rx-nostr既存接続を共有 |
| `src/main.tsx`／`src/nostr/client.ts` | 単一StoreとControllerを作成し、Controller.changedをStoreへ通知。既存visibilitychange／pagehide／pageshow／storageと連携、bfcache復帰後は再作成されたクライアントへ委譲 |
| `src/zap/context.ts`／`ZapIndicator.tsx` | `ZapReceiptContext`で共通Storeを参照し、confirmedをdata-stateへ反映。現在はconfirmedでも、現在のLNURL対応判定がsupportedでなければボタン自体はhidden |
| `src/account/preferences.ts` | `zapHistory/saveZapHistory`はlocalStorageの `nosquerade:zap-history:<owner>`。金額設定は別キー。真偽値paidだけを信用しない |
| `src/profile/repository.ts` `ProfileRepository` | `getInfo/peek/peekEvent/subscribe`、同一公開鍵の要求統合、優先度付き単一通信。通常成功5分、refresh30秒等の再取得抑制。256件／256KiB／待機32 |
| `src/profile/query.ts` `profileEventQuery` | 既存rxでkind:0・authors指定、limit:3、8秒。最新イベントを選び、EOSEが全宛先で完了したかを返す |
| `src/profile/database.ts` `ProfileDatabase` | `nosquerade-profiles` IndexedDBへ検証済みkind:0等のキャッシュスナップショットを保存。プロフィール履歴／過去サービス鍵の証明DBではない |
| `src/zap/repository.ts` `ZapRepository.lookup/confirm` | 共有プロフィール取得→初期LNURL GET。HTTP同時2、待機32、5秒、応答64KiB、キャッシュ256件／256KiB。成功5分・非対応1分・失敗15秒。confirmは初期GETを再確認 |

共通ネットワークは `createTimelineClient` のlazy接続、disconnectTimeout:100ms、標準の指数再接続（最大5回）、`verifiedEvent` verifierを利用し、AUTHはSignerへ渡さない。`verifiedEvent`はID・署名・タグ構造・未来600秒以内・通常64KiBなどを検査する。期限切れは各経路のisExpiredでも拒否する。

### 現行取得の実際の予算

`RECEIPT_LIMITS`は最大4リレー、一時宛先2、1リレー2 REQ、1 REQ25イベント／64KiB、合計100イベント／512KiB、各4秒・全体10秒。共有RelayHintBudgetは累計8一時宛先。EOSE／CLOSED／timeout／abortで解除する。

NIP-11の既存キャッシュからmax_subscriptions、max_message_length、max_limit、max_subid_lengthを参照。通常readリレーではタイムライン分割数＋6枠、臨時宛先では4枠を基準に余裕を判定する。全件／全宛先を扱えなければcomplete:false。独立した新しい常時クライアントを作る必要はない。

## 4. ローカル履歴への依存【コードで確認】

`verifySavedZap`は次を要求し、公開レシートだけを渡しても検証は成立しない。

- owner／target／kind／recipient／endpoint／nostrPubkey／作成時刻／stateが有効なZapRecord。
- 保存期限内の、本人署名のkind:9734。contentは空文字、kindは1/1111、amountは1000以上・1000の倍数、k/e/p/amount/lnurl/relaysの一致。a/Pタグ付き9734は対象外。
- 1〜8個の保存済み安全なrelayと、保存JSON／元9734の全フィールド一致。
- 保存した請求書と再検証したpr／paymentHash／h／期限／payeeの一致、および送信原文JSONのハッシュ一致。

`verifyZapReceipt`はさらに記録済みnostrPubkeyとの一致、保存済みinvoiceとの原文一致（Bech32全体の大文字小文字差だけ許容）、description内の署名済みイベントの全値一致を要求する。これはnosquerade自身の送信形式を守る第4段階の強みであり、一般の公開9734を無理にZapRecordへ変換して通すべきではない。

公開由来の復元には、7日制限・空content・k必須・整数sats限定・ローカルinvoiceとの完全一致を共通コアから分離する必要がある。送信側や既存local検証の制限を一括で緩めることとは別の作業である。

## 5. 検証可能性の分類【仕様・実測・限界】

区分：A＝公開レシート内で検査可能、B＝追加の公開情報が必要、C＝過去ローカル情報等なしには当時の保証不可、D＝NIP-57自体では完全証明不可。各行の「一致」はそれだけで支払成功を意味しない。

| 項目 | 区分 | 検証できること／残る限界 |
| --- | --- | --- |
| 1. 9735のID・署名 | A | イベント構造・サイズ・時刻・ID計算・BIP340署名。署名者が正しい受取サービスかは別の検査 |
| 2. description内9734のID・署名 | A | 生のdescriptionをサイズ制限・重複JSONキー検査付きで解析、元9734を再検証 |
| 3. 送信者がログイン本人か | A＋既存セッション | 署名済み9734.pubkeyとログイン公開鍵を比較。Pはあれば一致必須だが、P単独は信用しない。署名が立証するのは当該鍵による要求であり、特定ブラウザでの操作ではない |
| 4. 対象投稿ID・kind | A＋B | e同士の一致はA。kは任意なので、実在する対象イベントをID取得・署名検証しkindを確定するのがB。kがあれば実イベントと照合。投稿削除等で取得不能ならkindやzap宛先を推測しない |
| 5. 受取人公開鍵 | A＋B | p同士の一致はA。その受取人が対象投稿の正当な受取先かは、実投稿のzapタグ／著者との照合B |
| 6. BOLT11の金額・署名・h | A | mainnet・金額・s/p/h・feature・ECDSA等。hはdescriptionのUTF-8原文で検査。amountタグがあれば必ず一致。ない場合、invoiceの金額は検査できても本人が署名した明示的金額承認ではない |
| 7. 9734と9735の整合 | A | e/p、任意のa/P/k/amount等、署名・hash・preimage。保存した「実際に受信したinvoice」との比較はC |
| 8. 発行者nostrPubkey | B＋C | 現在の検証済み受取人kind:0→初期LNURL HTTPS GETで現在鍵と照合B。当時のHTTPS応答がなければ当時の鍵対応はC |
| 9. LNURL受取先情報 | A＋B＋C | 署名済みlnurlがあれば「送信者が指定したURL」はA。受取人が現在公表するURLとの一致はB。送信当時公表していたURL／callback／min/maxはC |
| 10. 実際の支払成立 | D | 発行サービスの表明に依存。receipt.created_atも第三者タイムスタンプ証明ではない |

NIP-57 Aではamount／lnurlは推奨・任意、kも任意、contentはコメントを許す。EではP／preimageも任意。BOLT11のhとNostrのIDは別のハッシュで、JSONキー順を変えてhの候補を探して受理しない。invoice.payee（Lightningノード鍵）とnostrPubkey（Nostr発行者鍵）は異なる鍵体系で、同一比較では結び付かない。[NIP-57 A/E/F](https://github.com/nostr-protocol/nips/blob/master/57.md)、[BOLT11](https://github.com/lightning/bolts/blob/master/11-payment-encoding.md)

preimageがあれば、その値のSHA-256とpayment hashを比較できる。なくても署名済みサービス表明として検査できる。preimageを知る発行者自身が請求書も作れるため、preimageの公開だけで実決済を独立証明したことにはならない。

### 偽造・過剰な信用を避ける境界

署名済み9734は公開レシートから誰でも入手できる。攻撃者がそのJSONのhを持つ別invoiceと、自分の鍵で署名した9735を作ることもできる。したがって「9734が本人署名」「invoiceとdescriptionが一致」の2点だけで金色にしてはいけない。信頼する受取先情報からサービス鍵を照合する手順が必須。リレー上のauthorsやPフィルターは検証の代用ではない。

request.lnurlは送信者署名に含まれるが、受取人／サービスがそのURLを当時承認した証拠ではない。そこへ無条件にHTTP GETして鍵を信用すると、自己完結する偽のサービスを信用する経路になる。

## 6. アドレス／鍵変更の扱い【設計提案】

以下は「ローカル送信記録なし、現在のプロフィールを取得できた場合」の扱い。既存の第4段階記録がある場合は、当時保存したendpoint／鍵を従来どおり利用し、現在値で上書きしない。

| 過去の要求と現在の情報 | 推奨する公開復元の扱い |
| --- | --- |
| 同じアドレス・同じサービス鍵 | 暗号検証・対象投稿の受取先確認まで通れば`public-current-match`候補。「現在情報と一致」であり送信当時の証明ではない |
| 同じアドレス・異なる鍵 | `issuer-unresolved`。現在鍵へ読み替えず、古い署名を無効・未払いとも断定しない |
| 異なるアドレス・同じ鍵 | 署名者一致だけでは旧アドレスと受取人の対応を確定しない。`recipient-history-unresolved`。サービス共有鍵は複数ユーザーにも使える |
| アドレスも鍵も異なる | 当時の対応は未確認。推測で現在情報を適用しない |
| 過去kind:0を取得できない | 正常に起こり得る。現在一致方式は利用できるが「送信当時のkind:0を確認済み」にはしない |
| サービス終了／初期GET失敗 | `issuer-unresolved`のまま。既存の検証済み保存証拠は、根拠を保ったまま扱う。未確認候補から新しい金色は作らない |
| 元投稿のzapタグが別受取人を指定 | 署名検証した元投稿の指定を優先し、その受取人のkind:0を取得。投稿者のlud16へ勝手に置換しない |

NIP-01のkind:0は置換可能であり、リレーに過去版の保持は保証されない。過去版が取れてもcreated_atは署名者の自己申告で、「その時点で最新だった」証明や、そのサービスが当時公表した鍵の証明にはならない。[NIP-01 Kinds](https://github.com/nostr-protocol/nips/blob/master/01.md#kinds)

**安全性と取得率の両立に限界がある。** 旧アドレスの署名済みkind:0、当時のLNURL応答、既存ブラウザで保存した証拠がなければ、鍵変更をまたぐ全ての正常Zapを誤受理なしで自動復元する一般方式は、この仕様だけでは成立しない。サービス独自の署名付き鍵履歴などは別の信頼方式・追加仕様であり、第5段階Bの必須条件にしない。

Gには複数zapタグと重み付けもあるが、現行`zapRecipient`は安全な1宛先だけを扱い、複数／競合タグは対象外。Bでもまずこの範囲を維持することを推奨。分配全体の完了を1受取人のreceiptだけで表示する仕様は導入しない。[NIP-57 G](https://github.com/nostr-protocol/nips/blob/master/57.md#appendix-g-zap-tag-on-other-events)

## 7. 公開レシートの発見方式【比較】

| 方式 | 発見率・負荷 | プライバシー・制約 | 評価 |
| --- | --- | --- | --- |
| `kinds:[9735], #P:[owner]` | 本人の既往Zapを横断的に探せる。Pなしは発見不可 | リレーに送信者探索を知らせる。Pは自称可能なので必ず内包9734を検査 | 起動時の有限bootstrapに適する |
| `kinds:[9735], #e:[表示対象ID群]` | Pなしにも対応するが他人のZapも含まれる。人気投稿はlimitを占有 | 閲覧投稿IDをリレーへ知らせる。表示していない全履歴の発見にはならない | 表示範囲の補完に適する |
| 両者の組合せ | 相互の取りこぼしを補うが完全性は保証しない | 合計予算・重複排除を共有する必要 | 推奨 |
| `authors:[既知サービス鍵]`を併用 | ノイズを減らせるが鍵未確定・旧鍵を除外する | authorsはreceipt発行者であり、送信者本人を指定すると誤検索になる | 検証済みサービス鍵がある対象のみ |
| 本人の現在readリレーで#p受取人検索 | eのない個人宛Zapも大量に含む | 受取人への全Zap取得に広がりやすい | Bの投稿用点灯には不要 |
| 全kind:9735、全リレー、全期間 | 高負荷でも全件性は保証不能 | 無関係な公開データを大量収集する | 不採用 |
| 既知の公開証拠のreceipt ID指定 | 保存済み証拠の再確認向け。新規発見はできない | 検索条件を最小化できる | 将来の補助に限定 |

同一フィルターの条件はAND、複数フィルターはOR。`#P`と`#e`を1フィルターへ両方入れるとPなし補完にはならない。Pなしの場合、リレーはdescription内JSONのpubkeyをNIP-01標準フィルターで直接索引検索できない。[NIP-01 Filters](https://github.com/nostr-protocol/nips/blob/master/01.md#from-client-to-relay-sending-events-and-creating-subscriptions)

### 推奨の取得計画（数値はB向け仮案）

- 検索先は現在のreadリレーから最大4。初期発見時は未知サービス鍵でauthorsを絞らない。第三者レシート内relaysへの自動接続、外部検索インデックス、全利用者のNIP-65探索は行わない。
- 起動／ログイン／表示復帰ごとに1つの共有取得cycle。既存local照会と公開照会の予算を合算し、local照会を優先する。#Pの初回は過去30日、untilをcycle開始時刻で固定、limit:25。
- 表示中投稿は既存可視範囲通知を再利用し、最大10 IDの#eをまとめる。Quote/Repostは既存のZap対象解決と同じIDを使う。未解決の元投稿をこのためだけに大量取得しない。
- 共通上限は4リレー／リレー2 REQ／合計100イベント・512KiB／REQ64KiB・25イベント／各4秒・全体10秒。NIP-11が低ければ減らす。リレーごとの同時照会は1、cycleは1つ。枠不足時は公開探索を延期する。
- ビューポート補完は1 foreground期間でも上記合計予算を使い切ったら止める。連続スクロールで無制限な新cycleを作らない。復帰イベントには最小30秒の起動間隔を設け、待機解除だけで自動実行するポーリングはしない。数値と再取得UIはB前に確定する。
- 初期LNURL GETは共有ZapRepositoryに統合し、同時2・1cycle最大8受取人。プロフィール／対象投稿の不足取得も共通枠内で受取人8・対象10まで。検証待機候補32、暗号検査同時2程度。本人以外の内包要求は早期に捨てる。
- EOSE／CLOSED／timeout／abortで解除。EOSEはそのリレーのその条件での区切りであり、世界の全レシート取得完了ではない。limit到達・取得省略・同秒境界飽和はpartialとして保持する。
- ページングはrelay／owner／検索種別ごとの境界を保持。untilは包含なので最古秒を重ね、ID重複排除。同秒の件数が上限を超える場合、until-1で黙って飛ばさず「その秒未完了」として停止／明示的追加取得を検討する。
- 見つからない結果の短期キャッシュは「一定条件で未発見」。未払いフラグにしない。表示対象をローテーションして、一部の人気投稿だけに全予算を使い続けない。

既知のrelaysタグから適切な配信先を知るには、そもそもそのrequest／receiptを発見している必要がある。別端末で元のリレー設定も異なる場合はさらに発見率が落ちる。これを解消する保証された全体検索はNIP-57にない。

## 8. 保存・復元方式【比較と推奨】

| 案 | 利点 | 問題 |
| --- | --- | --- |
| 全て既存ZapRecordへ統合 | 現行Storeへ渡しやすい | 送信していないcallback履歴やendpoint／invoice受領を捏造することになる。7日制限・50件を公開候補が圧迫し、新規送信を妨げる |
| 公開由来の履歴を完全別管理 | 既存経路を壊しにくい | UI索引・重複排除・保持ポリシーが二重化しやすい |
| 送信履歴と公開候補は分離、確認証拠・表示索引を共通化 | 信頼根拠と送信状態を分けつつUIは共有できる | 小さい共通証拠モデル／検証結果型への分割が必要 |

**3案目を推奨する。** 既存localStorageの送信試行は7日／50件／256KiBのまま。公開候補を未確認のZapRecordとして保存しない。

証拠キャッシュは、増える原文・プロフィール署名素材を同期localStorageへ押し込まず、アカウントをキーに含む別のIndexedDBオブジェクトストアを検討する。既存ProfileDatabaseのキャッシュ領域へ混在させず、同じ非同期保存の設計を参考にする。ただし既存ProfileDatabase.writeは失敗を呼出側に明示しないため、証拠の保存成功判定までそのまま流用するのは不適切。transaction完了／失敗を判定できる小さい保存インターフェースが必要。

### 証拠モデル案（未実装）

`ZapEvidence`：version、owner、requestId、receiptId、targetId、targetKind、recipient、source（local/public）、trustBasis（send-time-snapshot/current-public-snapshot）、receipt本体、description原文、検証済みinvoice派生値、対象イベント／参照、受取人kind:0の署名素材、LNURL初期応答の必要最小スナップショット、observedAt、checkedAt、lastUsedAt。

- receipt内のdescription／bolt11を原本として保持し、派生値を再計算する。current-public-snapshotには、profile event ID・endpoint・サービス鍵・HTTPS確認時刻を保存する。「送信時に取得した」等の虚偽時点を設定しない。callbackは過去表明の検証には不要であり、必要以上に残さない。
- HTTPS初期応答はサービス署名文書ではない。署名済みkind:0とinvoiceを保存しても、この対応全体を第三者へ完全証明することはできない。ブラウザ内の観測記録として明記する。任意の保存済みverified:trueを信用しない。
- 一意キーはowner＋requestId＋receiptId。1要求から複数receiptが出ても「1支払×複数回」と数えず、requestIdを単位にまとめ、invoice/paymentHashの競合を区別する。異なるrequestId／同じpaymentHashの再利用も重複支払として数えない。点灯は合計額ではなく、1件以上の有効証拠の存在で決まる。
- 複数回Zapは別requestのまま保持。未確認の新しいZap／送信失敗が既存証拠を消さない。local由来とpublic由来が同じrequestならlocalの強い根拠を優先するが、原本を上書きしない。
- Bの仮上限：1アカウント200証拠・2MiB、全アカウント合計1000証拠・8MiB。より早く到達した上限でLRU削除。1証拠の大きさも128KiB等に制限。対象投稿やkind:0を参照共有して重複保存を減らす場合は、参照先が先に消えない整合性も必要。
- 無期限表示は「保持された有効証拠を年齢だけでは消さない」という選択肢であり、無限件数保存・全履歴発見・OSによるストレージ削除への耐性を意味しない。LRU削除された投稿は再発見まで未確認へ戻る。
- 請求書の支払期限は再支払禁止のため維持し、過去の証拠検証では現在のinvoice期限だけを無視する。明示的なNostr expirationは引き続き尊重する。古いレシートの日付は未来・異常値検査と別であり、7日制限を公開検証コアへ持ち込まない。
- 保存成功後だけ新たな永続確認索引へ反映。IDB不可・容量不足なら新規確認を永続化できなかった状態にし、保存済みlocal記録を削って穴埋めしない。メモリ限定表示を許すかは別仕様として決める。
- 復元時は署名・hash・owner・対象・保存した出所を再検証し、account epochで遅い結果を破棄。アカウント切替で索引／キュー／HTTP要求を直ちに切り替える。別アカウントの証拠を検索・点灯へ流用しない。
- 公開リレーから削除されたことは不払いの証拠ではない。既に保存した有効証拠は保持方針に従う。サービス鍵変更時も「観測時の対応確認」と「現在一致」を区別し、過去に確認済みの証拠を現在鍵へ読み替えない。
- 移行は既存localStorageを読み取り、新しい索引へ検証済み証拠を追加する方式から始める。元localデータ削除や保持期間変更はB初期には行わない。IDB作成／保存失敗で第4段階を停止させない。

外部の実行環境がlocalStorage／IDBの原本・信頼スナップショットをまとめて改変する脅威まで、ブラウザ内キャッシュだけでは解決しない。これは第4段階にも共通する信頼境界。

## 9. 推奨検証経路【未実装】

```text
既存ZapController → 既存送信記録 → local照会 → local厳密照合 ─┐
                                                             ├→ 共通証拠索引 → ZapReceiptContext
有限#P探索＋表示#e探索 → 公開コア検査 → 対象/現在受取先照合 ─┘
                          ↓                   ↓
                     本人以外は除外       未解決は候補のまま
```

1. 公開候補の最小構造とサイズを検査。通常のverifiedEventで9735を検証する。
2. description原文をbounded JSONとして解析し、kind:9734の署名／IDを確認。pubkeyが現在ownerと一致しなければ除外。Pがある場合だけその一致も必須。
3. invoiceを共通`verifyDescriptionInvoice(..., historical=true)`で検証。amountタグが有効な整数millisatsなら一致必須、存在しない場合はinvoiceから金額を得るが「署名された金額なし」を記録。contentが空でないことを理由に失敗させない。
4. description原文SHA-256とh、任意preimage、e/p/a等を検査。現在対象のkind:1／対応可能な1111投稿を取得してkind／正当な受取人を確定。kがなければ実イベントから導出し、あれば一致を確認。個人宛でeなし、aのみ、複数分配、匿名等で本人の署名鍵を確認できない要求はB初期の投稿点灯対象外とする。
5. local記録があれば現行の`verifySavedZap/verifyZapReceipt`による厳密経路を利用。公開から生成した仮のZapRecordでその経路を偽装しない。
6. local記録がなければ、検証済み対象投稿から受取人を決め、共有ProfileRepositoryで現在kind:0を取得。共有ZapRepositoryで初期GETだけを行い、receipt署名者と現在nostrPubkeyを比較する。
7. 署名済みrequest.lnurlがあれば、安全に復号して現在の受取人endpointと照合する。違えば未解決。lnurlがない正当形式を受理する場合は「current-provider-only」として区別する。安全側のB初期案は、この弱い区分は金色へ含めず、追加仕様決定まで保留する。URL先のHTTPをrequest.lnurlだけを根拠に実行しない。
8. 保存成功後、信頼区分に応じて共通索引へ追加。未解決／不正／未発見を区別する。表示のために新しい9734・invoiceを作らない。

### 再利用する範囲／分離する範囲

再利用：verifiedEvent、公式verifier、profileDocumentの重複キー検査、zapJsonHash、verifyDescriptionInvoice、safeRelayHint／safeZapUrl、zapPublicKey、zapRecipient／zapEndpoint、ProfileRepository、ZapRepository、rxプール、NIP-11参照、既存のライフサイクルとUI context。

分離：公開共通検査はparsed request／invoice／照合結果を返す小さい関数に抽出し、local wrapperは全て従来の制限を保つ。`verifySavedZap`内の保持期限・nosquerade固有の送信形式を公開コアへ流用しない。将来の型名は提案であって既存コードに存在するAPIではない。

**Primalの既知のdescription hash不一致を、公開復元で別ハッシュ候補を試して救済する設計にはしない。** 元の送信JSONとの不一致はlocal経路で引き続き拒否する。公開レシートのhashがdescription原文と一致した場合でも、それは別の根拠の公開証拠であり、失敗したcallback請求書を支払可能に戻したことにはしない。

## 10. UI状態と安全性の選択

推奨内部状態：`local-confirmed`、`public-current-match`、`issuer-unresolved`／`target-unresolved`、`invalid`、`not-found-in-bounds`。サービス・ネットワーク失敗をinvalidや未払いへ変換しない。

Bでpublic-current-matchも金色にするなら、「送信時の受取先を証明した」とは表示せず、有効なサービス表明と現在公開情報の一致を確認した状態であることを説明できるようにする。金色の意味を第4段階のsend-time snapshotだけに限定するなら、新ブラウザで同じ金色を保証する目的は達成できない。このトレードオフを仕様として選ぶ必要がある。

既存PostFooterを作り直す必要はない。ZapReceiptContextの索引を拡張し、同一targetId/kindの表示を統合する。ただし現行ZapIndicatorは現在supportedでなければhiddenなので、サービス終了後も過去の金色を見せる要件には**表示条件の小さい変更が別途必要**。過去証拠の表示と新しいZapが送信可能かを分離し、送信できない時の説明／disabled表示をB前に決める。今回この挙動は変更しない。

## 11. 読み取り専用の実データ検証【実測】

実施時刻：2026-11-12 22:41 JSTごろ。スクリプトと一時データは`/tmp`だけに置き、リポジトリのソース・テスト・ブラウザ保存データを使用／更新していない。公開イベントの本文・公開鍵・署名・請求書原文・Lightningアドレスは報告へ転載しない。

### 第1照会

- `wss://relay.damus.io` と `wss://nos.lol` 各1接続・1REQ。
- 条件：`{kinds:[9735], since:1791898873, until:1794490873, limit:3}`（直近30日）。送信者に関係なく検査方法を見るための少数サンプルで、アプリ向け探索方式として全件照会を推奨するものではない。
- 接続／読取り7秒、各最大3イベント・256KiB、1フレーム64KiB。3件またはEOSEでCLOSE／接続終了。AUTH要求には応じない。EVENT送信なし。
- damus：接続エラー、0件、約0.57秒。原因は今回特定していない。
- nos.lol：3件、5,899 bytes、約1.26秒、件数上限で終了。EOSEによる全件完了を主張しない。

| 検査 | 実測 |
| --- | --- |
| 9735のID／署名、description内9734のID／署名 | 3/3通過 |
| BOLT11共通検査（historical）、金額と署名済みamount、description原文のh | 3/3通過 |
| receiptとrequestのe/p、Pが存在する場合の送信者一致 | 3/3整合 |
| preimage | 3件とも存在、3/3 hash整合 |
| Pタグ | 2件あり、1件なし。#Pのみではこの1件を取得できない |
| kタグ（request側） | 2件あり、1件なし |
| lnurl／amount | 3件ともあり |
| requestのcontent | 2件空、1件非空。本文そのものは出力していない |

公開暗号構造の検査が通っただけでは「正当な発行サービス確認済み」ではない。サンプルの送信者は利用者のログインアカウントではなく、送信者一致分岐は署名済み9734のpubkeyで行えることの検証である。

### 第2照会と初期HTTP GET

先頭2サンプルのp/eだけを用い、nos.lolへ1REQ、2フィルター（kind:0・authors最大2・limit:2と、対象ids最大2・limit:2）。7秒／4イベント／256KiB上限。3イベント・4,070 bytes、EOSEで解除、3件全て署名検証通過。

- 2件とも受取人のkind:0が取得できた。
- 対象投稿は1件だけ取得。取得できた投稿はkind:1で、既存zapRecipientの返す受取人とp、kが一致した。他方の投稿は未取得なので、kind／zap宛先の確認済み扱いにしていない。
- 検証済みプロフィール由来の現在endpointへ、既存fetchZapで初期GETを各1回（計2回）だけ実行。各5秒、既存64KiB、redirect:error、credentials:omit、callback呼出しなし。
- 2件とも初期応答はsupported、現在nostrPubkeyとreceipt.pubkeyが一致し、request.lnurlと現在endpointも一致した。
- 過去のプロフィール履歴・当時のHTTPS応答・実決済成立は確認していない。1件は元投稿未取得なので、提案する公開検証全体を完了したサンプルではない。

### 既存ローカルモックでの確認

既存`tests/zap-receipt-fixture.ts`の署名済みモックを`/tmp`の一時スクリプトから利用。既存verifyZapReceiptは正しいlocal記録でtrue、記録なし／別issuer／別ownerでfalseとなった。既存検証が履歴に依存しており、そのまま公開検証APIとしては使えないことを確認。テストファイルは一切変更していない。

標本は少数であり、Pの普及率、サービス間互換性、全リレーの保存状況を推定する統計ではない。接続失敗や対象投稿未取得を仕様上の不可能性の証拠にしていない。

## 12. 第5段階Bで変更が必要なファイル候補

以下は候補であり、今回の変更ではない。

| 候補 | 想定変更 |
| --- | --- |
| `src/zap/receipt.ts` | 公開構造・署名・BOLT11照合の共通コア抽出とlocal wrapperの回帰維持 |
| 新規 `src/zap/evidence.ts`／`evidenceDatabase.ts` | 根拠付き証拠型、owner別の有限永続化、移行・再検証 |
| `src/zap/receiptStore.ts` | local／public結果の統合、探索queue、trust区分、epoch、共通索引。既存confirmed APIの呼出側を可能な限り維持 |
| `src/nostr/zapReceipts.ts` | 記録起点照会に加え、有限#P/#e探索と合算予算・境界管理。共通接続を維持 |
| `src/nostr/client.ts` | 既存rx／hintBudget／profile／ZapRepositoryへ読み取りポートを渡す。新規クライアント不要 |
| `src/main.tsx`／`src/App.tsx` | 既存起動・復帰・アカウント処理と可視対象通知を配線。重複listener追加を避ける |
| `src/components/ZapIndicator.tsx` | 可視対象通知・証拠と現在送信可否の分離が必要と決まった場合のみ |
| `src/zap/context.ts` | Store型が変わる場合の最小調整 |
| `src/zap/history.ts`／`src/account/preferences.ts` | 既存履歴の読み取りアダプターが必要な場合のみ。元保存形式の改変は原則不要 |
| 関連テストとdocs | 公開Pなし／kなし／コメントあり、旧鍵、署名済み偽issuer、partial、保存失敗、切替競合等 |

`ZapController`の署名・callback・支払用検証、`PostFooter`の構成を作り直す必要はない。ProfileRepositoryのkind:0保持上限や画像取得方針も変更不要。ソース候補の名前は設計案であり、既存にある関数やファイルとして説明していない。

## 13. リスクと作業規模

主なリスクは、(1)現在鍵と過去鍵の意味を混同、(2)本人署名だけで偽issuerを受理、(3)#P欠落による取りこぼし、(4)人気投稿・同秒ページング飽和、(5)プロフィール／初期HTTPの大量取得、(6)永続化成功を誤認、(7)アカウント切替の遅い応答、(8)第4段階の厳密照合を共通化時に弱めること。

URLの字句検証はDNS先の将来の変化まで保証するものではない。受取人の検証済みプロフィールを起点とする、安全な初期GETだけに限定し、receipt内の任意URLへの追跡やアイコン画像取得を追加しない。

規模評価は中〜大。UI追加よりも検証境界・永続化・取得予算の統合が中心。仕様確定後、共通検証2〜3人日、有限探索2〜3人日、永続化／移行2〜3人日、ライフサイクル／UI連携1〜2人日、回帰・Safari実機2〜3人日、合計9〜14人日程度を仮見積もりとする。これは保証納期ではなく、鍵履歴の外部証明・分配・匿名Zap・全履歴完全探索は含まない。

段階分割：B1＝公開検証と#e補完、B2＝#P bootstrapと有限境界、B3＝証拠永続化／統合、B4＝アカウント切替・Safari/PWA復帰・容量障害の検証。途中段階でlocal経路を置換しない。

## 14. B着手前に決める仕様

1. public-current-matchを既存と同じ金色へ含めるか。含める場合もsend-time検証と同一の保証とは説明しない。
2. 受取先変更・サービス鍵変更時は未解決とする方針を了承するか。過去全件の復元を保証対象外にできるか。
3. lnurlなし／amountなし／kなし／コメントありの互換範囲。推奨：kなしとコメントは対応、金額はinvoiceから導出可能、lnurlなしの弱い区分は初期金色対象外。
4. 対象はkind:1と既存対応kind:1111、単一受取人に限定するか。個人宛・addressable・分配・匿名Zapは初期対象外を推奨。
5. 探索範囲を30日＋表示#eから始めるか。古い#P追加ページは明示操作か次回復帰で進めるか。
6. 現在readリレーだけを初期検索先にするか。未知のrelay hint自動探索はB初期に追加しない案を推奨。
7. 合算通信予算・HTTP補完上限・復帰頻度・同秒飽和のpartial表現。
8. 公開証拠の保持を7日とするか、年齢制限なし＋LRU容量上限とするか。推奨は後者だが「必ず永遠に表示」とは約束しない。
9. 現在サービス非対応／終了でも過去確認を表示するか。Zap済み表示と新規送信可否のUI分離。
10. IDB保存不能時の扱い。新しい永続金色は出さない方針と、必要なら一時表示の別状態。

## 15. 今回の変更範囲・未確認事項

今回のリポジトリ変更は本ファイルだけ。ソース／テスト／README／既存docs／保存データを変更していない。新規ブランチ、commit、push、mergeなし。署名要求・請求書callback・送金・Primal既知問題修正・Reference実装なし。旧nosqueradeとWayne's Noteは参照・変更ともしていない。

アプリコード未変更の調査なのでnpm test／buildは実施していない。実行したのは上記の有限読み取りと一時オフライン検証、文書のdiff空白チェック。iPhone実機、ブラウザ間移行、NIP-07／NossKeyの新規署名、全サービスの鍵変更実例、過去レシート全件発見率は未検証。第5段階Bの機能が動作したと主張するものではない。
