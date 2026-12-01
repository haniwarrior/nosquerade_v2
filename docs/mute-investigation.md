# NIP-51ミュート統合の実装前調査

調査日：2026-12-01。対象：main / eac3b45。開始時の作業ツリーはクリーン。今回はこの記録だけを追加し、アプリ・テスト・設定・保存データを変更しない。実アカウント、復号、署名、公開リレーへの送信は使用していない。

以下の「現行」はコードから確認した事実、「提案」は未実装の設計、「未確認」は実機等で確認が必要な事項を示す。

> 第1段階実装後の補足：以下は実装前の調査記録。後続の利用者指示に従い、取得では一部未応答でも有効原本を採用する。今後の解除方針も同じ部分応答許容へ変更されており、本文の「全リレー完了を解除条件にする」案は採用しない。第1段階は解除・署名・公開を実装していない。実装済みAPI・上限・未確認事項は[ミュート取得基盤](mute-support.md)を正とする。

## 1. 結論と今回の対応範囲

公開pミュートは既存の取得・表示基盤へ統合可能。非公開pミュートもNIP-07の任意API／同梱NossKey SDKから実現可能だが、現行アプリのSignerは暗号化APIを公開していない。取得・公開のkind許可範囲にも追加が必要で、現行APIへ10000を渡すだけでは動作しない。

推奨する最初の実装範囲はkind:10000の公開／非公開p、一覧、解除。e/t/word/未知タグは完全保持し、フィルター適用は別段階とする。ミュート追加・スワイプ操作は対象外。他クライアントの全種類のミュートを反映できるとは案内しない。

解除は「既存リストから対象pだけを除き、他項目を保持して全体を更新」する。非公開領域が不明なら、対象が両領域にある可能性を否定できないため完全な解除は停止する。非公開pを公開pへ移すことはない。

## 2. 仕様の確認と仕様だけでは決まらない点

