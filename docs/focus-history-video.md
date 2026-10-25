# フォーカス統一・合算100件履歴・動画アップロード

2026-10-25。既存の通信プール・NIP-07・リレー/フォロー設定画面・画像処理・各モーダルを拡張。旧nosqueradeとWayne's Noteには変更なし。commit/pushなし。

## 調査結果とフォーカス

`detail/focus.ts`はモーダルの初期/復元フォーカスと2つの入力監視を持つが、以前はポインター抑制マーカーが明示的に渡されたボタンだけに作用していた。base.cssはbutton中心のfocus-visible指定、URL/メディアには個別指定、select/range/inputにはブラウザー既定のリングが残っていた。

既存のdocument captureのpointerdown/keydownをそのまま共用し、rootの `data-input-modality` にpointer/keyboardを反映する。ボタン・リンク・入力・select/range・videoの**ポインター時のfocusだけ**outlineを抑制し、キーボード時は2pxの共通リングを明示する。`:focus-visible`もfallbackとして維持。単に全要素のoutlineを消す方式ではない。

Tab/Escape、非テキスト操作要素のEnter/Space/矢印等でキーボードへ切り替える。テキスト入力中の通常の文字やスペースではポインターモードを変えず、textarea/テキストinputの控えめな枠色で入力位置を示す。モーダルの小さな既存ヘルパーも同じroot状態に同期し、初期×・戻り先・ネストしたdialogの挙動を揃える。focus/preventScroll、native dialog、背景固定・履歴は変更しない。監視は参照数付きの既存2イベントのみで、終了時に解除する。

## 初回履歴の選択

旧実装はフォロー(kind1/6)50件とReaction(kind7)50件の別枠で、保留の反映時には種類別履歴制限も通っていなかった。`HISTORY_LIMIT`を100にし、Store内の共通selectで履歴全kindを時刻降順（同時刻はID昇順）に統合して最新100件を選ぶ。最低枠・種類別枠はない。

### 取得・接続予算

- フォローkind1/6は従来のauthors分割・Forward REQを利用。**各readリレーの分割合計limitは最大100**で、各分割100件にはしない。max_limitが小さければさらに減る。
- 自分宛kind7は各readリレーの既存1REQを継続し、limitは最大100とmax_limitの小さい方。フォロー全著者・個別取得枠を優先する既存の資源判定を維持する。
- 既定3リレーなら、最大で各リレーにフォロー100＋Reaction100の候補予算。リレー間の重複もStoreで統合し、保持履歴は全体100。従来予算の2倍が今回の上限変更であり、分割数倍には増殖しない。NIP-11のバイト/購読数、アプリ32分割、指定済みread先のみ、同じソケットプールを維持する。
- 既存の購読方式・同時購読上限を維持する（バイト境界では必要な分割数が変わる場合がある）。再取得ポーリング・ページング・著者別リレー探索・新しい再接続ループなし。再接続時も同じ合計予算を使用する。
- リレーの履歴制限・拒否・著者ごとの活動の偏りで取得候補が100に満たない場合がある。限られた分割履歴から全世界の厳密な最新100件を保証するものではなく、取得できた有効候補から選ぶ。

### 起動境界・遅延・スクロール

起動時刻はStore構築時の秒値に固定し、フォロー/アカウント変更のresetで動かさない。`created_at <= 起動秒`を履歴、後の秒を新着として扱う。秒精度のため起動と同秒に発生したイベントの前後は厳密に識別できず、同秒分は履歴に含める。

EOSEを初回100件の固定条件にはしない。既存のEOSE・8秒の診断・購読継続はそのまま。遅れて届いた履歴も常に比較し、先に100件埋まっていても、後から来た新しい候補で入れ替える。古い候補がEOSE後に来ても100件制限を迂回しない。実際の新着は履歴枠に含めず、表示200件/保留200件/各4MiB、seen2000件を維持する。

閲覧中は表示配列を変更しない。表示と保留を合わせた履歴上位100件に入る候補だけを保留へ残し、反映時にも共通selectを通す。閲覧中に古くなった表示カードは位置保持のため一時的に残り、ボタン/先頭復帰で反映した時点で入れ替わる。重複IDの判定、Reaction宛先再検証、署名・ID・期限チェック、参照LRUは変更しない。

## 画像・動画共通アップロード

🖼️のfile inputを画像5形式＋MP4/WebM/MOVの複数選択へ拡張。既存の同じ逐次キューで、選択順にprepare→hash→NIP-07認証→PUT→応答検証→最新下書きへ改行追記を行う。追加選択/📮は処理中無効、本文編集・オーバーレイ終了後の継続・アカウント変更abort・一部失敗後の続行は従来どおり。ファイル数の固定上限なし。自動kind1投稿なし。

画像は32MiB/4000万画素、960/1920/2560/オリジナル、JPEG0.86/その他PNG、EXIF対応を維持。**動画には画像コンバーター・画素数制限を一切適用しない。**元Fileを同じバイト列・MIMEで返す。

| 拡張子 | 必須MIME | 容量 |
|---|---|---|
| .mp4 | video/mp4 | 最大200MiB |
| .webm | video/webm | 最大200MiB |
| .mov | video/quicktime | 最大200MiB |

空ファイル/容量超過はハッシュ・署名・HTTPの前に拒否する。拡張子/MIMEの一致に加え、先頭最大4KiBでMP4のftyp主要ブランド、QuickTimeのqtブランド/旧形式先頭box、WebMのEBML/DocTypeを確認する。未知のブランド・特殊な先頭構造などは安全側に失敗させる。これは完全な動画解析・マルウェア検査・コーデック再生保証ではない。MIMEを推測で変更したり、MOVをMP4へ変換したりしない。

