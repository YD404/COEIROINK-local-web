# COEIROINK ローカル Web v1.0.0

COEIROINK v2をPCやスマートフォンなどから操作するウェブアプリとローカル中継サーバーです。

## 配布ZIPの中身

`config.json`は配布ZIPには含まれず、初回起動時に既定値で自動生成されます。アップデート時はアプリ終了後にZIPの中身をそのまま上書きコピーしても、既存の設定は維持されます。

- `build/release/COEIROINK-Controller-Mac-Universal.zip`
  - `COEIROINK Controller.app`
  - `coeiroink-mac`
  - `README_Mac.txt`
- `build/release/COEIROINK-Controller-Windows.zip`
  - `COEIROINK-Controller.exe`
  - `stop_server.bat`
  - `README_Windows.txt`
- `build/release/COEIROINK-Controller-Linux-amd64.zip` / `COEIROINK-Controller-Linux-arm64.zip`
  - `coeiroink-controller`（常時稼働前提・起動時にブラウザを開かない）
  - `coeiroink-controller.service.example`
  - `README_Linux.txt`

各OSの使い方、動作環境、注意事項、連絡先は同梱の`docs/README_Mac.txt`、`docs/README_Windows.txt`、`docs/README_Linux.txt`を参照してください。

## フォルダ構成

- `web/` フロントエンドのソース（Next.js・React・MUI）
- `server/` バックエンドのソース（Go）とパッケージ化ツール（`server/cmd/pack`）
- `scripts/` 自動ビルドおよびZIP化スクリプト
- `docs/` 設計資料と配布ZIP同梱用のREADME原本
- `build/` ビルド成果物専用フォルダ
  - `build/web/` フロントエンドの静的出力
  - `build/bin/` 単体実行バイナリ
  - `build/release/` README同梱の配布用ZIP

## ビルドとZIP化

Raspberry Pi・Linux・macOSでは次のコマンドでフロントエンドのビルド、Mac Universal版とWindows版のコンパイル、READMEを同梱したZIP生成まで一括で実行します。

```bash
bash scripts/build.sh
```

Windowsでは`scripts\build.bat`またはPowerShellから`.\scripts\build.ps1`を実行してください。

## 注意事項

- このアプリはCOEIROINKの非公式ツールです。COEIROINK公式へのお問い合わせはご遠慮ください。
- COEIROINK v2本体を起動しないと使えません。このアプリにはCOEIROINK本体や音声モデルは含まれていません。
- 同じWi-Fiネットワーク上の端末からアクセスできる仕組みです。公衆Wi-Fiなど不特定多数が利用する場所で起動すると、周囲の端末からアクセスできる可能性があるため注意してください。

## 連絡先

https://x.com/404_YD
