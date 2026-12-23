# COEIROINK ローカル Web

COEIROINK v2をPCやスマートフォンなどから操作するウェブアプリとローカル中継サーバーです。

このアプリはCOEIROINKの非公式ツールです。本体や音声モデルは含まれていません。利用には別途COEIROINK v2本体の起動が必要です。

## 主な機能

- 同じWi-Fiネットワーク上のPCやスマートフォンなどのブラウザからCOEIROINK v2を操作できます
- QRコードや`http://coeiroink.local:8000`のような固定URLからスマートフォンなどで開けます
- ブラウザの「ホーム画面に追加」から専用アプリのように開けます
- ポート番号・mDNSホスト名・接続先URL・キャラクターとスタイルの並び順・別端末からの終了許可を設定できます
- COEIROINK本体のフォルダを指定すると、このアプリの起動時にCOEIROINK本体も同時起動できます
- ユーザー辞書機能を備えています

## ダウンロード

[Releases](https://github.com/YD404/COEIROINK-local-web/releases)から、お使いのOSに合った配布ZIPをダウンロードしてください。

## 使い方

1. ダウンロードしたZIPを展開します。
2. COEIROINK v2本体を起動します。
3. 展開したフォルダ内の実行ファイルを起動します。
4. ブラウザから表示されたURLへアクセスして操作します。

操作している間は、サーバー側のPCをスリープにしないでください。PCがスリープすると他の端末から接続できなくなります。

OSごとの起動方法・終了方法・設定（`config.json`）の変更・アップデート手順の詳細は、配布ZIPに同梱している各OS向けのREADMEを参照してください。

## 注意事項

- このアプリはCOEIROINKの非公式ツールです。COEIROINK公式へのお問い合わせはご遠慮ください。
- COEIROINK v2本体を起動しないと使えません。このアプリにはCOEIROINK本体や音声モデルは含まれていません。
- 公衆Wi-Fiなど不特定多数が利用する場所で起動すると、周囲の端末からアクセスできる可能性があるため注意してください。
- 生成した音声の利用やクレジット表記については、COEIROINK公式および各キャラクター配布元の利用規約に従ってください。

## ライセンス

このリポジトリのソースコードのライセンスはMITライセンスです。詳細は[LICENSE](LICENSE)を参照してください。利用しているサードパーティ製ライブラリのライセンス表記は[THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt)に記載しています。

連絡先: https://x.com/404_YD

## 開発者向け（ソースからのビルド）

### 前提環境

- Node.js 18.17以降
- Go 1.23.2以降

### ビルド手順

リポジトリをクローンし、ビルドスクリプトを実行します。フロントエンドの依存関係インストール、ビルド、バイナリ生成まで一括で処理します。

```bash
git clone https://github.com/YD404/COEIROINK-local-web.git
cd COEIROINK-local-web
bash scripts/build.sh
```

Windowsでは`scripts\build.bat`またはPowerShellから`.\scripts\build.ps1`を実行してください。生成されたバイナリと配布ZIPは`build/bin/`と`build/release/`に出力されます。
