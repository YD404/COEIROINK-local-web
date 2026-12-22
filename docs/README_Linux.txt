COEIROINK ローカル Web（Linuxサーバー版 v1.0.0）

COEIROINK v2を家庭内ネットワークのスマートフォンやPCから操作するウェブアプリと常時稼働向け中継サーバーです。
Linux版はサーバーでの常時稼働を前提としており、起動時にブラウザを開きません。

==================================================
使い方
==================================================

1. 配布ZIPを展開します。
2. ターミナルから実行します。初回起動時にconfig.jsonが自動生成されます。

   chmod +x coeiroink-controller
   ./coeiroink-controller

3. 必要に応じてconfig.jsonでポート番号やCOEIROINK本体のURLを設定します。
   COEIROINK本体を別PCで動かしている場合は、coeiroinkUrlにそのPCのアドレスを指定します（例: http://192.168.1.10:50032）。
4. 同じ家庭内ネットワーク上のPCやスマートフォンのブラウザから、起動時に表示されるURLへアクセスします。

【主な起動オプション】
- --version          バージョンを表示して終了します
- --stop             起動中のサーバーを終了します
- --no-browser=false 起動時にブラウザを自動で開きます（Linux版の既定は開かない動作です）

【systemdで常時稼働させる例】
1. ファイルを /opt/coeiroink-controller などへ配置します。
2. 同梱の coeiroink-controller.service.example を /etc/systemd/system/coeiroink-controller.service へコピーし、パスを環境に合わせて書き換えます。
3. サービスを有効化して起動します。

   sudo systemctl daemon-reload
   sudo systemctl enable --now coeiroink-controller

【設定（config.json）の変更とキャラクター並び替え】
PCやスマートフォンの画面右上にある「設定」ボタン、または初回起動時に自動生成されるconfig.jsonからポート番号・接続先・COEIROINKのフォルダ・キャラクターとスタイルの並び順を変更できます。設定はサーバー側のconfig.jsonへ保存され、接続している全端末で共有されます。

{
  "port": 8000,
  "coeiroinkUrl": "http://127.0.0.1:50032",
  "coeiroinkPath": "",
  "autoLaunchCoeiroink": false
}

- port                 操作画面を開くポート番号（変更は次回起動時に反映）
- coeiroinkUrl         接続先のCOEIROINK本体のURL（例: http://192.168.1.10:50032）
- coeiroinkPath        COEIROINK本体のフォルダ（同時起動を使う場合に指定）
- autoLaunchCoeiroink  trueにすると、起動時にCOEIROINK本体も同時起動します

環境変数PORTまたはCOEIROINK_URLが設定されている場合は、環境変数が優先されます。config.jsonがない場合は初回起動時に既定値で自動生成されます。

==================================================
動作環境
==================================================

- Linux 64bit（x86_64 / arm64）
- 同一マシンまたは同一ネットワーク上で動作するCOEIROINK v2本体

==================================================
同梱ファイル
==================================================

- coeiroink-controller                 サーバー本体
- coeiroink-controller.service.example systemd常時稼働用の設定例
- README_Linux.txt                     この説明書
- LICENSE                              MITライセンス本文
- THIRD_PARTY_LICENSES.txt             利用しているサードパーティ製ライブラリのライセンス表記

※config.jsonは初回起動時に同じフォルダへ自動生成されます。

==================================================
注意事項
==================================================

- このアプリはCOEIROINKの非公式ツールです。COEIROINK公式へのお問い合わせはご遠慮ください。
- COEIROINK v2本体を起動しないと使えません。このアプリにはCOEIROINK本体や音声モデルは含まれていません。
- 同じネットワーク上の端末からアクセスできる仕組みです。外部に公開するネットワークや公衆Wi-Fiでの利用には注意してください。
- 生成した音声の利用やクレジット表記については、COEIROINK公式および各キャラクター配布元の利用規約に従ってください。

==================================================
連絡先
==================================================

https://x.com/404_YD
