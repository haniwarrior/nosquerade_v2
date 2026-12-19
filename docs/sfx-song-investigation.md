# sfx-song対応の事前調査

> 以下は初期調査時点の記録です。現行のフォーク判定、空tracksの例外、再生上限は[JP-04対応記録](sfx-song.md#第7段階-jp-04-フォーク曲)を参照してください。

調査日: 2026-12-08（JST）。対象: nosquerade v2、開始時main `8e6b640`。開始時の作業ツリーはクリーン、同名ブランチは存在しなかったため、mainから `feature/sfx-song` を作成した。この記録のみ追加し、アプリ、CSS、依存、テスト、保存データ、通信・署名処理は変更しない。sfx-packは対象外。

「確認」は資料・現行ソースの静的調査または添付JSONの集計。「提案」は未実装の設計。参考コードの実行・移植・外部スクリプト組込みはしていない。再生音の聴き比べやiPhone実機試験はしていない。

## 1. 外部資料・版・ライセンス

### 参照先

- [カード実装ガイド](https://nokakoi.com/docs/sfx/cards/)。添付PDFの内容とも照合。
- [曲仕様](https://nokakoi.com/docs/sfx/song/): **Draft 0.2**。JSONの `version:1` とは別の版番号。作者による実験的な形式で、Nostrの公式な曲NIPではない。
- [参考実装 sfx-song.js](https://github.com/betonetojp/nokakoi/blob/a63fca8d94df7200e8a60e077cf9fcf02d95071d/js/utils/sfx-song.js): 正規化、カード、アプリ内再生の基準。以下の関数名・数値はこの版。
- [参考テスト](https://github.com/betonetojp/nokakoi/blob/a63fca8d94df7200e8a60e077cf9fcf02d95071d/js/utils/sfx-song.test.js): 正規化、取り下げ、タイマー、停止、interruptedの模擬確認。実機試験の証拠ではない。
- [studio.js](https://github.com/betonetojp/nokakoi/blob/a63fca8d94df7200e8a60e077cf9fcf02d95071d/docs/sfx/studio.js): ギャラリー/編集側の別プレイヤーと正規化。
- [ギャラリー](https://github.com/betonetojp/nokakoi/blob/a63fca8d94df7200e8a60e077cf9fcf02d95071d/docs/sfx/gallery/index.html): `../studio.js?v=48`を利用。カード本体と同一エンジンではない。
- [MIT LICENSE](https://github.com/betonetojp/nokakoi/blob/a63fca8d94df7200e8a60e077cf9fcf02d95071d/LICENSE): Copyright (c) 2026 betonetojp。複製/実質部分の利用時には著作権・許諾表示の保持が条件。今回は動作調査のみでコードは収録しない。曲データ自体の利用条件を、このソフトウェアライセンスだけで保証しない。

GitHub mainの確認時コミットは `a63fca8d94df7200e8a60e077cf9fcf02d95071d`（committer日時2026-12-07T15:33:48Z）。mainで取得したsfx-song.jsと上記固定版のバイト一致を確認。参考実装のSHA-256: `c69bfae98208596d1ba0d4ca5245d03fe77cd26ff243362252c941fd83ee7dfe`。公開サイトHTMLの取得時SHA-256はカードガイド `f6c811cd8e3937685473f15db03d1e6821cdff5c032a33f92d8b2b120c0e4be2`、曲仕様 `d3330ce5ea44d8149a85d43535687375c2618d34cc4d48effdd75ef883942cf5`。サイトの配信版とリポジトリ版が常に同期しているとは仮定しない。

Web取得ツールではガイドを開けなかったが、HTTPSの読み取り取得は成功。外部資料は一時ディレクトリでのみ閲覧し、リポジトリへコピーしていない。

### 添付資料

- `/Users/haniwar/Desktop/sfx-song : sfx-pack カード実装ガイド.pdf`: 1ページ、125,911 bytes。全ページを画像化して確認。PDFテキスト抽出の日本語に文字化けがあるため、抽出結果だけを根拠にせず、視覚確認と公開HTMLを照合した。SHA-256 `ba28d356abb09bf06530cd56a5202a394de54a48a49b1f7f50c32fc33f29e530`。
- `/Users/haniwar/Desktop/演奏データ.json`: 4,255 bytes、SHA-256 `430162931334e20f40274b04db67671f09bf64c67156aa05a5155252ad2d24f7`。曲オブジェクトであり、id/pubkey/tags/sigを持つ署名済みイベントではない。これだけで作者・d座標・署名の検証はできない。

### Nostr・Web Audio資料

[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)、[NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md)、[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)、[NIP-22](https://github.com/nostr-protocol/nips/blob/master/22.md)、[NIP-25](https://github.com/nostr-protocol/nips/blob/master/25.md)、[NIP-57](https://github.com/nostr-protocol/nips/blob/master/57.md)を確認。NIPは将来変わり得るので実装時に再確認する。

[Web Audio API 1.1 Working Draft](https://www.w3.org/TR/2026/WD-webaudio-1.1-20260922/)、[AudioContext状態](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/state)、[Web Audio利用指針](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices)を参照。ユーザー操作起動・resumeの非同期性・suspend/close・interruptedを考慮する。公開資料は端末ごとの実動作保証ではない。

## 2. データ仕様と実際の正規化

### 外側イベントと曲を分離する

確認: カード候補はkind:30078かつdが`sfx-song/`で始まるもの。`getSfxSongEventInfo`はさらに接頭辞後をtrimして空なら候補外とする。公開仕様では名前をASCIIスラッグとするが、参考実装はスラッグ正規表現を強制しない。参考実装はkindをNumberに変換し、最初の「文字列値を持つdタグ」を探すが、nosqueradeでは既存の署名済み原本と最初のdタグによる座標照合を維持することを推奨。変換して別座標とみなしてはならない。

提案: `isSfxSongEvent(original)`で名前空間を識別し、その内部で曲状態を `playable / withdrawn / invalid / unsupported-version` に分離する。不正な曲でも有効なNostrイベントなら専用の再生不可カードとし、他の30078やsfx-packは未対応のままにする。Nostr検証失敗は曲の不正とは別で、Repositoryで拒否する。

### sanitizeSfxSongの確認結果

| 項目 | 公開仕様/ガイド | 参考カード実装の正確な扱い |
| --- | --- | --- |
| version | 現在1、必須性の明文なし | 省略または数値1のみ受理。文字列"1"、null、その他は全曲拒否。出力は1 |
| title | 任意、日本語可、欠落時はd名 | 非文字列は空。U+0000–001F/U+007F除去、trim、JS slice(0,64)。曲タイトル→不正データ内の安全なtitle→d接頭辞後の名前の順。HTMLはescape。作者はイベントpubkey |
| bpm | テンポ、ガイド例40–300 | 有限number以外は120。40–300へclamp後、小数1桁へ丸める。数値文字列は既定値 |
| loop | 任意 | **boolean trueのみ**ループ。省略/false/1/"true"は非ループ |
| tracks | 最大4 | 配列必須。先頭4要素だけ検査。トラックが不正でも5番目から補充しない |
| track | wave/volume/steps | objectかつsteps配列でなければトラックを除外。有効stepが0なら除外。結果0トラックなら曲拒否 |
| wave | ファミコン構成が目安 | square / triangle / sine / sawtooth / noise の5種類。未知/省略はsquare。square×2などの構成比は強制しない |
| volume | ガイド例0.01–0.3 | 有限number以外は0.15。範囲外はclamp。0も0.01になり、ミュート指定ではない |
| steps | `[周波数または音名, 拍]` | 最初の8192配列要素を走査。pair配列以外をskip。余分な要素は無視。第2値は有限number必須 |
| beats | 拍単位 | 負/0/微小値も0.01へ、過大値は32へclamp。小数3桁へ丸めて保存 |
| pitched freq | 0=休符、音名も受理可 | 有限number、0または20–8000Hzを受理。範囲外をclampせずstepごとskip。保存時小数2桁 |
| noise freq | 1=打撃、0=休符 | 有限数なら正数を1、0以下を0へ補正。音名を解釈できればその正の周波数も1になる |
| 長さ | 4800拍の目安 | 各トラックでclamp後・丸め前の拍数を加算し、4800を超えたstepを入れずそこで終了。丸めた保存値の和の最大を曲長に使用 |
| 不正step | 詳細未規定 | skipされたstepの拍も消えるため、以降の発音時刻は前に詰まる。休符に置き換える処理ではない |

入力は曲オブジェクト、またはcontentが文字列のイベント様オブジェクトも受け取れるが、**曲JSONの文字列そのものを渡すと通らない**。getSfxSongEventInfoがJSON.parseしてから渡す。参考関数自体はNostr署名・64KiB・日時・期限検証を行わない。これはnosqueradeへ持ち込む検証境界ではない。

音名: trim後に大文字A–G、任意の`#`または小文字`b`、1桁のオクターブ（任意の負号）を解釈。小文字a、二重変化記号、音名の和音配列、複数桁オクターブ、数値文字列"440"は対象外。半音位置をC=0,D=2,E=4,F=5,G=7,A=9,B=11として、MIDI番号を `12*(octave+1)+offset+accidental` で計算し0–127以外を拒否、周波数は `440*2^((midi-69)/12)` を0.01Hzへ丸める。その後20–8000Hzの検査があるので、全MIDI音が通るわけではない。おおむねE0–B8が範囲内。休符は数値0で、"R"等の休符文字列はない。

取り下げ: JSON解析でき、tracksが配列で長さ0ならwithdrawn。これはsanitizeがnullになる理由の一つであり、全trackが不正で除外されたケースとは区別する。未対応version+空tracksでも参考カードのwithdrawn判定は成立するため、独自UIの状態優先順位は実装前に決める。NIP-09削除を併用できるという仕様説明はあるが、空tracksの取り下げと削除イベントの観測・完全削除保証は別問題。

丸めの注意: 4800判定は保存前の値で行うため、保存値の和が微小に4800を超える可能性がある。8192個の各stepの正方向丸め差の理論上限は約4.096拍。互換正規化後の上限検査をするなら、切り捨て/拒否/許容誤差を明文化する必要がある。名目の最大曲長は4800拍・40BPMで7200秒（2時間）で、4800秒ではない。

### 添付JSONの実測

version1、BPM155、loop省略（カード基準ではfalse）、タイトル「アイネ・クライネ・ナハトムジーク」。4トラック、合計379 steps、発音319、休符60。JSON内の数値は確認した範囲ですべて上記範囲内。

| track | wave | volume | steps | 拍数 | 秒数 |
| --- | --- | --- | --- | --- | --- |
| 1 | square | 0.12 | 91 | 40.002 | 15.484645 |
| 2 | square | 0.03 | 98 | 40 | 15.483871 |
| 3 | triangle | 0.25 | 72 | 40 | 15.483871 |
| 4 | noise | 0.17 | 118 | 40 | 15.483871 |

曲の基準長は最大の15.484645秒。0.167拍を3回使う箇所があり、1/6拍の厳密値に直してはいけない。トラック間の約0.000774秒差も原データ由来で、揃えるための自動伸縮は不要。これは算術集計であり実際の音声出力検証ではない。

## 3. 参考実装の音声合成・再生仕様

以下は主にsfx-song.jsのflattenSongNotes/scheduleTone/scheduleNoise/schedulePlayback/toggleSfxSongPlayback/stopSfxSongPlaybackの静的調査。

### 音程・ゲイン・時間

- 1拍=60/BPM秒。各trackの開始拍は0、休符を含めた累積拍から開始秒を決める。全trackに同じplayStartを使用。発音stepだけを一覧へまとめ開始時刻順に並べる。
- 音符の実発音時間は原則**拍の全長**。0.9倍等のgate係数、意図的な音符間の無音、固定attack、ADSR sustainはない。
- 音程付き音は音符ごとにOscillatorNode+GainNode。osc.typeは指定波形、frequencyは開始時点に指定。gainは開始瞬間にtrack.volumeへ設定し、音符末まで**線形**で0.0001へ下降、末でosc.stop。立ち上がりは瞬時で、リリース専用区間はない。クリック防止attackを足せば参考音からの変更になる。
- 各音のgainはdestinationへ直接接続。独立したmaster gain、compressor、limiter、panはない（実効master=1）。toneのphase/detune/periodicWaveやanti-aliasingの独自指定もない。Web Audio実装差は残る。
- track長が違えば短いtrackは残りを無音で待つ。個別trackを先にループさせず、曲長は最大のtrack拍数から決める。

### ノイズ

- contextのsampleRateに合わせた2秒・mono・Float32の白色ノイズを一度生成。各サンプルは一様乱数の[-1,1)。同じbufferを共有。
- 各打撃にBufferSource+lowpass BiquadFilter+Gainを作り、bufferSource.loop=true。filter cutoff=4000Hz。Q等は明示指定せずWeb Audio既定値。
- bufferの開始offsetは毎回0–1.5秒の乱数。ノイズは再生ごとにビット一致しない。比較は分布・スペクトル・減衰で行う。
- 実減衰時間D=max(音符残時間,0.03秒)。開始volumeからD秒で0.0001まで**指数**減衰。source.stopはD+0.02秒。
- 短いnoiseは次の音符や次loopへ重なる。よって4trackでもsourceの同時数は4を超え得る。20msの末尾は0.0001近辺の音を保つ。音程付き音と同じ線形エンベロープにしてはいけない。

### 予約・loop・終了

- 初回playStart=context.currentTime+0.05秒。予約lookahead=1.5秒、setTimeout間隔=250ms。
- 各発音時刻whenに対し、遅延した場合はstartAt=max(when,currentTime+0.01秒)。残時間=音符全長-(startAt-when)、0以下ならその音をskip。遅れた音を曲の後ろへずらさない。
- loopは最長trackの曲長で全trackを同期して繰り返す。cycleEndが予約horizon内に入ると次cycleを追加する。実cycle長は最低0.01秒。最初のEVENT等ではなくAudioContext時計が時間基準。
- 非loopはcurrentTimeがcycleEnd+0.05秒以後のscheduler tickで停止。表示の終了はtick分遅れる可能性がある。UI長さは四捨五入した秒でmm:ss表示。
- 全体で_currentPlaybackは1つ。同じ**button**を押すと完全停止、別buttonは同じイベントでも一旦停止し先頭から開始。pause/resumeや途中再開はない。
- ボタンがDOMから外れると次schedulerで停止する。これは画面遷移/画面外再マウントでも継続したい今回の方針と異なる。
- sourceをSetに保持しonendedでsource/gain/filterをdisconnect。停止時はtimer/rAFを解除し全source.stop/disconnect、Set消去。gain/filterの停止後解放はonendedにも依存。通常停止でAudioContext.closeはしない。
- contextがrunning以外ならresumeを呼ぶが、完了を待たずに再生状態へ進み、resume失敗をUIへ伝えていない。独自エンジンでは成功確認が必要。

### studio/galleryとの差

studio.jsのtone/noiseの基本的な合成式は同系統。ただしscheduler=200ms、lookahead=1.5秒、loop切替判定の先読み=0.35秒。テンポ倍率、範囲再生、track mute/音色/音量のUI上書き、track gainもある。ギャラリーはこのstudio.jsを使う。これらの利用者上書きまでカード標準音の基準に混ぜない。

studio側sanitizeSongはparseFloatによる拍/周波数の型変換、loopのtruthy判定、NaNのみを除外する箇所などがあり、カード側の有限number・loop===trueと一致しない。例えば拍の数値文字列、loop:"false"は結果が異なる。studioの音名変換はカード側のMIDI 0–127検査を持たず、生の周波数を返すため、特にnoiseへ音名を渡す境界でも差があり得る。今回はカード側の正規化と合成を互換基準にすることを推奨する。外部コードをそのまま移植せず、上記の表・式・検証例から独立したTypeScript設計を行う。

## 4. 公開仕様との相違・曖昧な箇所

| 項目 | 確認できた差/未規定 | 推奨 |
| --- | --- | --- |
| バージョン | Draft 0.2とJSON version1は別。省略の規定が明確でない | カード同様に省略=1、未知版は再生不可 |
| title/d名 | 仕様はASCII slug、実装は非空trimのみ | 座標は不変。表示だけ安全化。スラッグ違いだけで同一化しない |
| 波形 | 仕様は矩形×2/三角/ノイズが目安、実装は5波形任意 | 5波形・最大4trackを受理 |
| 不正値 | ガイドは安全化を推奨、細部未規定 | カードの既定値/丸め/skipを基準に明文化。危険な数値は必ず有限性確認 |
| 正確な音色 | 公開仕様にattack/filter/ramp数値なし | 第3節のカード合成値を標準とする |
| ノイズ | 任意乱数で音声サンプル一致はしない | 聴感と統計的比較。テストのみ固定seedを注入 |
| pause/共有 | 参考はbutton単位stop、DOM消失でstop | イベント実ID単位のアプリ共有状態を新設 |
| 最大曲長 | 名目4800拍でも丸め差あり | 上限判定・互換性例外を決める |
| 音量 | master/クリッピング対策なし | 安全な共通master案は互換音量との差として明示 |
| 背景 | タイマーやOS継続の保証なし | バックグラウンド無音/中断を正常な状態として扱う |

## 5. nosqueradeの既存実装・再利用範囲

### 表示能力判定はkind単独では足りない

確認: `src/event/data.ts:eventPageKind`は1/6/7/16/20/21/22/1068/1111/30023のkind単独判定。30078は全て未対応。`event/display.ts:displayableEvent/isUnsupportedEvent`、Repository.validatePage、reference/lookup.ts:unsupportedFromError、detail/controller.ts、PostCard、QuotePreviewがこの判定を利用している。

提案: `eventDisplayCapability(event)`のような**検証済みイベント自体**の判定へ必要な呼出し箇所を揃える。kind30078追加だけで全30078を対応済みにしない。名前空間一致は表示能力、曲データの成否はカード状態、送信可能性は別のガードにする。未知version・withdrawn・壊れた曲の生contentをPostBodyへ流さない。

### 取得・ページ・Reference

- `post/coordinate.ts:DisplayReference/coordinateOf/coordinateMatches`と`post/eventLink.ts:decodeAddressReference`が既に30078の座標を扱う。
- `nostr/repository.ts`のgetPage/get/getPreview、50件/2MiB LRU、in-flight共有、60秒座標alias、検証済み原本を再利用する。
- `account/coordinateNetwork.ts`、`nostr/coordinateReadiness.ts`の認証復元/read設定確定待ち、8秒/最大8リレー、直近有効応答元の選択、部分応答採用、世代中断、NIP-11を維持。新しい曲取得プールは不要。
- `components/EventPage.tsx`、`event/data.ts`、`user/navigation.tsx`は/note,/nevent固定IDと/naddr座標ページを既に提供。解決後の原本をPostCardへ渡す。naddrの異なる版はIDで分離する。
- `PostCard.tsx`本文分岐と`QuotePreview.tsx:ResolvedPreview`に共通SongBody（通常/compact）を接続する案。Reference一覧/詳細は既存DetailController/PostDetailModal/PostCardを使う。ArticleBody/PostBody内の参照配置・32件・再帰1段・一覧5件単位・履歴32は変更不要。
- ユーザーページ`user/pageQuery.ts`は現在[1,6,1111,16]を有限取得。**30078を直接検索する機能は現状ない**。kind16経由の曲を表示できるようにするのが最小案。ユーザーページへ曲を直接一覧するには別の取得仕様が必要で、今回の計画に勝手に含めない。

### Generic Repost

確認: `post/repost.ts:genericRepostKind/displayableRepostTarget/parseGenericRepost`と`nostr/genericReposts.ts:resolveGenericRepost`が対象kind・原本・署名・期限を確認。a座標は現在記事30023へ特化しており、単にkindリストへ30078を加えるだけでは足りない。`post/comment.ts:supportedPost`にもkind16原本の許可判定がある。

提案: sfx-songのイベント判定を原本許可へ追加し、30023専用a/ArticleAddress処理を既存Coordinateへ必要範囲で一般化する。固定版はe+埋め込み原本、最新版型はe+a+k+pを照合して共有座標取得へ接続する。ラッパー著者と元曲著者を保持し、既存TLのkind16受信枠・フォロー範囲・保留を変えない。保護イベントの埋込み禁止等を維持する。不正曲も専用カードで扱うか、送受信Repost許可をどこまで認めるかは第12節の判断事項。

### CW・ミュート

`components/ContentWarning.tsx`は解除前に子をmountしない。`mute/context.tsx:MuteGate`、PostCardとQuotePreviewの内外著者別判定を維持し、**曲parse、作者プロフィール、再生状態の購読、AudioNode生成を保護の内側**へ置く。署名/座標取得は既存イベント取得境界、曲JSON解析は表示・再生境界に分ける。未解除の別カードに再生中曲が現れてもタイトル/作者を露出させない。すでに再生中の著者をミュートした際は完全停止を推奨する（仕様決定が必要）。

### 作者名

`profile/repository.ts:ProfileRepository.getInfo`とclient.getProfileInfoを再利用。LRU256件/256KiB、同時1・待機32、優先順位、同一pubkey共有、成功キャッシュ通常5分、失敗通常1分（refresh時は別短い間隔）、検証済みkind0保存がある。

`components/ProfileUser.tsx`、`ProfileIdentity.tsx:profileIdentity/ProfileText`が名前優先順位、短縮npub、NIP-30、安全な画像fallbackを提供。曲の作者名だけなら既存InfoLookup＋identity計算/安全なProfileTextを利用し、フルProfileUserのアバター/NIP-05問い合わせまで不要に増やさない。画面内/保護解除後だけ低優先度取得、unmountでconsumerを解除。kind16の場合、曲の作者表示は**元曲pubkey**、🎭や低評価/コピーの既存外側操作は**ラッパーpubkey**という既存責務を区別する。通常投稿に作者行を追加する変更は不要。

## 6. フッター操作の対応方針

重要: 現行kind30023は再生機能のない記事表示を再利用できるが、全操作ができるお手本ではない。PostFooterは記事の返信/引用をdisabledにし、resolveComposeTargetとreactionPayloadも記事を許可していない。sfx-songの全操作は**表示対応の後に別段階**で行う。

| 操作 | 現行実装と送信 | sfx-songの提案・NIP根拠 | 必要箇所/受信影響 |
| --- | --- | --- | --- |
| 返信 | compose/controller.ts、resolve.ts、comment.ts。通常kind1(NIP-10)、既存Comment/Poll等は1111。CommentScopeはroot1/7/1068、A/aを拒否 | NIP-22の1111。曲をroot A=`30078:pubkey:d`、K=30078、P=作者、直接parent a同座標+k+p、さらにe=表示した実IDを保持。返信への返信ではroot座標を継承、parent eは1111実ID | CommentScope/parent検証、compose/target解決、commentDisplay、ReplyResolver、inbox親証拠と永続復元の対応が必要。現行commentDisplayは同じscopeにa+e併記を許容しないので要調整。pだけで自分宛と判定せず、実原本/座標/著者の証拠を確認する |
| 引用 | kind1＋q(ID,hint,author)、本文note/nevent。対象1/7/1068/1111等。記事不可 | NIP-18/NIP-21。まず表示した版の実IDをq＋neventで引用する案。最新版を意図する引用ならq座標＋naddrと明確に区別 | compose/target.ts/resolve.ts、PostFooter、入力対象プレビュー。受信のq/naddr解析は既存利用。QuoteしただけでReply扱いにしない。自分宛ては既存の本文Mention/厳密返信条件を維持 |
| Repost | kind1→6、他対応kind→16。記事はlatest/fixedを区別 | NIP-18の16。e=実ID＋有効relay、p=原作者、k=30078。latestにはa座標、fixedは原本JSON（保護制約維持） | post/repost.ts、compose/repost.ts/resolve.ts、genericReposts、supportedPost、イベント取得/検証・証拠保存。通常TLのkind一覧を増やさず16の既存経路で受信 |
| Reaction | kind7。reaction/events.tsが1/7/1068/1111に制限。e/p/k、独自絵文字tag。OwnReactionStoreはkind+ID | NIP-25に従いe=実ID、p=作者、k=30078、Addressableにはaも付与する案。状態キーは表示した版のkind+実IDを基本とし、座標だけで版間共有しない | reactionPayload、ownReactionKind/ownReactionTarget（現状aがあると拒否）、store型/保存復元/削除、ReactionAction、compose.resolve、通知対象解決。post/reactionEventの構造パーサーは30078のa/kを表現できるが、送信/点灯/通知全体が対応済みではない |
| Zap | NIP-57の9734を署名しLNURL callbackへ送信、9735を検証。記事はe+k+aあり | 既存zap target/recipient/endpoint/請求書/receipt検証を利用し、実ID+kind30078と座標aを保持する案。支払先は元曲の既存zapタグ/作者プロフィールルール | zap/data.ts:zapEvent/zapCoordinate、controllerのrecord、payment.ts、history/receipt/publicReceipt/storeのkind/座標制限。aは記事専用parseArticleAddressから共通Coordinateへ。単にZapIndicatorを有効にしない |
| ユーザー情報 | UserInfoContext、ProfileRepository、native dialog | 既存🎭を維持。直接曲は曲pubkey、Repostの外側操作は従来の責務 | 基本再利用。曲作者行の読み取りとフッター操作を別管理 |

送信先: 通常投稿/1111/引用/16/7/削除はComposerControllerの既存write有効リレー、同じ署名済み再試行・肯定的OK確認を使用。対象取得に使ったreadリレー/ヒントを勝手にwriteへ追加しない。Repostのeタグには確認済みの元リレーhintが必要。Zap9734は通常EVENT公開ではなくLNURL callbackへ渡し、receipt用relaysは既存receiptRelays/read設定を利用する。受取人解決・NIP-57検証を省略しない。

通知: 自分宛てReply/Mentionは現在kind1/1111、Reactionは別経路。曲宛1111を正しく認めるにはroot/parentの座標とID証拠を拡張するが、`#p`にあるだけの候補を採用しない。kind7を自分宛てタブへ新しく追加しない。既存Reaction通知`nostr/reactions.ts`の#p取得自体は利用できるが、表示対象解決・own reaction履歴のkind/a制限は別途直す。通常TLの購読対象kind・取得予算の増加は不要。

スワイプ: `swipeMenu/actions.ts:swipeCopyValue/swipeAddress/swipeEventDestination`が30078のnevent/naddr/JSON、naddrページ移動を既に提供。外側原本をコピーし、低評価は外側著者を対象とする現行仕様のまま。追加メニュー・エンコーダーは不要。

## 7. 独自再生エンジン設計案（未実装）

### 所有と状態

アプリ寿命のSongPlayerを1つ、ルート/カードの外側で所有しContextから配る。通常/簡易カードとフローティング操作はuseSyncExternalStore等で同じ状態を読む。キーは**検証済み原本のevent.id**、coordinateは案内情報。再生開始時に正規化済みscoreの不変snapshotを保持し、同じIDのカードは共有、別版IDは別曲として明示操作時だけ切替える。naddr解決更新だけでは演奏内容を変えない。

状態案: idle / starting / playing / pausing / paused / interrupted / ended / error。曲タイトル・原本ID・座標・曲長・経過時間・loop・エラーを保持。開始/曲切替/終了にはgeneration tokenを使い、古いresume/close Promise、onended、タイマーが新曲へ作用しないようにする。進捗でApp全体や全TLを再描画しない。メタデータと時間の購読を分け、可視カード/浮動ボタンだけ4–10Hzを目安に通知する。

### 開始・pause・resume・stop

- 最初の利用者のclickからAudioContext生成/resumeを直接開始。await後にrunningを確認してから音を予約し、拒否/未対応は操作可能なエラー表示。自動再生/勝手な復帰はしない。
- singletonは**音楽専用**contextを所有する案。他の通知音/動画/メディアと共用するとsuspendでそれらまで止まるため共用しない（現状nosqueradeに音楽contextはない）。
- pauseはscheduler停止後、context.suspendの完了と時計を確認して経過位置を確定する案。context時計も予約済みsourceも凍結するので、音程位相・noise位置・減衰途中を保って途中再開できる。再開はユーザー操作からresume成功後にschedulerを再開。停止済みsourceは再startできないため、stop→再生成方式と混同しない。
- suspend/resumeの実挙動はiPhone試験が必要。もしsource再生成が必要なら、音符途中のenvelope値とnoise offsetを保持し、attackを再発生させない。線形/指数減衰の残部を計算する。異なる位相・ランダムnoiseになる場合は完全一致とは説明しない。
- 完全停止/曲変更はsource全件stop、gain/filterを含む全graphを明示disconnect、timer/rAF解除、カーソル/offset初期化。通常停止はcontextをsuspendして再利用可能、ログアウト/アカウント変更/pagehide/disposeではcloseしbufferも破棄する案。onendedにだけ解放を依存しない。
- 同曲の再生ボタンはpause/resume、別曲の明示再生は現曲stop→新曲。自然終了はended/idleへ移し浮動ボタン非表示。loop曲の表示は1周分総時間＋周内時間を基本案とし、総経過を別に出すかは判断事項。

### スケジューリング

参考と同じ絶対AudioContext時刻・拍累積・全track共通開始点・noise/tone数値を使用し、独自のtrackカーソルから予約する。全曲分AudioNode生成はしない。lookaheadやtickは実装手段であって音色仕様ではない。初期案は25ms tick/100ms ahead、起動余裕50ms、上限付きの予約sourceを管理。前景の長いメインスレッド停止で遅れた音は参考と同様残部だけ予約/終了音skipし、無制限な追いつきループを避ける。密集step/極短loopには1tick処理数上限を設ける。限界時に黙ってテンポを変えず停止・エラーとする。

トラックごとの累積時刻で同期し、短いtrackは最大長まで無音。loopは曲全体の最長track時刻で同期。noise tailはloop境界をまたいでよい。極短loopは境界をまたぐ打撃が重なるので、単純な「1track1source」予算では足りない。

### SPAとライフサイクル

スクロール、ホーム/@切替、詳細/設定/投稿フォーム、SPAページ移動、カードunmountではplayerを破棄しない。TL holdUpdatesは取得/表示の制御なので、再生時間へ接続しない。アカウント/method変更・ログアウトは既存AccountControllerの通知で完全停止。リレー設定変更だけでは再生中の検証済みsnapshotを捨てない。

ページのreload/離脱/pagehide（BFCacheを含む）は完全停止し、pageshowで自動再生しない。ブラウザータブ切替/ロック/電話等は別のOS中断で、`interrupted`やsuspendedを観測して実音が止まったのにUIだけ進めない。`visibilitychange`だけで「アプリ離脱」と同一視するかは未決定。アプリ内タブ切替は明確に継続する。

### iPhone Safari/PWA

確認資料ではページ離脱・タブ切替・最小化・画面ロックでinterruptedになる場合があり、resumeが必要。PWAでも常時バックグラウンド演奏/タイマー精度を保証しない。状態変化のタイミングは機種/OSに依存する。ネイティブアプリ並みのロック画面再生を約束せず、別audio要素の無音再生やautoplay回避hackは導入しない。context.resume失敗、中断中pause、復帰後resume、イヤホン/Bluetooth/出力経路切替を実機試験する。

## 8. カードとフローティングボタンの設計検討

### カード

通常SongBodyは識別名、曲名、作者、BPM、正規化後track数、loop、再生/pause、stop、時間/進捗を表示。compactも同じscore/playerを使い、曲名/作者/操作に絞る。通常/compactの別実装でparser/playerを重複させない。取り下げ/未知version/不正は安全なタイトルと理由だけにし、JSON・任意HTMLを出さない。入力欄inset/button outer shadowの既存原則とテーマtokenを使用する予定。今回はCSS/カードを作らない。

### 現状の浮動UI

- `styles/composer.css:.compose-floating`: **現在は右下ではなく水平中央**、left50%+translateX(-50%)。44×44px円形、z-index12。bottomはsafe-area+home-tabs-space+home-viewport-bottom。本文フォームの隠れ量からopacity/可否が変わる。
- `styles/feed-tabs.css`: 中央の64×44pxボタン2個、gap12、左右padding最低12、下safe-area、z-index11。ホーム/@だけで表示し、home-tabs-space=56pxを確保する。
- `--floating-glass-background/blur/shadow`を両者が使用。タブはscrollY>8pxでopacity0.35。reduced-motionではtransitionなし。投稿ボタンのopacityは`--compose-progress`との積で、タブと完全同一の挙動ではない。
- `compose/floating.ts:observeComposer`は1rAFで測定、ResizeObserver、focus/scroll/resize/visualViewportを監視。editable focus＋高さ差>max(150px,layoutHeight*0.2)＋scale≈1でソフトキーボード判定し、dataset.homeKeyboardとviewport下余白を更新。`feed-tabs`はkeyboard時visibility:hidden/pointer-events:none。新たな似た監視は増やさない。将来の音楽ボタンも同じkeyboard状態で非表示・操作不可にする案とし、音楽再生そのものは停止させない。
- `reaction/press.ts:ReactionPress`: 500ms、8px移動cancel、pointercancel/up/leaveと後続click抑止を再利用可能。浮動stopの長押しでは通常tap pause/resumeと二重実行しない。キーボードから完全停止できる導線もカード側に残す。

提案する320px配置: 左右safe-area+12pxに44pxの音楽/投稿、中央140pxのタブ群を**絶対に独立した列**へ配置。safe-areaが0ならmusic=[12,56]、tabs=[90,230]、compose=[264,308]で本体間34px。タブnavの現行padding込み外形164pxなら[78,242]で22pxの余地。影・focus ringもこの余地内で確認する。音楽ボタン非表示時も中央/右を動かさず、音楽の空席を保持。横向き大safe-area/320px未満ではこの算術だけで保証せず実測し、必要ならtab幅/gapに限定したresponsive調整を検討する。

既存buttonを横へ動かすだけでなく、投稿ボタンを右下へ移すこと、現行の縦積みbottom/home-tabs-spaceと重なりを見直す必要がある。今回は将来設計であり配置は変更しない。

native dialogはtop layerなので通常z-indexの浮動ボタンはその前へ出ない。modal中は背景ボタンがinertになることを尊重し、音楽は継続するが浮動ボタンを押せるとは限らない。新しいtop-layer音楽popupで割り込まず、必要なら既存modal内の曲カード操作を使う。モーダルを開く/閉じること自体で再生stopしない。

## 9. 安全性・負荷の上限案

以下は提案値であり性能測定後に確定する。既存のNostr通信上限を緩める理由は現時点でない。

| 対象 | 上限/方針案 | 理由/互換性への影響 |
| --- | --- | --- |
| 原本 | 現行MAX_EVENT_BYTES=64*1024、署名/ID/日時/期限を維持 | JSONだけ64KiBではなくタグ/署名込み。原本過大なら曲parserへ渡さない |
| 正規化 | 最大4track、先頭8192要素/track、全体32768走査以下 | 実際は64KiBが先に効く場合が多い。巨大未知フィールド・深いJSONもbyte上限で先に制限 |
| 数値 | Number.isFinite、bpm40–300、volume0.01–0.3、freq0または20–8000、beat0.01–32 | NaN/Infinity/1e309/数値文字列を曖昧に通さない。scoreと原本を分離 |
| 曲長 | 最大4800拍、最大7200秒を名目の互換上限 | 正規化後丸め超過の扱いは別途確定。安全のため短くした場合は仕様差と表示する |
| 密度 | 発音開始数を時間窓で検査（初期案64 starts/100ms）、max256 source/768 per-note AudioNode | 短noiseの重なりも数える。適合scoreでも過密なら再生不可になり得る独自制約。端末試験で調整し、dropして黙って違う曲を鳴らさない |
| scheduler | 25ms tick/100ms ahead案、1tick処理上限、pause/stop時timerなし | バックグラウンド精度は保証不可。参考の1.5秒予約を密集曲にそのまま使うと大量sourceになる |
| noise | context毎にmono2秒buffer1個 | sampleRate48kHzで約384,000 bytes。source間共有、context破棄で解除 |
| master | track volumeは保持。共通headroom gain `min(1, 0.8/max(sum(track volumes),epsilon))` 等を候補にする | 参考にmasterなし。4×0.3だけでも1.2、noise重なりでさらに増す。式だけではnoise重畳を保証しないため密度/実peak測定/必要ならlimiter。音量差は利用者判断事項 |
| 正規化キャッシュ | 検証済み実IDでLRU32件/2MiB程度、再生snapshot1件は別にpin | 原本のRepository容量を増やさず、payloadを永続保存しない。JSオブジェクトの実メモリは推定なのでbyte/count両方制限 |
| React | metadataとclock購読を分け、可視UIのみ4–10Hz、非表示では更新停止 | schedulerをReact effect/カード数分作らない。画面外曲はparse/作者取得しない（再生snapshot除く） |
| cleanup | sources/gains/filters/タイマー/listenerを単一ownerで管理、終了時ゼロ確認 | ページhide/account変更のlate Promise/イベントで再生が復活しない |

参考は毎音sourceを作るため、最短0.01拍・300BPM=2msの連続音で、1.5秒先読みだけでも4trackで数千sourceを予約し得る。音符の全長が長いsourceも上限管理に含める。persistent oscillatorへ単純置換するとphaseや発音開始条件が変わるので、無断の最適化にはしない。

タイトルはReact textとして表示し、参考のHTML生成をコピーしない。制御文字除去・長さ制限を共通方針で行い、UTF-16 sliceによるサロゲート分断を避ける案（表示上の差）。rawJSON/取得先/演奏データを診断ログへ追加しない。

## 10. 変更候補ファイル・段階的な実装計画

1. **データ契約・表示能力**: 新規`song/data.ts`等に独立したparse/normalize/状態型、`event/display.ts`周辺にイベント単位capability。`event/data.ts`、`nostr/repository.ts`、`reference/lookup.ts`、`detail/controller.ts`、PostCard/QuotePreviewのkind単独判定を整合。署名境界と曲状態を分離する。まず再生不可カードも生JSONを出さない。
2. **独自playerと合成試験**: 新規`song/player.ts`/audio graph/scheduler等。App/main寿命のowner/Contextを追加し、mock AudioContextとOfflineAudioContextで確認。外部コード・ライブラリは不要。pause/resume・stop・generation・cleanupを先に完成。
3. **通常/compactカードと作者**: 共通SongBody、既存ProfileInfoLookup、ContentWarning/MuteGateの内側に接続。ページ/Reference/詳細の同ID状態共有を確認。フローティングUIはまだ別段階。
4. **kind16受信**: post/repost.ts、nostr/genericReposts.ts、validation.ts:embeddedNote、post/comment.ts:supportedPost、必要なtimeline/store/キャッシュ復元、user/pageQueryの既存16検証を整合。TLの直接購読は増やさない。
5. **操作の段階解禁**: compose/{resolve,target,comment,controller,repost}.ts、post/{comment,commentDisplay,reactionEvent}.ts、reaction/{events,store}.ts、nostr/reactions/ownReactions、replyFilter/resolver・inbox保存、zap/{data,payment,controller,history,receipt,publicReceipt,store}。NIP-22座標返信、NIP-25 e+a、NIP-57 aをそれぞれ独立して試験する。表示を作っただけで操作を有効化しない。
6. **フローティング配置**: App、Composer、compose/floating.ts、styles/{composer,feed-tabs}.css、必要な共通floating controls。既存token/keyboard判定/ReactionPressを再利用。320px・safe-area・top layerで実測。
7. **実機と公開イベントの読み取り確認**: ユーザーの操作で音を確認。公開リレーへテスト投稿せず、署名/支払はローカルfixtureのみ。結果に基づき上限と音量方針を確定。

既存`swipeMenu/actions.ts`とnaddr単独ページの新しい取得・コピー方式はそのまま利用できる。naddr取得サービス、常時購読、別プロフィールRepositoryを新設する必要はない。UIの作者表示のために通常投稿のヘッダーを変更しない。

## 11. テスト計画

### データと互換性

- version省略/1/未知/文字列/null、title欠落/制御文字/64境界/サロゲート、d接頭辞/空名/不正タグ/複数d、他30078/sfx-pack。
- 5波形、未知波形、volume/BPM既定・clamp・丸め、数値文字列・非有限値、音名#とb/オクターブ境界/大小文字、休符0、noise正/0/負/音名。
- steps/pair不正、8192境界、先頭4trackのみ、4800境界と丸め差、不正stepによる詰まり、全休符、全不正track、取り下げと未知versionの優先。
- 添付JSONを独立して正規化し、379step・4track・BPM155・loopfalse・40.002拍/15.484645秒の予測と照合。原JSONと署名済みイベントを改変しない。

### 合成・scheduler

- mockのAudioParam予約時刻を確認し、tone線形/noise指数・cutoff4000・最低30ms+20ms tail・開始余裕50msを数値比較。
- OfflineAudioContextで代表waveの周波数、音量比、減衰、track同期、休符、異なるtrack長、loop境界を確認。noiseは固定seed注入で統計/スペクトルを比較し、参考実装のランダム音とbit一致を要求しない。
- 再生/pause/resume/stop、曲変更、同ID複数カード、同座標別IDの版固定、遅延resume/onended、context起動失敗/interrupted、終了時source/timer/listenerゼロ。
- 0.01拍/極短loop/noise密集/2時間相当を時間加速mockで試験し、発音処理・予約数・メモリ上限を測定。音が欠けたのに成功扱いしない。

### イベント・画面・通信

- 署名済み30078 sfx-song/other/pack、30023、kind16の埋込み/ID/座標、署名不正/座標不一致/期限切れ/64KiB超過、withdrawn最新版、同timestampのID比較。
- note/nevent固定版、naddr最新版、準備待ち・離脱・世代変更、部分応答、本文/単独/詳細のin-flight/cache共有。直前の起動競合試験を必ず回帰する。
- 通常/compact、Quote/Reference/Repost、詳細/Reference一覧/単独/ユーザーページ16、CW外側/内側・未解除の非mount/作者取得なし、ミュート内外著者の区別。
- 同じ曲を再生したままスクロール、home/@、設定、Composer、詳細終了、SPA戻る/進む。ログアウト/アカウント切替/pagehide/reloadでは停止し復活しない。
- 各footerの本当の送信対象・kind・e/a/q/k/P/pと署名済み再試行、Reaction変更/削除/点灯/別アカウント、Zap要求/receipt/受取人・改ざん拒否。曲宛1111の自分宛受信・親証拠復元を検証し、pだけの無関係候補やReactionを受信箱へ混入させない。
- 320/375/1280px×通常/こたつ、safe-area/キーボード/zoom/回転、浮動4操作の矩形と影、長押し後の誤click防止、Tab/Enter/Space/完全停止のアクセシビリティ、native dialogのtop layer。
- 実iPhone Safari/PWAで利用者操作のcontext起動、pause/resume、ロック、電話、タブ切替、イヤホン/BT、バックグラウンドの制約と復帰を確認。公開リレー投稿・実アカウント署名・実Zap請求/送金はテストしない。

今回は調査のみなので、これらのテスト実装/実行や音声再生は行っていない。アプリのテスト・ビルドを実施してsfx対応が動作済みであるかのように報告しない。

## 12. 未確認事項・判断が必要な点

1. **互換基準**: カード版sfx-song.jsを基準にする推奨。studio/galleryのparseFloat/truthy loop/利用者上書きは標準に取り込まない。
2. **安全な音量**: 参考master=1を維持するか、控えめな共通headroom/必要時limiterを入れるか。音量の完全一致とピーク安全性は同じ目標ではない。
3. **過密/長尺の制約**: 名目2時間・最大stepの互換範囲をどこまで再生可能にするか。上限到達時は明確な再生不可表示にし、暗黙に違う演奏へしない。
4. **不正/withdrawnイベントのfooter**: 専用カードは必須だが、署名済みで曲が不正/取り下げの際にも返信・Reactionを許すか。初期はuserinfo/コピー/移動のみとして操作を段階解禁する案。
5. **引用/Repostの版**: 固定neventか最新版naddrをどの操作で使うか。Repostは既存記事のlatest/fixed設計を利用可能だが、曲でも同じ既定を採用するか決定する。
6. **OS中断/非表示**: アプリ内タブは継続。ブラウザを背景へ移す際は停止/一時停止のどちらか、戻って自動resumeするか（推奨は利用者再開）を決める。PWA背景再生を保証しない。
7. **ミュート変更**: 再生中作者をミュートしたら完全停止を推奨。Repost外側著者と曲作者のどちらが対象かも明示する。
8. **浮動UIの範囲**: home以外のページ/設定でも音楽操作を表示するか、modal中にどの既存操作導線を許すか。音楽継続と背景button操作可否を区別する。
9. **実音・公開環境**: 添付JSONの実演奏・参考音の聴き比べ・iPhone/PWA・公開sfxイベント受信は未実施。kind0作者名も添付JSONからは特定できない。参考はノイズ乱数/ブラウザー音源差があるため完全一致は主張しない。
10. **仕様更新/削除**: repeat記法は仕様案で検討中、現時点では実装対象外。NIP-09削除の取得/効力は空tracks取り下げと分けて、既存削除ポリシーと整合させる。

## 調査段階の成果と変更範囲

追加はこの文書だけ。`feature/sfx-song`上で調査終了。アプリ/CSS/依存/既存テスト/設定/保存データの変更、実リレー投稿、実署名、commit/push/deployは行わない。資料アクセス、ソース静的調査、PDF画像確認、添付JSONの算術集計を実施した。実装前に上記判断事項を確定し、段階1から進めることを推奨する。
