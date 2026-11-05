# 認証ボタンの配置（2026-11-05）

NossKey対応前のUI整理。NIP-07認証、セッション復元、アカウント変更検出、ログアウト、設定／キャッシュ保存、購読終了処理に変更はない。新しい認証方式・認証抽象化は追加しない。

## 配置と動作

- ヘッダー：設定ボタンのみ。表示は指定の `⚙️`、`aria-label="設定"`、位置とopenPanel('home')は従来どおり。ログイン中・未ログインの両方で表示する。
- 未ログインのホーム：既存のタイムライン案内の下へAccountHomeLoginを配置。ラベルは常に「NIP-07でログイン」。同じcontroller.loginを直接使い、busy中はdisabled・aria-busy・「確認中…」と、既存controller.logoutによる「中止」を表示する。pubkey確定後は消える。エラーは既存AccountAreaのalertを維持する。ユーザーページ・設定・投稿カードには配置しない。
- 設定トップ：ログイン中だけ、メニュー・設定項目・メディア設定より後の最下段に「ログアウト」。同じcontroller.logoutを使う。未ログインおよびリレー設定／フォロー一覧の子画面には配置しない。

AccountControllerのbusyガード・epoch/AbortSignalによる中止、NIP-07のgetPublicKey、セッションマーカー保存/復元/削除は変更しない。Appの既存アカウント変更通知が設定・モーダル・古い画面状態を整理する。ホームから開いた設定でログアウトすると未ログインホームに戻る。ユーザーページから設定を開いた場合の公開ユーザーページへの復帰も既存のルーティングを維持し、強制的なホーム遷移は追加しない。

## 共通スタイル

ホームのボタンはheader-controls/account-panel/page-navigationと同じボタンルールへhome-authを追加して使用する。色・枠・角丸・padding・font-size・disabledは共通。影は既存の低詳細度buttonルールとshadow-buttonを使用し、二重指定しない。通常／こたつのcolor-button等のトークン、2秒色遷移、reduced-motion、iOS文字色指定と入力方法によるfocus-visibleの制御を維持。設定末尾のログアウトは既存account-panelボタンそのものを使う。

## 変更ファイル

- `src/components/AccountPanel.tsx`：AccountHeader整理、AccountHomeLogin追加、設定末尾のログアウト
- `src/App.tsx`：ホームに限ったログイン入口の描画
- `src/styles/account.css`、`base.css`、`kotatsu.css`：共通スタイルへホームボタンを追加
- `tests/settings-ui.test.ts`：配置・アクセシブルネーム・busy状態の回帰
- `tests/auth-layout-ui.html`、`auth-layout-ui-narrow.html`、`auth-layout-ui.tsx`：模擬NIP-07のUI検証
- 既存Blossom/NIP22/Reaction/Repost/返信フィルタ/three-changesのUI検証ページ：設定ボタンの取得を表示文字からaria-labelへ変更
- README、settings-navigation、phase3の関連記録

## 検証

`npm test` 378件成功、`npm run build`成功（既存の500kB超チャンク警告のみ）、`git diff --check`成功。既存の認証・復元・アカウント変更・ログアウト・リレー切替・返信フィルタ・送信テストも実行した。

SafariのPC幅1025pxと320px iframeで専用UIページを実行し、両方でPASSを確認した。未ログインホーム、ヘッダー⚙️のみ、拡張なしエラー、拒否、busy中の二重操作防止、中止後の遅い認証応答の破棄、成功後ログインボタン消失、設定末尾ログアウト・子画面非表示、終了後のセッション/保持投稿/購読対象の初期化と保存設定保持、ユーザーページにログイン入口を追加しないこと、通常/こたつテーマ、共通の影、キーボード/ポインターのフォーカス、横はみ出しなしを確認した。

専用ページは模擬providerとメモリ保存、ローカルのquery/publishポートだけを使い、外部リレーへの認証・投稿は行わない。iPhone Safari実機・実際のNIP-07拡張での新しい配置からの操作は未確認。

NossKey追加後はホームのログイン入口がNIP-07／NossKeyの2ボタン（同幅・縦・中央配置）となる。方式別セッションとSignerの現行仕様は [nosskey-login.md](nosskey-login.md) を参照。ヘッダー⚙️と設定末尾ログアウトの配置は維持する。