一次資料： [NIP-51](https://github.com/nostr-protocol/nips/blob/master/51.md)、[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)、[NIP-07](https://github.com/nostr-protocol/nips/blob/master/07.md)、[NIP-44](https://github.com/nostr-protocol/nips/blob/master/44.md)、[旧NIP-04](https://github.com/nostr-protocol/nips/blob/master/04.md)。masterは将来変わり得る。

| 種類 | 仕様で確認できる意味 | 実装方針／未定義部分 |
| --- | --- | --- |
| p | 公開鍵のミュート | 検証済みイベントの実際のpubkeyに一致。本文のpタグ参加者では判定しない |
| e | スレッドのミュート | 直接IDだけという意味ではない。ただしNIP-10/NIP-22の祖先追跡・取得上限・他kindへの適用はNIP-51に詳細算法がない。初期段階は保持のみ |
| t | ハッシュタグ | 比較時の大小文字・Unicode正規化・本文の無タグ語句まで含むかは同仕様に詳細なし。将来仕様を別途定める |
| word | lowercaseの語句 | 部分一致／単語境界／日本語／Unicodeケース変換／URLを対象にするかは詳細未指定。初期段階で独自の全文検閲を追加しない |

公開項目はtags、非公開項目はタグ配列と同構造のJSONを自分自身へのNIP-44暗号文としてcontentに置く。旧NIP-04互換はiv形式で識別する。復号失敗を空配列にしない。仕様の旧形式表にはkind:30000 / d=muteがあり、現在の30000全体をミュートリストと解釈してはいけない。kind:30007のkind別mute setは今回の要求外。

NIP-01では10000は(pubkey,kind)のreplaceable、30000は(pubkey,kind,d)のaddressable。created_at最大、同時刻は辞書順で小さいIDを採用。複数版のタグをunionすると過去の解除が復活するため、同じリストの版同士を合成しない。リレー全体での最新版の存在を完全に保証する仕組みではない。

互換の提案：10000が確認できる場合はそちらを優先（空の10000も有効）。10000が全問い合わせ先で未登録と確認できた場合だけ、有限取得で30000 / #d=muteを読み取り専用の暫定リストにする。タイムアウト時に旧形式へ降格しない。旧形式しかない場合の解除は初期実装で停止し、移行を別操作とする。自動移行や両kindへの二重公開はしない。

## 3. 現行コードの構造と再利用範囲

| ファイル・位置 | 現行の責務／再利用できる部分 |
| --- | --- |
| src/main.tsx:35–54 | 単一createTimelineClient、AccountController、Preferences、TimelinePersistence、CustomEmojiStore、FollowControllerの結線。ミュートの所有者もReact外に置ける |
| src/nostr/client.ts:35–49,144 | 共有rx-nostr・verifiedEvent・lazy接続。queryAccount(8秒)、queryFollowUpdate(3秒)、queryEmoji(8秒)、publishを提供 |
| src/nostr/replaceable.ts:11–51 / replaceableQuery | 後方有限取得、EOSE/CLOSED、8秒、latestEvent。AccountQueryのkind型は3/10002/10030/30030限定。10000/旧30000は未対応 |
| src/account/events.ts:4–6 / latestEvent | 著者kind確認、時刻最大・同時刻ID最小。署名検証自体を行う関数ではない |
| src/nostr/validation.ts:11–19 / verifiedEvent | ID・署名、構造、整数時刻、未来600秒、サイズ。kind:3のみ512KiB、その他はMAX_EVENT_BYTES=64KiB。expirationは別途isExpiredが必要。kindの上限65535の明示検査はないため新しいリスト境界では補う |
| src/account/controller.ts:32–46,63,81–88,131–175 | epoch/abort、アカウント切替、暫定フォロー復元、read変更後の再取得。getSignerは安定したセッションラッパーを返す |
| src/emoji/store.ts:10–23 / CustomEmojiStore | アカウント別原本復元・再検証・容量上限・失敗時の旧状態維持の参考。手動ロード専用でありミュート初回取得をそのまま担わない |
| src/follow/controller.ts:15–70 / FollowController | 原本取得→差分確認→署名→肯定的OK後に反映、署名済みretry、世代ガードの参考。ネットワーク再取得はstart時で、continue時等は主にメモリ確認。ミュートの保存直前再取得としてそのまま十分とはしない |
| src/follow/events.ts:11–15 / followTemplate | 原本tagsをコピーして対象pだけ変更、content保持、時刻単調増加。非公開配列の復号・変更は未対応 |
| src/profile/editor.ts:36–39 / save | 保存直前のネットワーク再確認と保持原本比較の参考。ミュート更新には暗号化と再試行時の競合確認を追加する |
| src/nostr/publish.ts:16–31 / eventPublisher | 共有接続、8秒、イベントID一致のOK、1件以上trueで成功。ただし19行のkind許可に10000/30000はなく、現状は署名済み10000も拒否 |
| src/persistence/controller.ts:9–24 | アカウント別IDB、1秒の復元待ち、2秒の保存間隔、単一write lane。保存失敗は画面を消さない |
| src/persistence/data.ts:19–27 | フォロー原本＋100件のTL・親証拠・inboxを保存／再検証。ミュート原本の保存領域はない |

### 取得基盤の注意

replaceableQueryはread-allの既定リレーを利用。bootstrapを加えるのは10002だけ。filterはauthors=[本人], kinds=[指定kind], limit=3, until=現在+600秒。EOSE完了とCLOSED・timeout・invalidOnly・respondedを区別できるが、結果には各リレーの版IDは保持しない。ミュートの書き込み前確認で必要なら問い合わせ中のリレー別到達版を有界に記録する。

NIP-11予算・最大8リレー・max_limitへの対応は10002/emoji枝に限定され、kind:3枝と同一ではない（replaceable.ts:22–25,50）。10000はこの有界枝を再利用・整理し、max_subscriptions/max_limit/max_message_length/max_subid_lengthを守る。型にkindを足すだけで済ませない。取得の安全な上限を超えた場合はリストを切り詰めて公開せず、部分取得・上限として解除を停止する。

提案予算：同時ミュート取得1、現在のread最大8、limit最大3（NIP-11が低ければ縮小）、1回8秒、署名済み原本64KiB以内、復号後UTF-8 64KiB・タグ4096件以内。最終値は署名済み大規模fixtureで計測して確定する。境界超過は「空」ではなくunsupported/limited。通常TL 90+Generic10（timelinePlan.ts:24）、inbox100候補（replyInbox.ts:20）、Reaction独立100（reactions.ts:29）を減らさない。追加REQは空き枠待ち／有限失敗にし、既存TLより優先しない。

## 4. Signerと暗号化

| 経路 | 現行で確認できたこと | 必要な追加 |
| --- | --- | --- |
| NIP-07 | account/nip07.ts:3のExtensionはgetPublicKey/getRelays/signEventのみ。NIP-07仕様のnip44/nip04は任意 | 暗号化能力のオプショナル型と安全な呼び出し。不存在／拒否／timeout／復号不正を別状態にする |
| 共通Signer | account/signer.ts:14–29のcreateSignerはgetPublicKey/signEventだけを返す。raw拡張に暗号化があっても失われる | 同じsession/epoch/provider identityのガードをencrypt/decryptにも適用。前後に現在アカウントを確認する |
| NossKey | account/nosskey.ts:41付近の戻り値はgetPublicKey/signEventだけ。SDK0.2.0のdist/index.d.ts:232–242はnip44とnip04の両encrypt/decryptを公開 | facadeへ明示的に橋渡し。既存承認dialog、エラー変換、iframe lifetimeを再利用 |

signerCallはNIP-07で15秒、NossKeyで80秒（SDK60秒＋初期化猶予）を使う。abortは承認UIを実際に取り消せず、遅延結果を破棄する仕組み。署名・復号の重複要求を避け、処理中は競合操作を止める。NossKeyのgetPublicKeyはログイン後セッション値なので、実SDKが保持鍵を変更した時の自己暗号化の対応も実機確認が必要。

NIP-51は本人の公開鍵を相手鍵にする自己暗号化を規定する。SDK APIに相手公開鍵を渡せることは確認できたが、配信中nosskey.appおよび各拡張の自己encrypt/decrypt・承認・Storage Access挙動は未実験。SDKの型対応と実サービスの対応成功を同一視しない。SDK README:136には連続拒否時のレート制限もある。

NIP-44は外側の署名検証後に復号する。旧NIP-04のiv形式とNIP-44のバージョンを判別し、復号不能時に別方式を総当たりしたり空のprivate配列を作ったりしない。未知方式・無効JSON・配列以外・非文字列要素はunknown/errorで更新停止。旧NIP-04は読み取り互換。private変更時の書き込みはNIP-44を推奨し、NIP-44 encryptがなければ停止する（秘密を公開タグへ移さない）。

### 秘密情報の保持

保存はアカウント別の署名済み原本（暗号文のまま）と最小限の取得日時のみ。復号済み配列・private p集合・秘密対象の診断ログは永続化しない。privateを含むハッシュも安全な匿名化とはみなさない。復号済み項目は有界メモリで保持し、logout/アカウント変更/pagehideで参照を破棄する。JS文字列の物理的ゼロ消去は保証できない。

設定一覧を開いた時だけprivate対象のプロフィールを既存キューで取得する。自動的にprivate全員のkind:0やアイコンURLを問い合わせると、対象集合がリレー／画像ホストに漏れる可能性がある。ページ15件ずつの表示に限定し、この通信上の限界を案内する。

## 5. 読み取りと更新のライフサイクル案

新しい小規模MuteStore/Controllerをmain.tsxで作り、ownerとread fingerprintでconfigure。raw event、public/private tags、effective pubkey set、取得完全性、暗号化方式、private状態、取得世代を管理。public/private/mixedという由来は内部と一覧で保持し、公開範囲を変える操作は提供しない。

- 起動／ログイン：アカウント別暗号文原本を再検証し、公開pを速やかに適用。共有接続で有限取得。新しいリストは1つの原本から再構築する。
- 初回未確認：TLのネットワーク受信・キャッシュは続けるが、既定ではカード本文を表示せず「ミュート設定を確認中」。8秒で失敗したら無言で全表示せず、前回の検証済みpを維持し「未確認」を表示。privateは明示的な復号操作を案内する。publicだけで続ける場合は利用者の明示操作とし、private未反映を示す。無期限の空画面にはしない。
- リスト／privateが既に確認済みの同一セッション：再取得中も旧ミュートを維持し、解除済みとはみなさない。新しい暗号文だけ未復号なら保留状態を明示する。
- readリレー変更：現在の処理をabortし、同一アカウントの既存ミュートを保ったまま再取得。全リレー未登録と、不応答／部分応答を分ける。
- 他クライアントの更新：設定のミュート画面を開いた時と「再取得」、対象ユーザーページの解除前に再確認。foreground復帰時は前回成功から5分等の条件を付けて有限取得を1回だけ（値は提案）。自動で承認プロンプトを繰り返さない。
- logout/切替/pagehide：abort、世代更新、privateメモリとpending署名を破棄。他アカウントの集合を一瞬も使わない。再開時は再検証・必要時に再復号。

常時購読・ポーリングは不要。他クライアントの変更を瞬時に同期する保証はない。expirationで期限切れになった原本を有効扱いし続けない一方、空リストへ自動転換して内容を露出させず、再取得が必要な状態にする。

## 6. 表示フィルターとの統合位置

現行：TimelineStore.visible（store.ts:57）はshowHome、inboxVisible（:131）はshowInbox。replyFilter/data.ts:49–55に独立した返信／Mention判定があり、pタグだけではMentionにしない。App.tsx:155–156はタブごとのvisible配列・pending件数を使う。ミュートはこれらの既存判定にANDする独立条件とし、返信／Mentionの意味を変更しない。

| 経路 | 提案 |
| --- | --- |
| ホーム／inbox／新着件数 | 表示投影でnote.pubkeyのpミュートを除く。shown/pending双方の件数と反映操作を揃える。inboxへReactionは加えない |
| Reaction | 通常のkind:7イベントの送信者pubkeyで非表示。Reaction対象の著者と混同しない。他人のReactionを親著者だけで一括除外しない |
| Reply／Mention | 投稿自身の著者を判定。ミュート親への非ミュート著者の返信を無条件に消さない。親プレビューは独立に保護 |
| kind:6/16 | 外側著者がミュートならラッパーカードを非表示。外側が非ミュートで内側だけミュートならラッパーとRepostバッジは残し、内側本文をミュートプレースホルダーへ。元イベント対象のReaction/Zap等は非表示／停止。送信対象を別イベントへすり替えない |
| Quote／Reference | 外側の非ミュート本文は残し、取得後に判明した内側著者がミュートなら本文・記事タイトル・メディア・Poll等をマウントしない。参照先を開いても同じ保護 |
| 記事／その他対応kind | 汎用の著者ゲートで保護し、Markdownだけに独立フィルターを作らない |
| 詳細／イベント単独ページ | PostCard／QuotePreviewの共通ゲートを利用。認証なしではアカウント固有ミュートは不明。ミュートは認可制御ではなく表示上の設定 |
| ユーザーページ | プロフィールとユーザーページ遷移は可能。ミュート中表示＋小型解除。投稿は既定で非表示にする案を推奨。ページ全体を自動的なミュート除外にしない。投稿も常時閲覧可にするなら、明示的なページ限定例外を別途決める |
| IDB／共有キャッシュ | 保存原本やRepositoryから消さない。restore後にも同じ表示投影・カードゲートを適用。解除時は保持分を再投影し、再REQを強制しない |

PostCard.tsx:48–71でラッパーと参照、フッター対象を分けている。QuotePreview.tsx:28–54で参照を取得後に本文を描くため、未検証authorヒントだけで除外せず実pubkey判明後に抑止する。Repository自体へミュートを混ぜると親証拠／送信対象解決まで壊すので避ける。

CWのContentWarning.tsx:4–11は隠したchildrenを未マウントにする参考。ただしミュートは「内容を表示」を自動提供するCWと別ポリシーにし、解除状態をCWと共有しない。共通の外側ゲートで、ミュート／初回確認待ち中にPostBody・ArticleBody・QuotePreview・メディア・Pollが作動しないようにする。ヘッダーの原文由来バッジ解析・author prefetchもゲート外に残さないよう監査する。参照のID解決だけは著者確定のため必要になる場合がある。

通常カードを画面から除く時はApp.tsx:153–154の既存アンカー保持、詳細の履歴・戻る、タブ別位置を利用する。解除でTLを先頭へ飛ばさない。明示的な解除直後は保持中の該当イベントを表示投影へ戻し、保留中イベントは保留を維持する。容量上限で既に失われた過去投稿まで復活する保証はない。

## 7. 一覧・ユーザーページUI

AccountPanel.tsx:11,40のpanel種別／メニューは現状home/settings/follows。リレー設定→フォローリスト→ミュートリストの順にmutesを追加する。これは現在React内の設定panel状態で、独立したURLルーターではない。フォロー画面の「戻る」と15件ページ分割（:48–57）、AccountContentのアカウント別keyを再利用する。ミュート専用ページ番号・画面内スクロールを保持し、フォロー側のページ番号と共有しない。

ProfileUser（ProfileUser.tsx:17以降）、UserAvatar（:10–14）、ProfileRepository（repository.ts:14–26）、UserPageContextを使い、名前解決・🎭代替・@ユーザー名・ページ遷移を再利用する。ProfileRepositoryは同時1・待機32・256件/256KiB、一覧全員分を先読みしない。user/navigation.tsx:9–27の履歴／位置管理は既存ユーザーページ遷移に利用する。

一覧はpublic/private/mixedを重複排除して1ユーザー1行、原本での最初の出現順を維持。解除は両領域の対象pすべてへ適用する。0件表示は「有効な公開pなし」と「復号済みprivateも含め0」を区別。取得失敗、部分取得、非公開未復号／拒否／JSON不正を0件と表示しない。未知タグは一覧へ変換しない。

UserPage.tsx:46のプロフィール付近に状態と解除ボタンを追加する。解除成功後も同じページに留まり、プロフィール取得・投稿再取得・スクロール初期化を不要にする。未ログインでは自分のミュート状態を表示しない。

## 8. 安全な解除トランザクション

1. 本人・現在のSigner・read/write設定・世代を固定し、既存のアカウント書き込みロックを再利用。UIは対象pubkeyのみの解除意図を持ち、リストをUIから再構築しない。
2. 有限再取得で最新原本を確認。前回の原本より古い／未取得なら旧原本を空で置き換えない。partial/timeout/CLOSED/invalidOnlyは成功や未登録と同一視しない。最初は全選択問い合わせ先の確認完了を解除条件とする安全側の案を推奨（不応答が多い環境では解除できない制限がある）。
3. 外側署名、ID、owner、kind、時刻、expiration、容量を再検証。空contentのみprivate空として確定。非空は方式判別・自己復号・タグ配列検証。構造を完全保持できない場合は停止。
4. public/privateの「先頭がp、値が対象pubkey」のタグを全件削除。同一ユーザーの重複も削除。他p、e/t/word、未知タグ、付加フィールド、配列順は保持。非対象タグの正規化・再ソート・短縮をしない。
5. privateに対象がなければcontentをバイト列としてそのまま保持する。privateを変更した場合だけ残存の全タグ配列をNIP-44で自己暗号化する。全削除後もJSONの[]を暗号化する方式を推奨。旧NIP-04も変更が必要な時だけNIP-44へ移す。無条件移行や公開化をしない。
6. 承認に時間がかかるため、署名前（暗号化後）に再取得し基準IDを照合。新しい版があれば止め、最新原本を再復号して利用者に差分確認を求める。自動で上書きを続けない。
7. created_at=max(now,base+1)。600秒の未来許容やサイズ上限を超えたら停止。署名結果のkind/owner/content/tags/created_atとID/署名を再検証。必要に応じて署名後・送信前にも有限再確認するが、原子的CASではなく最後の競合窓は残る。
8. 現在のwriteリレーへ公開し、対象IDの肯定的OKが1件以上なら受理を表示。署名拒否・全失敗・timeoutでは有効集合を解除済みにしない。受理は全リレー同期完了や他クライアント反映を保証しない。
9. 公開失敗の再試行は同一signed ID。再試行前に基準版／既知の送信済み版を再確認し、別端末の新しい版があれば再送せず競合として停止。元のsigned retryと、新しい基準から作り直す操作を区別する。再試行で勝手に時刻だけ更新しない。
10. 成功時は検証済みsigned原本を保存し、有効集合を再投影。保存失敗はネットワーク受理と分けて通知し、メモリの成功状態を保存成功と偽らない。既存のTLキャッシュを削除しない。

一部リレーが古い版を返す場合は、確認済みの新しい署名原本を古い応答で巻き戻さない。より新しい有効原本が取得できた場合は採用する。別版へ分岐した場合は利用者に再確認を促す。多数決・タグunionによる解決をしない。NIP-01に排他更新機構はないため、最終再確認から公開までの他端末競合を完全排除できない。

復号不能でもpublic部分だけなら暗号文を保持して書き換えること自体は技術的に可能。しかしprivate側の同一pが残ると「ミュート解除」の意味を満たせないため、初期実装では解除全体を禁止する。上限超過／未知構造／能力不足の場合も、安全性を下げて上書きしない。

## 9. 実装段階と変更候補

1. データ境界・取得・Signer：新規src/mute/data.ts、store.ts、controller.ts等の小規模責務。replaceable.ts/client.tsの10000対応、nip07.ts/signer.ts/nosskey.tsの暗号API。暗号化アルゴリズムは自作しない。暗号文原本の容量制限付きアカウント別保存（Preferencesの独立キーまたは小さなIDB領域）。
2. 読み取り表示：main.tsxの接続・lifecycle、TimelineStoreの表示投影、App/共通カードのミュートcontext、PostCard/QuotePreview/EventPage/詳細・記事のゲート。CW・既存inbox分類と独立。
3. 一覧と解除：AccountPanel/UserPageへ既存プロフィール行と解除ボタン。publish.tsの10000許可と検証、既存ロック／再試行／競合処理を利用。private復号未完了は解除不可。
4. 後続：e/t/wordの精密な表示仕様、旧30000移行、ミュート追加・左スワイプ。今回の解除に混ぜない。

読むだけの段階と書く段階を分けて検証するのが安全。全体は中規模以上で、主な難しさはCSSではなくprivate状態・複数リレー・更新競合・全描画経路の保護にある。既存フォロー更新を数行拡張する規模ではない。

## 10. 実装時のテスト計画と未確認事項

既存tests/account-network.test.ts、follow-network.test.ts、follow-update.test.ts、nosskey.test.ts、inbox-persistence.test.ts、reference-display.test.ts／UIを参考にする。新しい基盤は不要。模擬Signer・ローカルWebSocketリレー・署名済みfixtureで以下を恒久テスト化する。

- データ：公開p、非公開p、混在・同一p重複、他p/e/t/word/未知タグ/付加値/順序の完全保持。未知JSON構造、破損暗号文、NIP-44未知版、旧NIP-04、空contentと暗号化[]の違い。
- 検証：偽署名／不正ID／異著者／未来時刻／期限切れ／サイズ上限。復元したverifiedフラグを信用しない。最新版／同時刻ID順、古いリレー応答による巻戻り防止。
- 通信：低いNIP-11制限、read0、EOSE/CLOSED/timeout、全未登録／partial/invalidOnly、8リレー・1取得の上限。通常TL90+10、inbox100、Reaction独立100に影響しない。
- 暗号化：自己鍵を正しく渡す、能力無し／拒否／timeout、別アカウントの遅延応答破棄。private平文の永続化・ログ漏れなし。変更不要の暗号文は完全保持、変更時のみNIP-44。非公開pが公開tagsへ混入しない。
- 表示：ホーム・inbox・Reaction・保留件数。Replyの著者と親、Quote/Repostの内外著者の全組合せ。記事・Poll・Reference・詳細・単独ページ・IDB復元で本文／画像／子参照が未マウント。解除後に保持分だけ復元し、通常フィルターとCWは維持する。
- UI：設定順序、15件ページ分割、ProfileUser/🎭/名前、private未復号と0件の区別、ユーザーページ閲覧と解除。320/375/1280px、通常/こたつ、キーボード・フォーカス・スクロール復元。
- 更新：保存直前／暗号化承認中／署名中／再試行前の競合、OK true/false/無応答、署名拒否、同一ID再送、保存失敗、アカウント変更・logout・read変更・pagehide。

今回これらのテスト実装・実行は行っていない。アプリの機能変更がないためnpm test/buildは未実施。実機NIP-07拡張のNIP-44/04自己暗号化、NossKey配信ホストの両API・承認回数・iPhone Safari/PWAのStorage Access/パスキー・キャンセル/フォーカス復帰は未確認。実アカウントのkind:10000を書き換えるテストは行わない。

実装前に決める事項は、(1)private未復号時のpublic限定閲覧の明示操作、(2)対象ユーザーページの投稿表示例外、(3)旧30000を初期段階で読むか、(4)部分応答時に解除を許可するか、(5)e/t/wordは保持のみという範囲の表示。上記の安全側の案を既定として推奨する。
