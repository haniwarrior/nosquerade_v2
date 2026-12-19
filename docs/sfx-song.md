# sfx-song 第1段階：解析・カード表示

この文書は段階別の履歴を保持する。第1〜4段階の送信未対応・🎭のみという制限は第5段階で置き換え済み。第6段階ではアイコンを共通SVGへ変更した。現行の詳細は末尾の段階記録を参照。

## 対応範囲

kind:30078かつ既存座標規則で選ばれる最初のdタグが`sfx-song/`で始まり、接尾部が空白のみでない検証済みイベントを扱う。識別時はd値を変更しない。他の30078・sfx-packは未対応のまま。Nostr検証、名前空間判定、演奏データの状態、送信許可を分離した。

既存Repositoryのnevent固定ID／naddr有限最新版取得を利用し、Reference・Quoteの簡易表示、Reference一覧・詳細、投稿詳細、単独ページへ接続した。取得・署名・座標照合・部分応答・認証復元待ちの方式や予算は変更していない。通常TLとユーザーページの購読kind、Generic Repostの受信対象、送信可能kindは増やしていない。

## 参照資料と互換性

- [カードガイド](https://nokakoi.com/docs/sfx/cards/)
- [曲仕様 Draft 0.2](https://nokakoi.com/docs/sfx/song/)
- [カード用参考実装（固定コミット）](https://github.com/betonetojp/nokakoi/blob/a63fca8d94df7200e8a60e077cf9fcf02d95071d/js/utils/sfx-song.js)

参考実装のMITライセンスと数値・動作は事前調査記録で確認済み。ソース移植や外部スクリプト実行は行わず、独立したTypeScript正規化処理を実装した。studio／ギャラリー固有の補正は混在させない。[事前調査](sfx-song-investigation.md)は保持する。

## 正規化

`src/song/data.ts`で原本を変更せず別データを生成する。

- version省略・数値1を受理。JSON解析済みの空tracksはversionより先にwithdrawn、それ以外の未知versionはunsupported-version。不正JSON・有効トラック0件はinvalid。全休符はplayable。
- titleは文字列の制御文字除去・trim後、Unicodeコードポイント64文字まで。空なら安全化したd接尾部、さらに空なら「無題の曲」。参考実装のUTF-16単位切断から意図的に変更し、サロゲートペアを分断しない。
- BPMは有限数のみ、既定120、40〜300へ制限し小数1桁。loopはtrueのみ。
- 最初の4トラックを検査し後続から補充しない。steps配列と有効stepが必要。waveはsquare／triangle／sine／sawtooth／noise、未知はsquare。volumeは有限数のみ、既定0.15、0.01〜0.3（0も0.01）。
- 各steps先頭8192要素を検査。拍数は有限数を0.01〜32へ制限し小数3桁。数値文字列は暗黙変換しない。不正stepは休符に置換せず除外する。
- 音程波形は0を休符、20〜8000Hzを小数2桁へ丸める。音名はA〜G、任意の#／b、負号可の1桁オクターブ、MIDI 0〜127。十二平均律440×2^((MIDI−69)/12)で変換。noiseは有効な数値／音名の正数を1、0以下を0にする。
- clamp後・丸め前の累積4800拍を超えるstepでトラック処理を終了。保存拍数は丸め後の合計で、微小超過をstep数×0.0005と浮動小数誤差の範囲内で許容する。最長トラック拍数×60/BPMを1周分の演奏時間とし、短いトラックは伸ばさない。

## 表示・保護・作者

`SongCardBody`を通常／簡易表示で共有。既存カードの日時・kindバッジ・背景・影を使用し、曲名、作者、BPM、トラック数、mm:ss、通常表示ではループ有無を表示する。playableでも「再生機能は未実装です」と案内し、再生ボタン・AudioContextは生成しない。再生不可状態は「取り下げられています」「再生できません」「未対応の演奏データ形式です」。HTMLはテキストとして扱い生JSONを露出しない。

作者は演奏イベント自身のpubkeyを使い、既存ProfileContext・ProfileRepository・プロフィール名優先順位・キャッシュ・取得制限を共有する。未取得／名前なしは短縮npub。画像や追加NIP-05問い合わせはなく、名前は既存ユーザー情報モーダルを開く。フッターは🎭のみ。既存の低評価・nevent／naddr／原本JSONコピー・移動は変更しない。

ContentWarning／MuteGateの内側に配置し、解除前は本文コンポーネントをマウントしない。画面外は既存可視性判定で解析と作者取得を遅延する。曲名や作者も保護対象。

## キャッシュ・負荷

`src/song/cache.ts`のLRUは実イベントID別、最大32件・推定2MiB。正規化済みの凍結データだけを保持し、原本や音声は重複保存しない。大きすぎる単一結果はキャッシュしない。同じ座標の異なる版は別管理。永続保存・新しい通信プール・常時購読は追加しない。既存64KiBイベント制限に加え解析入口も64KiBへ制限する。

## 検証

2026-12-09、ローカル署名済みfixtureと模擬WebSocketで確認。

- データ境界、状態優先順位、音名・noise・休符、8192step／4800拍と丸め、原本不変、LRU容量と版分離。
- 署名・ID・期限・座標・サイズ拒否、固定版／最新版、共有in-flight・キャッシュと購読解放。
- 実Appのカード・Reference／Quote／一覧／詳細／単独ページ、作者の共有取得・失敗時npub、kindバッジ・原本JSONコピー。
- CW外側／内側、ミュート、画面外の非解析・作者非取得、AudioContext生成0回。
- 320／375／1280px×通常／こたつの6組でDOM矩形の収まり・長い名前の省略と表示操作を確認。
- 既存naddr起動回帰（実App・認証復元・ポリシー・TL、preview1回・旧世代破棄0回）、部分WebSocket応答・手動取得からの共有反映も成功。

最終検証は`npm test` 816件成功・失敗0、`npm run build`成功、`git diff --check`成功。ビルドには既存の動的import／チャンクサイズに関する警告が残る。公開リレーへの投稿、実アカウント署名、実Zapは実施していない。

元の添付「演奏データ.json」は今回の最終確認時点で指定パスに存在せず、新実装との再照合は未実施。事前調査の155BPM・4トラック・379step・40.002拍・約15.484645秒は実装後の実測値としては扱わない。iPhone Safari／PWA実機と公開イベントでの確認も未実施。

## 次段階

音声再生・AudioContext・スケジューラー・フローティング操作・送受信拡張・Generic Repost・sfx-packは未実装。今回ここへ進まない。将来のモバイル再生はバックグラウンド移行で一時停止し、復帰後は利用者の操作で再開する方針のみ記録する。


# 第2段階：音声再生エンジン・再生UI（2026-12-11）

上記第1段階は実装当時の記録として保持する。以下は第2段階で置き換えた仕様。

## 構成と演奏互換性

`src/song/audio.ts`は正規化済みscoreだけから発音時刻の有界インデックスと音声グラフを生成する独立実装。参考カード用固定コミットの数値・合成仕様を照合し、ソースの移植や外部実行は行っていない。`src/song/player.ts`のアプリ共通SongPlayerが1曲のセッションを所有し、Reactから独立してAudioContext・予約・状態を管理する。

- tone：Oscillatorの指定波形・正規化周波数、開始gain=track.volume、拍数×60/BPMの末まで線形で0.0001へ減衰、その時刻でstop。独自attack／ADSR／gate／detuneは追加しない。
- noise：context毎に共有する2秒mono・一様[-1,1)白色雑音。loopするBufferSource、開始offsetは[0,1.5)秒、lowpass 4000Hz・QはWeb Audio既定値。D=max(音符長,30ms)でvolumeから0.0001へ指数減衰し、D+20msでstopする。短いnoiseとloop末尾の重なりを許容する。
- 全トラック共通の開始時計はresume成功後のcurrentTime+50ms。休符を含む累積時間を使い、短いトラックは残部無音。loopは正規化済み最長トラック長を共通周期とし、開始時計+周回数×周期で予約する。積み重ねたタイマー時刻は使用しない。
- 非loopは曲末+50ms以後に自然終了。noiseの末尾を保持し、その後は進捗0へ戻す。

参考実装との差は、カードが消えても再生を継続すること、一時停止・途中再開、共有ID状態、安全上限、以下のピーク制限とスケジューラー。乱数noiseの完全一致やブラウザー間のビット一致は保証しない。参考実装との実際の聴き比べは未実施。

## 音量と安全上限

track.volumeの比率は変更しない。master相当はunity。最終段に65,537点のWaveShaperを置き、通常域は恒等変換、±0.98を超える合成ピークだけを制限する。参考実装にはない安全対策で、過大ピークには歪みが生じ得る。UI音量や設定・永続保存は追加しない。32音同時のOfflineAudioContext試験で±0.98内への収まりを確認した。

lookaheadは150ms、tickは25ms。全曲のAudioNodeは事前生成しない。発音開始64回/100ms（loop境界も含む）を事前検査し、超過は明示的な再生失敗。保持source上限256（tone2／noise3 nodeなので音符用最大768 node＋出力段）、1tick処理上限512。事前インデックスは最大4×8192step由来で有界、同時に1セッションだけ保持する。通常の曲や全休符は受理する。

未予約音が5ms以上過去になった場合はエラーで完全停止する。過去音符の一斉発音、音符の無言の間引き、追いつきループは行わない。PC背景タブでもブラウザーのタイマー制限により停止する場合があり、背景継続は保証しない。上限値は模擬試験と代表fixtureで検証した初期値で、端末性能に応じた今後の確認が必要。

## 状態・AudioContext・解放

停止／開始処理中／再生中／一時停止中／失敗を区別する。利用者の再生操作の同期経路で初めてAudioContextを生成しresumeを呼ぶ。完了・running状態を確認後に再生中へ進む。世代トークンにより古いresume／suspendの完了を無効化する。

pauseは専用contextをsuspendし、時計・予約済みsource・音符途中の位相／envelope／noise位置を保持する。schedulerは止め、利用者の再開操作だけでresumeする。完全停止・別曲切替・失敗では予定済みsourceをstopし、source／gain／filter／出力を明示disconnect、timer・曲参照を解放してcontextをcloseする。同じcontextを再開するのは一時停止だけで、完全停止後は新しいcontextを利用者操作で作る。

実イベントIDが共有状態のキー。同じ座標の新版とは別セッションで、表示更新によって演奏を置き換えない。別曲の操作では旧曲を完全停止し先頭から開始する。カードのアンマウントやLRU退避はセッションに影響しない。発音終了時も明示切断し、失敗／停止後にonendedだけへ解放を依存しない。

## ライフサイクル

`src/song/lifecycle.ts`をAppから1回接続する。アカウント購読・ミュート購読・pagehide・visibilitychangeを使い、SPA移動・タブ切替・モーダル・設定・フォームには独立した停止処理を加えない。

モバイル判定はAndroid／iPhone／iPad／iPodのUAと、iPad desktop UA向けMacIntel＋複数touch点。画面幅やtouch対応だけでは判定しない。UA偽装・将来の端末変化には限界がある。モバイル非表示時（開始処理の完了時も含む）はpause、再表示だけでは再開しない。PCではvisibilitychangeだけで積極停止しない。

AudioContextが外部中断されたら一時停止として扱い、OSがrunningへ戻しても再度suspendして利用者操作を待つ。実機の中断・復帰に伴う極短時間の挙動は未確認。アカウント変更／ログアウト・新たな演奏作者ミュート・pagehide・App破棄・HMRで完全停止する。bfcacheから自動再開しない。

## カード共通操作と通知

`SongPlayback.tsx`を通常／簡易で共有。左44px円形ボタン、右に曲名・作者・BPM・トラック数・loop、下に細い表示専用progressbar。数値の経過／総時間、シーク、音量UI、別の停止ボタンは表示しない。playable以外に操作可能な再生UIはない。

短押しは再生／pause／resume。既存ReactionPressの500ms・8pxを再利用し、マウス／touch長押しで完全停止する。長押し後のclick、移動・scroll・pointercancel・複数pointerを抑止し、埋め込みのクリックへ伝播させない。Enter／Spaceは標準button操作、Shift+Enterは完全停止。開始中は短押しを無視し、長押し停止は安全に許可する。停止済みの長押しは再生・通知しない。

停止成立時だけSongNoticeContext経由でAppの既存swipeNoticeへ「停止しました」を送る。既存3秒timer・下部中央CSS・詳細モーダル内の通知をそのまま利用する。自然終了・曲切替・内部停止・pause／resumeでは通知しない。失敗は該当カードのalertとして表示し、再試行できる。

progressはAudioContext時計から求め、公開状態の更新は約100msごと。App/TL自体は購読しない。カード内だけが可視時に購読し、別IDの停止カードは安定したsnapshotを使って進捗再描画を避ける。

## UI不具合の修正

sfx-songのkindバッジはCSSで隠さず生成条件から除外し、EventKindBadge自身も表示対応済みイベントを返さない。withdrawn／invalid／unsupported-versionも同じ扱い。他の30078・sfx-packは未対応kindバッジを維持し、スワイプのコピー・移動規則は変更しない。

曲情報消失の原因はSongCardBodyが`visible ? cache.get(note) : undefined`で表示データを作り、ユーザー情報モーダルでquoteEnabledがfalseになると解析済み情報までundefinedにしていたこと。可視性は新規解析・取得の条件に限定し、検証済み実ID別にカード内で解析済みデータを保持する。作者情報も既存解決結果があれば再要求しない。実Appのモーダル表示中の曲情報維持、再解析／プロフィール再取得なしを回帰試験に追加した。

CW／MuteGateでの非マウント、初回画面外の非解析・作者非取得は維持。保護前の再生状態購読も開始しない。既に開始した演奏は画面外になっても継続するが、新たに演奏作者がミュートされればアプリ側で停止する。

## 検証と残る制約

- 模擬AudioContext：5波形、予約時計・音量・線形／指数減衰・noise共有、休符・小数拍・loop、pause／resume、自然終了、曲切替・非同期競合、拒否・中断、過密／source上限、2時間相当の無音演奏と解放、モバイル／PC・アカウント・ミュート・pagehide。
- 実ブラウザーOfflineAudioContext：全5波形の無音・減衰・終了、sine周波数、ピーク抑制。
- 実AudioContext：通常／簡易の状態と進捗共有、pause／resume、マウス／touch相当PointerEvent長押し、移動・scroll・cancel抑止、停止通知と44px円形。320／375／1280px×通常／こたつで成功。元カードの非表示とキャッシュ破棄後も再生を維持。
- 実App表示回帰：上記6組でReference・Quote・一覧・詳細・CW・ミュート・画面外・プロフィール・スワイプJSONコピーを確認。認証復元を含むnaddr起動回帰もpreview1回・旧世代破棄0回で成功。

元のJSONは`Desktop/sfx関係/演奏データ.json`に移動されていた。新実装でtitle、155 BPM、4トラック、379step、loop=false、最大40.00200000000001拍、15.484645161290327秒を確認し、期待値と浮動小数誤差内で一致した。発音319件の事前密度検査も通過。データ本体は収録しない。

iPhone Safari／PWA実機の音・実指長押し・ロック／電話／バックグラウンド／復帰は未確認。実NIP-07署名・実Zap・公開リレー投稿は実施しない。模擬試験やOfflineAudioContextの成功を実機での完全な演奏互換性と扱わない。

第3段階のフローティング操作は未実装。再生元カードから離れた際の常設停止UIはまだない。送受信対象・リレー通信・TL予算は変更していない。

最終検証：`npm test` 825件成功（既存816＋再生エンジン9）、失敗0。`npm run build`成功、`git diff --check`成功。既存の動的import／チャンクサイズ警告は残る。commit・push・デプロイは行っていない。


# 第3段階：フローティング操作・下部配置（2026-12-12）

## 構成・表示範囲

App内のSongNoticeContext配下に`SongFloating`を1個だけ常設し、既存SongPlayerを操作する。再生／一時停止／開始中だけボタンを生成し、停止・自然終了・失敗で消す。カードがない設定・下位画面・ユーザーページ・nevent／naddrページ・未ログイン閲覧でも同じセッションへ接続する。各画面のタブや投稿フォームの表示条件は拡張しない。AudioContext・合成・予約・正規化・リレー取得には変更がない。

`src/song/control.ts`のsnapshotはIDと操作状態だけのJSON文字列。約100msの進捗通知では同じ値を返すため、フローティング操作・App・TLの再描画を増やさない。新しい高頻度timerや永続保存はない。

## 下部の独立配置

左44pxの音楽、中央の既存64px×2＋gap12pxのタブ、右44pxの🖋️を独立したfixed領域とする。中央は常に50%を基準にする。左右の表示有無で移動しない。320px実測は音楽x=12〜56、タブx=90〜230、🖋️x=264〜308で非重複、900px高で全て下端y=888。通常／こたつ、375／1280pxも矩形で確認した。

底辺はmax(12px,safe-area-inset-bottom)＋既存visualViewport下端補正、左右はmax(12px,対応safe-area)。タブ自体の角丸・選択色・gapは維持する。音楽表示中はmain末尾へ72px＋safe-areaの余白を確保し、下部の投稿・操作へスクロールで到達できる。モバイル実機の非ゼロsafe-areaと回転は未確認。

音楽ボタンは既存floating-glassトークンの背景・blur・影、通常文字色を共用。先頭ではopacity1、8pxより下では0.35。reduced-motion時はopacity transitionを無効にする。🖋️は右へ移すだけで、フォームの隠れ率による表示・透明度・オーバーレイ・下書きは維持する。

## 操作の共通化と安全性

`SongControlButton`へ第2段階の操作を切り出し、カードと音楽フローティングで共用。ReactionPressの500ms／8px、短押し抑止、scroll／blur／cancel／leave／複数pointer中止、contextmenu抑止、Enter／Space、Shift+Enterを共有する。開始中は短押しを無視し、長押しで取消できる。曲ID変更で古いpressを破棄し、遅れて成立した旧操作が新曲を停止しない。

フローティングから新規曲を開始する機能はなく、既存曲のpause／resume／stopのみ。アクセシブルネームと記号はカードと同一。キーボード停止で消える場合は選択中タブ、利用可能な投稿／戻るボタン、またはmainへフォーカスを返し、pointer操作では不要に移動させない。

停止通知は既存SongNoticeContext→swipeNoticeを利用し、完全停止が成立した時だけ「停止しました」を3秒表示。自然終了・内部停止・曲切替では出さない。連続する同文の停止通知でも表示時間をリセットできるよう通知の更新回数をtimer依存へ追加した。通知CSS・位置・詳細モーダル内の表示は共通のまま。

## viewport・モーダル

既存`softwareKeyboardVisible`の判定を維持し、`observeBottomViewport`へ共有DOM監視を抽出した。AppとComposerから参照カウントで利用し、同じfocus／resize／visualViewport監視を重複登録しない。最後の利用者が外れたらlistenerとrAFを解放。Composer側にはフォーム形状を測定する既存ResizeObserverを残す。

編集フォーカス＋大きな未ズームviewport欠損の時だけ下部3領域をvisibility:hidden／pointer-events:noneにする。通常リサイズ・ブラウザーUI伸縮・ズームは既存判定で区別する。フォームがない画面でもAppの共有監視で有効。キーボードを閉じれば現在の再生状態に応じて戻るが、再生自体は表示と独立して維持する。

native dialogのtop layer・inert・body固定・フォーカス管理は変更しない。モーダル内へボタンを複製したり背景を操作可能にしたりしない。固定body中の透明度判定には保存されたbody.topのスクロール位置を使う。

## 変更ファイルと検証

追加：`SongFloating.tsx`、`SongControlButton.tsx`、`song/control.ts`、`styles/song-floating.css`、`tests/song-floating.test.ts`、`tests/song-floating.html`／`song-floating-ui.tsx`。
変更：App、SongPlayback、compose/floating、composer.css、feed-tabs.css、既存inbox-tabs-ui、READMEと本記録。音声エンジン・lifecycle・取得／署名／送信には変更なし。

- 安定snapshotと共有viewport監視の参照数・rAF集約・全listener解放を恒久テスト化。
- 実App＋模擬AudioContext＋署名済みfixtureで320／375／1280px×通常／こたつの6組成功。矩形・左右非表示時の中央保持、進捗だけでbutton DOM更新0、双方向操作、キーボード、スクロール透明度、投稿オーバーレイと下書き、TL／自分宛／ユーザー／nevent／naddr／設定／未ログイン、長押し中の曲変更、開始取消と遅いresume、フォーカス復元、3秒通知、自然終了・ログアウト非表示を確認。
- 既存inbox-tabs-uiで独立フィルター・新着件数／反映・各タブanchor・設定往復・キーボード判定が成功（1280px）。
- 第2段階の実AudioContext／OfflineAudioContext試験も共通ボタンへ変更後に成功。マウス／touch相当は合成PointerEventによる試験で、実指とは区別する。

iPhone Safari／PWA実機、画面回転・非ゼロsafe-area、OSキーボードとモーダルの実挙動は未確認。実公開リレー・実署名・実Zapは利用していない。音声エンジンの背景制限など第2段階の制約は引き続き残る。第4段階以降へは進まない。

最終検証：`npm test` 827件成功・失敗0、`npm run build`成功、`git diff --check`成功。既存100ms期限のBlossomローカルHTTP試験で一度タイムアウトしたが、単独実行と全体再実行で成功した。試験期限やアップロード処理は変更していない。同時ブラウザー試験による負荷の可能性はあるが原因の断定はしていない。ビルドの既存チャンクサイズ／動的import警告は残る。commit・push・デプロイは行っていない。


## 第3段階 UI追加調整（2026-12-12）

上の第3段階初期記録を保持したうえで、配置とスクロール減光を以下へ変更した。

### 中央基準の共有寸法

`styles/tokens.css`に44pxの左右ボタン、64pxの中央ボタン、中央gap12px、左右gap16pxと派生寸法を定義する。中央ペアの半幅70pxを基準に、音楽のleftを「50%−70px−左右gap−44px」、🖋️のleftを「50%＋70px＋左右gap」とする。全体260pxで、PCでも画面端へ離れない。左右やタブの有無によらず座標は同じ。新しい透明なラッパー・操作領域は追加していない。

左右gapはsafe-areaを引いた各側の空き幅を使い、0〜16pxへclampする。左右の厳しい方に合わせ、中央ペアは動かさない。safe-areaはenv値を使い、テストではCSS変数で同等の制約を与えた。固定幅の総和はgap0でも228px必要であり、それすら収まらない極端な条件では、サイズ・中央固定・同じ高さの全条件を同時に満たすことはできない。今回の実測範囲は通常320px以上と有効幅240pxの制約。

底辺のsafe-area／visualViewport補正、下部余白、44px高さ、ボタンの色・影・blur・選択状態は維持する。

### 減光専用処理の撤去

音楽の`data-bottom-scrolled`、タブの`data-scrolled`と`.35`ルールを削除した。AppのfeedTabs ref・データ更新も除去し、共有viewport監視からwindow.scroll購読と固定body.topによるスクロール位置補正を取り除いた。これはCSSの強制上書きではなく、減光専用経路の撤去。

Appのwindow.scrollは新着反映用`store.setAtTop`に必要なため維持。Composerのscroll／ResizeObserverは隠れ率に必要なため維持。SongControlButtonのscrollは長押し中止に必要なため維持。visualViewport.scrollはキーボードの表示領域補正に必要なため維持する。再生エンジン、操作、通知、通信処理は変更しない。

### 検証

既存`tests/song-floating-ui.tsx`、`song-floating.test.ts`、`inbox-tabs-ui.tsx`を新仕様に合わせた。

- 320／375／1280px×通常／こたつの6組で、260pxと左右16px、中央維持・非表示時の位置不変・タブなし画面の音楽位置をDOM矩形で確認。
- 320pxの標準配置は音楽x=30〜74、タブx=90〜230、🖋️x=246〜290。従来と同じ下端を維持する。
- safe-area相当で有効幅240pxへ狭めた場合、左右gapを6pxへ縮め、中央維持・非重複・領域内への収まりを確認。
- scrollY 0／350／700で音楽・タブのopacity1。フォームが半分隠れる位置では🖋️のopacityが約0.5、全体が隠れると約1になる既存動作を確認。
- モーダル・キーボード・下書き・長押し・曲切替・開始取消・画面遷移・停止通知・フォーカスの既存回帰が6組で成功。
- 既存inboxタブ試験（1280px・こたつ）で新着保留／反映・anchor復元・フィルター・設定往復が成功。
- ソース検索で減光データ属性・refの残存なしを確認。共有viewport試験はwindow listenerがresize1個だけとなり、全解放も成功。

iPhone Safari／PWAの実safe-area・回転・ソフトウェアキーボードは引き続き未確認。ブラウザーの合成viewport／PointerEvent試験と区別する。既存の第3段階未コミット変更は保持し、第4段階へは進んでいない。

追加調整後の最終結果：`npm test` 827件成功・失敗0、`npm run build`成功、`git diff --check`成功。既存のビルド警告のみ。commit・push・デプロイは行っていない。

## 第4段階：Generic Repost受信（2026-12-12）

### 調査と接続

既存kind:16は、タグ解析→有限resolver→署名済み原本の検証→WeakMap証拠→Store／PostCardという構造。表示対応と送信対応の判定が共用され、30078が拒否されていた。受信側だけにsfx-song名前空間を追加した。kind全体を描画対応・購読対象へ追加していない。a参照は既存の汎用座標Repository、固定参照は検証済み埋め込みを利用する。

NIP-18の固定版規則に合わせ、aなしは完全な原本JSONを必須とする。空contentをID指定で取得して固定版を補う方式は採用しない。a付きは既存の有限取得で得た最新版を表示する。非空JSONの不正を取得で救済しない既存kind:16の仕様も維持した。k/e/p/a、署名・ID・著者・期限・サイズ・座標を検証し、eが旧版でもaが一致する場合だけ最新版を選択する。sfx-pack・その他の30078は除外する。演奏JSONの正常性は受信イベントの有効性と別に判定する。

### 描画・再生・保護

既存QuotePreview内のSongCardBodyをそのまま使用する。Repostバッジからの詳細に残っていたkind制限を、sfx-songだけに限定して接続した。外側のID・投稿日時・投稿者情報・コピー／移動／低評価の対象はwrapperのまま。曲の作者・解析・再生セッションは元イベントの実IDを使う。フッターは🎭のみで、通常のQuote側の操作判定は広げない。

外側CWは内側をマウントせず、元イベントのCWは既存ContentWarningで独立保護する。外側／内側の著者ミュートも既存MuteGateで独立処理する。画面外の解析・作者取得、解除前の演奏データ露出を抑止する既存機構を維持した。音声エンジン・フローティング配置・AudioContext管理は変更していない。

共有Repository／座標キャッシュ／in-flightを使い、詳細は選択済み実IDの原本を再利用する。永続化は既存repostTargetsと全体容量制限を使い、復元時に署名等を再検証する。song座標の復元は保存済み証拠内で選び、通信しない。復元済み版は保存スナップショットであり、ネットワーク全体の最新版を意味しない。既存記事の座標復元挙動は今回変更していない。

### 変更箇所

`post/repost.ts`、`nostr/genericReposts.ts`、`post/comment.ts`、`nostr/validation.ts`、`nostr/repository.ts`、`detail/controller.ts`、`components/PostCard.tsx`、`persistence/data.ts`。送信対応が受信拡張に巻き込まれないよう、`nostr/publish.ts`でpublish用解析を明示した。新規再生処理・独立キャッシュ・常時購読・直接30078購読は追加していない。

### 検証結果

- `tests/song-repost.test.ts`：5件。4演奏状態、名前空間、k有無、固定版／座標最新版、選択原本と詳細共有、不整合・署名・期限・保護・中断、送信ガード、保存復元と破損証拠、CW非マウント。
- `tests/song-repost-network.test.ts`：1件。署名済みfixtureとローカルWebSocketでTL／ユーザーページ受信、座標REQ共有、90+10維持、不要な直接購読なし、公開拒否、REQ解放を確認。
- 既存`tests/song.html`／`song-ui.tsx`を拡張。実Appで固定／座標Repost、TL・ユーザーページ・単独ページ・詳細、内外ミュートを追加し、320／375／1280px×通常／こたつの6組で成功。既存CW・画面外・各演奏状態・原本コピー・Reference／Quoteも成功。
- 既存`tests/song-audio.html`／`song-audio-ui.tsx`を拡張。実AudioContextで通常・埋め込み・Repost・フローティングの再生／一時停止共有、長押し・移動・cancel・scroll・再開・通知・配置試験が成功。OfflineAudioContextの全波形とピーク制限も成功。再生・長押しはブラウザー操作と合成PointerEventによる検証。
- `npm test`：833件成功・失敗0（基準827件＋新規6件）。`npm run build`成功、既存のchunkサイズ警告のみ。`git diff --check`成功。

公開リレーの実投稿・実アカウント署名・実Zapは試験していない。iPhone Safari／PWAの実音・音量・中断・バックグラウンド・実指ジェスチャーは未確認。有限取得の最新版は取得範囲に限定され、予算不足・応答なし・証拠不足は採用しない。第5段階の送信対応・操作拡張は実装していない。

## 第5段階：投稿操作と関連イベント受信（2026-12-12）

### 現状調査と共通化

第4段階の受信・検証・表示は維持し、操作資格だけをsfx-song名前空間へ限定追加した。PostFooter、ComposerController、OwnReactionStore、ZapController／ZapReceiptStore、EventRepository、ReplyResolver、永続化Controller、DetailControllerを再利用する。再生可否は操作資格に使わず、取り下げ・不正な演奏JSON・未対応バージョンでも有効なNostr原本なら操作できる。sfx-pack／その他30078、署名・ID不正・期限切れは操作しない。表示用データを署名原本へ混ぜない。

通常カード・Reference一覧・詳細・単独ページ・Generic Repost外側で共通フッターを使用する。内側の簡易カードにはフッターを増設しない。RepostのReply／Repost／Quote／Reaction／Zapは検証済み元イベントの実ID・著者を対象とする。🎭は外側の投稿者、曲内の作者名は演奏作者、スワイプメニューは外側イベントのまま。未ログイン・署名中・失敗再試行・下書き等は既存制御を利用する。

### 送信形式と版指定

- Reply：常にkind:1111。直接返信はA=正規座標、K=30078、P=曲の作者、a=同座標、e=操作した実ID、k=30078、p=曲の作者。返信への返信はA/K/Pを保持し、e/k/pを直接親1111へ向ける。起点を共有Repositoryで最大1回の有限取得により検証し、子孫すべてを起点作者宛てにはしない。通常kind:1の返信設定に依存しない。
- Quote：kind:1で本文にnaddr、qに正規座標と安全なリレーヒント、通知pを追加する。固定版を明示したneventカード・固定版Repost・ID参照詳細ではnevent/q実IDを使用する。qの通知pをMentionにはしない。ComposeContextの任意の版指定を既存下書きへ渡し、元JSONではなく曲名を対象プレビューに表示する。CW理由を優先し、ミュート保護も維持する。
- Repost：kind:16。通常／naddr／最新版Repostはa座標＋e実ID＋p＋k、content空。固定IDカード／固定版Repostはaなし＋完全原本JSON。再リポストで版指定を変えない。NIP-70保護原本の固定版は拒否し、最新版でも埋め込み・ブロードキャストをしない。既存設定がONの場合だけ、Repostの肯定的OK後に検証済み原本をそのままブロードキャストする。保護された固定版を最新版へ勝手に変更しない。
- Reaction：kind:7。e=実ID、p=作者、k=30078、a=正規座標（安全なrelay／authorヒント付き）。既存Unicode／カスタム絵文字・長押し・変更・新Reaction肯定的OK後の旧Reaction削除を利用する。失敗時は旧状態を保持し、同じ署名済みイベントで再送する。
- Zap：既存kind:9734にe実ID、k=30078、a正規座標、p受取先を付与する。既存の単一zapタグの宛先上書きも維持する。原作者・受取先・実ID・座標・金額・署名・請求書description hash・provider署名等を照合し、別版／別著者／別座標を流用しない。請求書発行・wallet起動・コピーだけでは確認済みにしない。公開レシート復元とローカル履歴復元は既存の有限取得・容量・アカウント分離を使う。Primal等の検証例外は追加しない。

根拠：公式[NIP-18](https://github.com/nostr-protocol/nips/blob/master/18.md)、[NIP-19](https://github.com/nostr-protocol/nips/blob/master/19.md)、[NIP-22](https://github.com/nostr-protocol/nips/blob/master/22.md)、[NIP-25](https://github.com/nostr-protocol/nips/blob/master/25.md)、[NIP-57](https://github.com/nostr-protocol/nips/blob/master/57.md)、[NIP-70](https://github.com/nostr-protocol/nips/blob/master/70.md)、[NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)を確認した。起点の大文字タグと直接親の小文字タグを分離し、アドレス参照と固定ID参照を混同しない。

### 受信・自分宛て・保存

A/K/Pを持つsfx-song起点1111を既存の通常TL・ユーザーページの受信範囲に追加した。直接親a＋eと、aだけの直接親を扱う。後者は既存有限座標取得へ接続し、親証拠は既存の有界配列内で保持する。返信への返信は直接親のeを検証する。起点／直接親のkind・著者・座標の矛盾、重複、自己参照を拒否する。全投稿の起点を自動で一括取得せず、既存と同様、タグ上の対応資格と保持済み原本との整合性を判定する。送信時は起点原本も署名検証する。

自分宛て返信は検証済み直接親の著者から判定する。受信箱はReply／本文の明示Mentionだけであり、Quote／Repost／Reactionを一律追加しない。引用・リポストのヘッダー強調には解決済みの元sfx-songを使う。自分宛Reactionは既存の独立受信経路へ接続し、バッジから実IDと座標を照合して詳細を開く。30078のReaction通知はsfx-songのa宣言と、利用可能なら元イベントとの照合を要求し、単なるk=30078だけでは採用しない。

Reaction状態はkind＋実IDで共有し、別版を混同しない。PostCardの可視性による復元対象も共通reactionDisplayTargetに統一し、Repostでは実演奏IDで既存の有限復元を起動する。保持済み対象に矛盾するaの証拠は採用しない。own Reaction512件／512KiB、Zap履歴50件／256KiB・7日、共有Repository／親証拠・受信箱の既存容量とアカウント分離を維持する。IndexedDBスキーマや新しいキャッシュは追加していない。親証拠の座標索引は検証中の有界配列から導出し、保存データへ信頼フラグを設けない。

TL90+10件、自分宛100候補、Reaction独立100件、ユーザーページの予算を変更していない。30078の直接常時購読、独立通信プール、ポーリング、無制限な返信探索はない。aだけの親も既存ReplyResolverの同時実行・待機・120開始/分・8秒・有限再試行内で処理する。CW解除前の本文・参照マウント、ミュート・画面外解析抑止、音声エンジンとフローティング配置は従来どおり。

### 変更ファイルと検証

主な変更は`compose/{comment,target,repost,resolve,controller,context}.ts`、`post/{comment,reaction,reactionEvent,repost,reply,presentation}.ts`、`song/reference.ts`、`reaction/{events,store}.ts`、`zap/{data,payment,controller,receipt,publicReceipt}.ts`、`nostr/{repository,genericReposts,publish,client}.ts`、`replyFilter/resolver.ts`、`timeline/store.ts`、`persistence/{data,inbox}.ts`とApp／Composer／PostCard／PostFooter／ReactionAction／EventPage／PostDetailModal。CSS・音声処理・依存関係は変更していない。

恒久試験を`tests/song-actions.test.ts`、`song-actions-network.test.ts`、`song-zap.test.ts`に追加し、段階1／4の送信拒否・🎭専用という旧期待値を新仕様へ更新した。署名済みfixture、模擬Signer、ローカルWebSocket、既存の模擬請求書・LNURL／レシートfixtureを利用し、送信・受信・失敗再送・保護指定・別版拒否・親証拠復元を確認した。

`tests/song-actions.html`／`song-actions-ui.tsx`は既存のiframe方式と実Appを使う。320／375／1280px×通常／こたつの6組で、Reply／Quote／Repost／Reaction、固定／最新、外側作者／曲作者、詳細・一覧、下書き・CW、可視Reaction対象、フッターの実矩形と横はみ出しを確認した。既存song表示（320px・こたつ）のCW／内外ミュート／画面外・引用参照、実AudioContext／OfflineAudioContextの共有再生・長押し・キャンセル・停止・通知、フローティング（375px・こたつ）の配置／キーボード／フォーカス／遷移／ライフサイクル試験も成功した。

最終結果：`npm test` 843件成功・失敗0（第4段階833件＋追加10件）。`npm run build`成功（既存の動的import／chunkサイズ警告のみ）、`git diff --check`成功。mainの未コミット差分として保持し、commit・push・デプロイは行っていない。

### 制約と第6段階への引き継ぎ

公開リレーへの自動投稿・実アカウント署名・実Zap／送金は実施していない。模擬イベントと実公開イベントの互換性、iPhone Safari／PWAでの実音・長押し・キーボード・ウォレット復帰・バックグラウンド中断は第6段階で実機確認が必要。有限座標取得は取得できた候補の最新版であり、ネットワーク全体の最新版を保証しない。NIP-19の識別子に入らない長いd値など、安全にエンコードできない操作は失敗として停止する。NIP-22の非sfx-song座標スコープや他の30078へは拡張していない。作曲・編集・公開UI、第6段階の総合検証は実装していない。

## 第6段階：アイコン修正・総合検証（2026-12-12）

### アイコン表示差と変更

共通SongControlButtonは再生にU+25B6、一時停止にU+23F8を直接描画し、後者の見た目をOSの文字／絵文字フォント選択に委ねていた。iPhoneで背景付き絵文字になる経路がカード・フローティングで共通だった。

同じボタン内で再生／再開は塗りつぶし三角形、一時停止は二本線のインラインSVGへ変更した。viewBoxは16×16、寸法は従来のボタン文字サイズに追従する1em、fillはcurrentColor。SVGをaria-hidden／focusable=false／pointer-events:noneとし、ボタンの既存アクセシブルネームと操作対象を維持した。カード側は44px円形内でgrid中央配置とし、フローティングは既存のgrid配置を使用する。開始処理中の省略記号、短押し・長押し・Shift+Enter・フォーカス・停止通知は変更しない。

背景・枠・影・磨りガラス・テーマ色・下部配置・音声エンジン・依存パッケージ・音楽以外の絵文字ボタンは変更していない。

### 総合レビューで見つかった問題

1. 第5段階の固定ID参照に追加したexpectedCoordinateが、共有in-flightの原本検証にも渡されていた。同じIDについて、誤った座標ヒントを持つ要求が先行すると正常な別要求も失敗した。修正前の恒久試験で両方rejectedとなることを再現した。
2. EventRepositoryの固定ID共有取得ではkind／authorと同様に座標ヒントも共有処理から外し、検証済み原本を取得・共有した後、各consumerで照合するよう修正した。矛盾する要求はinvalidのまま、正しい要求だけ成功する。取得先・件数・タイムアウト・キャッシュ上限を変えず、実ローカルWebSocketでも同時2要求がREQ1件に共有されることを確認した。座標による最新版取得の条件は変更していない。
3. displayableRepostTarget末尾のsfx-song判定は、第5段階でrepostableTargetに同じ判定を追加した後は重複していたため削除した。受信候補関数と送信資格関数の責務分離は維持する。

そのほかのレビュー範囲では、仕様変更や大規模なリファクタリングが必要な確定不具合は見つからなかった。名前空間・演奏データの状態・イベント検証・操作資格を分離し、sfx-pack／他30078は除外したまま。固定版／最新版、wrapper／元演奏IDと作者、🎭・スワイプ操作対象を維持している。

### 音声・通信・保存の検証

既存のplayer／synth／lifecycle試験で、起動・停止中の競合、古いresume／suspend応答、自然終了・ループ、画面非表示の一時停止と手動復帰、アカウント切替・作者ミュート・pagehide、グラフ・タイマー・購読解除を確認した。追加の反復試験では60回の曲切替・pause／resume後、30分相当・72,000tickを進め、予約タイマー最大1、稼働ノード30未満、noiseバッファ1個、停止時の全context close／node disconnect／onstatechange解除を確認した。これは模擬AudioContextでの有界性確認であり、実端末の30分間ヒープ測定や聴感試験ではない。音声処理・安全上限は変更していない。

進捗は可視カードに限定した購読、フローティングは実ID／操作状態だけの安定snapshotを使用し、既存MutationObserver試験で進捗だけではフローティングDOMが更新されないことを確認した。App／TL全体をplayer進捗へ購読させていない。カードのアンマウント・モーダル・SPA／タブ／設定遷移は再生セッションを破棄しない。

署名済みfixtureとローカルWebSocketで、nevent固定版・naddr最新版、Quote／Reference、Generic Repostの送受信と再リポスト、NIP-22の直接／子孫返信、自分宛てフィルター・受信箱、Reaction変更・有限復元・削除、NIP-70、証拠保存・再検証を回帰確認した。既存の模擬LNURL／BOLT11／署名済みZap証拠で受取先・実ID・座標・金額・請求書hash・provider署名、別版の拒否、ローカル／公開証拠の復元を確認した。

TL90+10、自分宛て100候補、Reaction独立100、親取得・共有Repository／キュー／LRU／期限、保存容量・アカウント分離は変更していない。新しい直接30078購読、通信プール、ポーリング、診断・常時監視機能は追加していない。CW解除前・ミュート・画面外の解析／埋め込み抑止も既存試験で確認した。

### ブラウザー検証と結果

- tests/song-floating.html：320／375／1280px×通常／こたつの6組すべて成功。SVGの状態・currentColor・aria-hidden・focusable・pointer-events、カード／フローティングの同一path、1em寸法、ボタン中心からのずれ1px未満、44×44pxを実DOM矩形とcomputed styleで確認した。短押し・長押し・Shift+Enter・フォーカス・キーボード非表示・配置・遷移・停止通知の既存試験も成功。
- tests/song-actions.html：同じ6組で投稿フッター・Composer／オーバーレイ・固定／最新版・wrapperと曲作者・詳細／Reference一覧・下書き／CW・実矩形の回帰成功。
- tests/song.html：同じ6組で通常／簡易／Repost／詳細／単独ページ、取り下げ・不正データ・未対応形式、原本コピーを含むスワイプ操作、CW／内外ミュート／画面外の保護が成功。
- tests/song-audio.html：実AudioContextの共有再生・一時停止・再開・停止・mouse／touch相当PointerEvent・移動／scroll／cancel・停止通知・SVG状態が成功。OfflineAudioContextの5波形・減衰・周波数・ピーク制限も成功。実音の聴き比べやiPhoneの入力試験とは区別する。
- npm test：846件成功・失敗0（第5段階843＋SVG表示・長時間反復・座標ヒント競合の3件）。既存song-network試験にも実WebSocketの競合回帰を追加。npm run build成功（既存の動的import／chunk警告のみ）、git diff --check成功。

### 今回の変更ファイル

SongControlButton.tsx、styles/song-control.css・song.css・song-floating.css、nostr/repository.ts、post/repost.ts、tests/song-control.test.ts・song-player.test.ts・song-actions.test.ts・song-network.test.ts・song-floating-ui.tsx・song-audio-ui.tsx、READMEと本記録。第5段階の未コミット差分は保持している。commit・push・デプロイは行っていない。

### 互換性と残る制約

現行[NIP-25](https://github.com/nostr-protocol/nips/blob/master/25.md)ではアドレス指定可能イベントのaタグはSHOULD、kタグは任意。本実装はkなし＋有効なsfx-song座標aを受け入れるfixtureを確認した。一方、aを省略した30078 Reactionは、名前空間を確認できないまま採用しない保守的な範囲にある。現行[NIP-22](https://github.com/nostr-protocol/nips/blob/master/22.md)はID起点も扱うが、sfx-song返信の通常TL／受信箱対応はA座標起点を対象とする。Eのみで30078を起点とする形式は現行範囲外である。これらをNIP上不正とは扱わず、全投稿への追加取得を避ける現行の互換性制約として記録し、受信仕様を独断では拡張しない。

上記fixtureと模擬送受信は公開クライアントとの相互運用を保証しない。有限取得は世界全体の最新版を保証せず、取得予算・期限・証拠不足による未表示は残る。Primal等のZap検証条件は緩和していない。

### 開発者の実機・実環境チェックリスト（こちらでは未確認）

- [ ] iPhone Safari／PWAでカード／フローティングのSVG形状・色・中央位置・フォーカス。
- [ ] nokakoi等との同じ曲データの聴き比べ、音量・noise・音切れ、長時間の実メモリ。
- [ ] 画面ロック・背景移行・OS中断後の一時停止／手動再開。
- [ ] 実指の短押し・長押し・スクロール・cancel、ソフトウェアキーボード・回転。
- [ ] 実署名環境でReply／Quote／Repost／Reaction、拒否・再送、他クライアント相互送受信。
- [ ] 実ウォレット遷移・復帰とZapレシート確認。

## 第7段階 JP-04 フォーク曲

[曲仕様](https://nokakoi.com/docs/sfx/song/)と[カード実装ガイド](https://nokakoi.com/docs/sfx/cards/)、[JP-03](https://github.com/kojira/jp-nips/blob/main/JP-03.md)、[JP-04](https://github.com/kojira/jp-nips/blob/main/JP-04.md)を照合した。カードガイドにある欠損時の部分合成は採用せず、JP-04本文に従って全体の検証を要求する。作成・検索・公開、sfx-pack、JP-05、歌詞表示・編集は対象外。

### 判定と取得

- 従来のkind:30078と最初のdタグによる判定を維持する。新形式では4要素のeタグのrootとparentが各1件必要。直接フォークの両IDは同じでよい。片方のみ、重複、不正なID、rootの不一致、循環は検証失敗。aタグ・naddrで親の版を置き換えない。
- 通常・簡易カード共通で「フォーク曲」と表示し、取得前に合計本数や曲長を表示しない。再生操作でAudioContextのresumeを開始し、既存の開始中表示で検証を待つ。ReferenceContextからEventRepositoryの有限取得を使う。親は固定IDとkind:30078で、既存の安全なヒント、キュー、同一IDの進行中要求と原本キャッシュを共有する。表示だけの親取得、親カードの再帰展開、作者の一括取得、専用購読はない。
- 再生対象と原曲を含めて最大16イベント、親の固定ID要求は最大15回、全体の取得期限は8秒。検査イベントのJSONは各64KiB以下、合計1MiB以下。これは採用するイベントの予算で、各リレーからの重複応答や通信ヘッダーを合算した回線上のバイト数ではない。
- ID、ハッシュ、署名、日時、期限、名前空間、楽譜を確認し、BPMはcontent中の数値（40〜300）で照合する。原曲のみcollabの真値を要求し、中間曲のcollabは無視する。親のCW・ミュートは解析前に確認し、親が保護されていれば合成しない。再生対象そのものは従来のCW解除・ミュート判定を通す。

### 演奏と互換性

- 全体の検証後に原曲からトラックを連結する。合成対象は最大32本。上限超過時は親取得を打ち切る。再生は先頭8本、原曲の正規化済みBPM・loop、採用トラックの最長拍数で長さを決める。全トラックは同じ時刻が起点。カードは実際の演奏中・一時停止中の本数、長さ、BPM、ループ設定を示す。
- 失敗した新形式は自曲の有効な音だけを自曲のBPM・loopで鳴らし、カードに単独再生を表示する。旧形式のcontent.parentは署名済みイベントのJSON文字列として検証し、e参照もある場合は一致を求める。旧形式の楽譜は親を含むので、そこまでの合成分を置き換える。上に重ねた新形式の追加分は維持する。安全性を確認できない旧形式は保護対象トラックの再生を防ぐため再生不可。
- [JP-08](https://github.com/kojira/jp-nips/blob/main/JP-08.md)の空tracksの例外のみ扱う。正しい参照があり、使える歌詞行を含む場合だけ親の音を候補にする。同じ拍は最後の行を使い、拍順で先頭500行を対象にする。親の長さ内に有効な行がない場合やチェーン検証失敗時は音を出さない。他の空tracksは従来どおり取り下げ。
- 1イベント4本、各8192step・4800拍、音程20〜8000Hz（休符・noiseを除く）、音量0.01〜0.3の制約を維持する。25ms周期、150ms先読み、100msに64発音、保持source最大256、1回の処理最大512、ピーク±0.98も維持する。重なりが多いとピーク制限が働きやすく、過密な合成は既存の事前検査で停止する。noiseは1セッション1バッファ。
- 原本は既存の50件／2MiB、正規化楽譜は32件／推定2MiBの有界キャッシュを利用する。合成は元のトラックを参照する再生用配列で、保持するのは再生中の1曲だけ。再生のたびに保護状態を再確認する。停止、曲変更、アカウント変更、ログアウト、判明済みの参加作者のミュート、pagehideで取得を中止し、遅い完了は世代番号で無効化する。

### 検証方法

署名済みfixtureとローカルWebSocketの試験は npm test に含む。開発サーバーで /tests/song-floating.html?fork&width=320 を開くと、実Appと模擬AudioContextで親の遅延取得、停止、8本の合成、進捗操作、単独再生を確認できる。widthは375・1280にも対応し、&kotatsuでテーマを切り替える。/tests/song-audio.html は OfflineAudioContext で8本の混合出力も検査する。
