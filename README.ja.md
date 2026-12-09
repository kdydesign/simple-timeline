<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.svg">
    <img src="docs/readme/logo-light.svg" alt="WorkRail" width="460">
  </picture>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <strong>日本語</strong></p>

<h3 align="center">チームの予定、開発環境、テスト機器をひとつにまとめたデスクトップツールキット</h3>

<p align="center"><img src="docs/readme/workspace-overview.webp" width="1200" alt="1 つのワークスペースで扱うスケジュール、Node.js バージョン、SSH 接続、API リクエスト、機器状態の例。"></p>

<p align="center">
  <a href="https://github.com/kdydesign/work-rail/stargazers"><img src="docs/readme/badge-star.svg" alt="GitHub stars"></a>
  <a href="https://github.com/kdydesign/work-rail/releases"><img src="docs/readme/badge-platform.svg" alt="Windows 11 x64 · macOS arm64"></a>
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 2.0.1"></a>
  <a href="LICENSE"><img src="docs/readme/badge-license.svg" alt="Apache-2.0"></a>
  <a href="https://github.com/kdydesign/work-rail/actions/workflows/app.yml"><img src="https://github.com/kdydesign/work-rail/actions/workflows/app.yml/badge.svg?branch=main" alt="Application CI"></a>
</p>

<p align="center"><a href="#install-windows"><strong>Windows にインストールする</strong></a>　·　<a href="#install-mac"><strong>Mac にインストールする</strong></a>　·　<a href="docs/release/user-guide.md"><strong>利用ガイド（韓国語）</strong></a>　·　<a href="#archify"><strong>構成図</strong></a></p>

リリース前に日程を確認し、プロジェクトに合わせて Node.js を切り替え、保存済みの API リクエストでテスト機器の応答を確かめる。WorkRail では、今日の予定やよく使うリクエスト、機器を Home から開いて作業を進められます。まずは自分の PC で使い、日程を共有するときにチームの LAN に接続してください。

## 用途から選ぶ

| メニュー | できること |
| --- | --- |
| **Home** | 今日の予定を締め切り順に確認し、Node.js の切り替え、お気に入りのリクエストの実行、機器への SSH 接続を行えます。 |
| **PlanRail** | 設計・開発・QA の日程をガントチャートやカレンダーで管理し、選んだプロジェクトを承認済みのメンバーと共有できます。 |
| **NodeRail** | Windows の nvm-windows、WSL2 の nodenv、Apple Silicon の nvm・nodenv で Node.js を管理できます。 |
| **TermRail** | SSH セッションを並べて表示できます。レイアウトを保存すれば、同じサーバーの組み合わせをまとめて開けます。 |
| **PostRail** | REST リクエストを保存し、環境を選んで応答を確認できます。POST を繰り返すときは送信ごとに値を変えられます。 |
| **DeviceRail** | SSH と個々の HTTP(S)・TCP サービスを別々に確認し、ターミナルを開いたり、保存した機器用マクロを実行したりできます。 |
| **FileRail** | パソコンと SFTP サーバーの間でファイルやフォルダーをコピーし、サーバーごとの接続をタブで管理します。 |

<a id="install-windows"></a>

## Windows にインストールする

1. [Windows 11 x64 用 WorkRail 1.9.0](https://github.com/kdydesign/work-rail/releases/download/v1.9.0/WorkRail-1.9.0-win-x64-240946fc3bcf5176b8b86f3b92e48b64137b85e5.exe) をダウンロードします。
2. インストーラー（.exe）を実行します。現在の Windows ユーザーのみにインストールされます。署名されていないため、発行元を確認できないという警告が表示される場合があります。

<a id="install-mac"></a>

## Mac にインストールする

1. macOS 13 Ventura 以降を搭載した Apple Silicon Mac で [Mac 用 WorkRail 1.9.0 開発ビルド](https://github.com/kdydesign/work-rail/releases/download/v1.9.0/WorkRail-1.9.0-mac-arm64-240946fc3bcf5176b8b86f3b92e48b64137b85e5-development.dmg)をダウンロードします。
2. ディスクイメージ（.dmg）を開き、WorkRail を「アプリケーション」フォルダにドラッグして、そこから起動します。このビルドは Apple の公証を受けていないため、Mac のセキュリティ設定によっては起動できない場合があります。

## ワークスペースを設定する

**共通設定 → 言語 → 表示言語** で、日本語、英語、韓国語、中国語（簡体字）から選べます。

**共通設定 → メニュー** で使うツールを選び、ドラッグまたは上下のボタンで並べ替えて適用します。設定はこの端末に保存され、Home は常に左端に表示されます。

**FileRail** でサーバーを追加し、ホスト、ポート（通常は 22）、ユーザー名、パスワードを入力して保存・接続します。左側でファイルをコピーして右側に貼り付けるとアップロード、逆方向ならダウンロードできます。

まず **PlanRail** でプロジェクトを作成し、最初の予定を追加しましょう。**Home** で今日の予定を確認できます。

チームの予定に参加するには、**PlanRail** の下部にある **共有設定 → メンバーとして接続** を開きます。ホストのアドレスを入力し、両方の PC に表示されたフィンガープリントが一致することを確認して、ホストに接続の承認を依頼してください。アプリの更新を受け取る配布元は **共通設定 → 更新の配布** で指定します。[チームへの接続手順（韓国語）](docs/release/user-guide.md#사내-lan-공유-060) · [チームでの更新手順（韓国語）](docs/release/user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

<a id="archify"></a>

## WorkRail の構成図

7 つのメニューの構成と、FileRail で接続して同名ファイルを処理するまでの流れを確認できます。図は韓国語です。 [Electron の実行構成](docs/architecture/2.0.0/runtime.svg) · [メニュー構成図](docs/architecture/2.0.0/workrail.svg) · [FileRail の転送フロー](docs/architecture/2.0.0/filerail.svg) · [対話型の構成図（ZIP）](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/2.0.0/WorkRail-architecture.zip)

## ライセンス

WorkRail は [Apache License 2.0](LICENSE) で配布されています。同梱のサードパーティー製コンポーネントには、それぞれの[ライセンスと告知](resources/licenses/)が適用されます。
