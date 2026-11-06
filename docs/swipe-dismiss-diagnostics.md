# iOS Safariの下スワイプ不動作：調査記録

## 経緯

初期実装はtouchstart内でdocumentへ非passive touchmove/endを追加していた。iPhone Safari PWAでは画像によって無反応、少し押さえてから動かすと成功する場合があり、投稿詳細とユーザー情報でも不動作が報告された。

0ba3931で一時的な明示opt-in診断を追加し、開始対象、イベント伝播、cancelable、preventDefault、方向判定、描画、終了、解除を画面内で記録した。外部送信・永続保存は行わず、本文や公開鍵・秘密鍵は記録しなかった。

利用者の実機ログでは3種類ともstartと下方向判定は成功し、方向確定moveのcancelable=falseからmove-not-cancelableで中断する経路が確認された。約1秒押さえると方向確定前にtrueへ変わる場合があった。

関連するWebKitの過去報告：[184251](https://bugs.webkit.org/show_bug.cgi?id=184251)、[185656](https://bugs.webkit.org/show_bug.cgi?id=185656)。現在のOS内部で同一バグが起きていることを証明するものではないが、動的登録方式と実機の失敗経路が整合した。

## 修正と実機結果

8b7d969で各dialogのHook初期化時にtouchmove/endを事前登録する方式へ変更した。タッチ開始後のdocumentへの追加は廃止。対象外の本文・動画コントロールでは何もせず、採用済みの指だけ追跡する。画像専用surface全体にtouch-actionを揃え、キャンセル不能なmoveの安全側中断は維持した。

利用者はiPhone実機で画像と投稿詳細が即座の下スワイプで正常終了し、cancelable=true、preventDefault成功、dismiss、Hookとリスナー解放まで到達したことを確認した。ユーザー情報・動画・投稿フォームの実機再確認は未完了。

## 診断機能の撤去（2026-11-07）

仕上げでswipeDiagnostics.ts、swipeDiagnosticData.ts、main.tsxの初期化、Hook内の観測、画面内パネル、診断専用documentリスナー、専用テストHTML／コードを削除した。旧queryによる起動機能は存在しない。通常の通信診断やエラー履歴には変更なし。

タッチ前の登録・非対象操作の非干渉・キャンセル不能時の中断・解除検証は、機能本体の単体テストと共通モーダルUIテストへ残す。最終仕様と検証範囲は[swipe-dismiss-modal.md](swipe-dismiss-modal.md)を参照。
