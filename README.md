# COEIROINK ローカル Web

COEIROINK v2をPCやスマートフォンから操作するウェブアプリとローカル中継サーバーです。COEIROINKの非公式ツールであり、本体や音声モデルは含まれていません。

## 前提環境

- Node.js 18.17以降
- Go 1.23.2以降
- COEIROINK v2（利用時に別途起動が必要）

## セットアップ

リポジトリをクローンし、ビルドスクリプトを実行します。フロントエンドの依存関係インストール、ビルド、バイナリ生成まで一括で処理します。

```bash
git clone https://github.com/YD404/COEIROINK-local-web.git
cd COEIROINK-local-web
bash scripts/build.sh
```

Windowsでは`scripts\build.bat`またはPowerShellから`.\scripts\build.ps1`を実行してください。

## 使い方

`build/bin/`に生成された対象OSのバイナリを実行します。以下はLinux（amd64）の例です。

```bash
./build/bin/coeiroink-controller-linux-amd64
```

macOSでは`./build/bin/coeiroink-mac`、Windowsでは`build\bin\COEIROINK-Controller.exe`を実行してください。初回起動時に`config.json`が自動生成されます。表示されたURLへ同じネットワーク内のブラウザからアクセスして操作します。

## ライセンス

このリポジトリのソースコードのライセンスはMITライセンスです。詳細は[LICENSE](LICENSE)を参照してください。利用しているサードパーティ製ライブラリのライセンス表記は[THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt)に記載しています。

連絡先: https://x.com/404_YD
