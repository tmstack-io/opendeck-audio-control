# opendeck-audio-control

[OpenDeck](https://github.com/nekename/OpenDeck)用の音声操作プラグイン。Stream Deckのキーから、音声の出力先と音量を切り替える。Linux（PipeWire）専用で、音声の操作には`pactl`を使う。

## アクション

| アクション | 設定 | キーを押したときの動作 |
|---|---|---|
| 出力先の切り替え | 出力デバイス、アプリケーション（任意） | アプリ未指定: 既定の出力をそのデバイスにする。アプリ指定: そのアプリの音だけをそのデバイスに出す |
| 音量 | 音量（0〜100）、アプリケーション（任意） | アプリ未指定: マスタ音量を設定値にする。アプリ指定: そのアプリの音量を設定値にする |

出力先の切り替えは、現在その状態になっているキーが点灯する。

アプリ指定の出力先は、解除するまで有効で、そのアプリが後から鳴らし始めた音にも適用される。点灯中のキーをもう一度押すと解除され、そのアプリは既定の出力に戻る。既定の出力を切り替えても、アプリ指定中のアプリは動かない。

アプリケーションの選択肢に出るのは、設定画面を開いた時点で音声に接続しているアプリ。アプリは実行ファイル名で識別するため、同じブラウザで開いている複数のWebアプリは区別できない。

## 必要なもの

- OpenDeck 2.14以降
- Node.js 22以降（追加パッケージは不要）
- `pactl`、`setpriv`

## インストール

```sh
./install.sh
```

`plugin/`を`~/.config/opendeck/plugins/local.audiocontrol.sdPlugin/`へコピーし、起動中のOpenDeckにプラグインを読み込み直させる。変更を反映するときも同じコマンドを使う。

初回のインストールと`manifest.json`の変更は、OpenDeckを再起動するまでアクション一覧に反映されない。再読み込みでは、開いているウィンドウの一覧が更新されないため。

プラグインのログは`~/.local/share/opendeck/logs/plugins/local.audiocontrol.sdPlugin.log`に出る。

## テスト

```sh
node --test test/
```

## 構成

| ファイル | 役割 |
|---|---|
| `plugin/plugin.mjs` | OpenDeckとのWebSocket通信 |
| `plugin/controller.mjs` | 切り替え・音量・キー表示のロジック |
| `plugin/audio.mjs` | `pactl`の呼び出し |
| `plugin/pi/` | キーごとの設定画面 |
