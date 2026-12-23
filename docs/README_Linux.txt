COEIROINK ローカル Web（Linuxサーバー版 v1.0.1）

COEIROINK v2を家庭内ネットワークのスマートフォンやPCから操作するウェブアプリと常時稼働向け中継サーバーです。
Linux版は起動時にブラウザを開きません。

==================================================
使い方
==================================================

1. 配布ZIPを展開します。
2. ターミナルから実行します。初回起動時にconfig.jsonが自動生成されます。

   chmod +x coeiroink-controller
   ./coeiroink-controller

3. 必要に応じてconfig.jsonでポート番号やCOEIROINK本体のURLを設定します。
   COEIROINK本体を別PCで動かしている場合は、coeiroinkUrlにそのPCのアドレスを指定します（例 http://192.168.1.10:50032）。
4. 同じ家庭内ネットワーク上のPCやスマートフォンのブラウザから、起動時に表示されるURLへアクセスします。通常はhttp://coeiroink.local:8000のような固定URLで開けます。競合する場合や開けない場合は、IPアドレスのURLを使うか、設定でmDNSホスト名を変更してください。

操作している間は、サーバー側のPCをスリープにしないでください。PCがスリープすると他の端末から接続できなくなります。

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

【設定（config.json）の変更・キャラクター並び替え・COEIROINK同時起動】
PCやスマートフォンの画面右上にある「メニュー」の「設定」、または初回起動時に自動生成されるconfig.jsonからポート番号・mDNSホスト名・接続先・COEIROINKのフォルダ・キャラクターとスタイルの並び順・別端末からの終了許可を変更できます。設定はサーバー側のconfig.jsonへ保存され、接続している全端末で共有されます。

{
  "port": 8000,
  "mdnsHost": "coeiroink",
  "coeiroinkUrl": "http://127.0.0.1:50032",
  "coeiroinkPath": "",
  "autoLaunchCoeiroink": false,
  "allowRemoteShutdown": true
}

- port                 このアプリの操作画面を開くポート番号（変更は次回起動時に反映）
- mdnsHost             アクセスに使う.localのホスト名（半角英数字とハイフン、例 coeiroink）
- coeiroinkUrl         接続先のCOEIROINK本体のURL（例 http://192.168.1.10:50032）
- coeiroinkPath        COEIROINK本体のフォルダ（同時起動を使う場合に指定）
- autoLaunchCoeiroink  trueにすると、起動時にCOEIROINK本体も同時起動します
- allowRemoteShutdown  trueにすると別端末からも終了できます（falseでPC本体のみに制限）

環境変数PORT、MDNS_HOST、COEIROINK_URLが設定されている場合は、環境変数が優先されます。config.jsonがない場合は初回起動時に既定値で自動生成されます。

【アップデート方法】
実行中のサーバーを終了してから、配布ZIPの中身を同じフォルダへ上書きコピーしてください。

==================================================
動作環境
==================================================

Linux 64bit（x86_64 / arm64）およびCOEIROINK v2本体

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
- 公衆Wi-Fiなど不特定多数が利用する場所で起動すると、周囲の端末からアクセスできる可能性があるため注意してください。
- 生成した音声の利用やクレジット表記については、COEIROINK公式および各キャラクター配布元の利用規約に従ってください。

==================================================
更新履歴
==================================================

2026.12.23 1.0.1 起動手順にスリープに関する注意を追記（フォルダ参照ボタンはWindows/Mac版のみ対応）
2026.12.22 1.0 リリース

==================================================
連絡先
==================================================

https://x.com/404_YD