### ハッシュと認証

既にcrypto経由でインストール済みの `@noble/hashes 2.4.0` を直接依存として固定。公式の[ストリーミングAPI](https://github.com/paulmillr/noble-hashes)を利用し、SHA-256は1MiBずつslice/arrayBuffer/updateする。元200MiB全体を複数ArrayBufferへ展開せず、チャンク間で入力・abortへ実行を譲る。ハッシュ状態もfinallyで破棄し、読込み/メモリ等の失敗はキューの対象ファイルのエラーとして扱う。動画圧縮ライブラリ・サムネイル処理は追加しない。

[BUD-11](https://github.com/hzrd149/blossom/blob/master/buds/11.md)のkind24242、x、server、expiration、公開鍵と署名イベント全体の整合、X-SHA-256/Content-Type/実Blob一致を共用。3サーバーとBase64url/通常Base64の互換性も維持。HTTPは画像60秒、動画180秒、拡張アクセス15秒、認証は5分。無期限待機・自動リトライ・保存先自動切替なし。既存の応答JSON/URL/hash/size/type/ハッシュ型パス検証、64KiB応答上限、リダイレクト/Cookie禁止、終了時の待機解除を共用する。

### imeta・閲覧

画像専用だった添付情報をURL/MIME/hashの共通データとして扱う。[NIP-92](https://github.com/nostr-protocol/nips/blob/master/92.md)のimetaへ画像/動画とも同じ処理で格納する。投稿時・編集中は、元本文全体のURL解析で完全一致したものだけを残す。別URLの一部と一致するだけの文字列で、消した添付メタデータを残さない。表示トークン上限でメタデータ抽出を打ち切らない。

閲覧時もイベント自身の一意なURL/MIMEだけを使用し、拡張子なしvideo/mp4・video/webm・video/quicktimeを🎥と分類する。無関係/矛盾/不正なタグやURLは推定しない。一般的な拡張子URLは従来どおり。HEAD/fetchでのContent-Type先読みは追加しない。既存PostBodyとMediaModalが表示し、標準controls・playsInline・非自動再生・枠なし・終了時のpause/src除去/loadを維持する。MOVのアップロードが成功しても、環境非対応なら既存の「動画を再生できませんでした」を表示する。

## 変更箇所と検証

- フォーカス: `src/detail/focus.ts`、`src/styles/base.css`。
- 履歴: `src/nostr/config.ts`、`src/timeline/store.ts`。既存timelinePlan/timelineSubscription/reactionsは同じ定数・接続方針を利用するため全面変更なし。
- メディア: 追加 `src/upload/media.ts`・`hash.ts`、更新 `blossom.ts`・`src/compose/controller.ts`・Composer.tsx・ImageSettings.tsx・`src/post/body.ts`。package.json/lockは既存ハッシュ実装の直接依存だけ追加。
- テスト: `history-selection.test.ts`・`video-upload.test.ts`・`three-changes.html/tsx`追加。既存のStore/REQ/Reaction/Repost/著者分割/フォーカスの期待値と回帰テストを更新。
- README、Blossom/Reaction/フォロー関連記録を更新。

Storeテストで全件kind1/6/7、混合の順序違い・重複・遅延・起動同秒・保留反映、200件/4MiB、reset境界を検証。実rx-nostr＋ローカルWebSocketでも、100候補ずつの2REQ/1ソケット、EOSE後の候補入替、kind横断最新100件、新着と保留、著者分割合計100件と解除を確認。

ローカルHTTP＋署名付き模擬NIP-07で動画3形式の元Blob/hash/認証/MIME、3サーバーのエンコード、拒否/timeout、混在順序・画像コンバーター非呼出・本文編集・自動投稿なし・削除imeta除外を検証。200MiB境界は模擬Fileを使用し、大量の巨大ファイルを作っていない。チャンクhashはNode標準SHA-256と照合し、全体arrayBufferを禁止するBlobと中止でも検証。

Safariの総合UI fixture `/tests/three-changes.html?run=1` は外部送信なし。ポインター/タッチ/Tabの計算スタイル、設定のinput/select/range、各バッジ/フォーム/浮動ボタン、モーダル初期×・フォーカス/位置復元、ネストしたユーザー情報/動画、詳細の固定ヘッダー/フッター、元動画Blob・共有キューを確認する。リテラル拡張子を持たないURLとして、既存のローカルCC0動画を `%2E` で表記したURLにimetaを付け、動画分類・標準プレイヤー・終了時の解放まで確認する。実際のTab操作でもキーボードの枠表示を確認する。

## 制約・未確認

公開Blossomサーバーへテスト動画を送信していない。実拡張・実機iOS/Android、200MiB実動画の実メモリ/通信時間、全ブランド/コーデックの再生、サーバー配備版のCORS・容量・課金・MIMEの別名等は未実測。3分以内に送れない回線や、サーバー側の200MiB未満の上限では失敗する。署名プロンプト/送信済みデータを確実に取り消す保証はなく、HTTP timeout後も保存済みの場合がある。秒精度の起動境界と分割ごとの候補予算による履歴の限界は上記のとおり。

### 最終結果

`npm test`: 151件成功。`npm run build`: 成功。`git diff --check`: 成功。

Safari 1017×792と320×500で総合fixtureが成功。実際のTabキーでtextareaに共通リングが表示され、マウス操作では抑制されることも確認。320pxでは長いファイル名の動画エラーが折り返され、本文保持・HTTP/署名なし・横はみ出しなしを確認した。既存Blossom UI fixtureも320×500で成功し、画像4段階・EXIF回転・リレー専用画面・候補確認/明示適用・共有下書きに回帰がないことを確認した。公開サービスへのアップロードは実施していない。
