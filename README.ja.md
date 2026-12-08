<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.svg">
    <img src="docs/readme/logo-light.svg" alt="WorkRail" width="460">
  </picture>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <strong>日本語</strong></p>

<h3 align="center">チームの予定、開発環境、テスト機器をひとつにまとめた デスクトップツールキット</h3>

<p align="center"><img src="docs/readme/workspace-overview.webp" width="1200" alt="One workspace. Dashboard、Schedule Manager、Node Version Manager、SSH Terminal、API Testing Tool、Device Status から中央の Work に矢印が集まる図。"></p>

<p align="center">
  <a href="https://github.com/kdydesign/work-rail/stargazers"><img src="docs/readme/badge-star.svg" alt="GitHub stars"></a>
  <a href="https://github.com/kdydesign/work-rail/releases/tag/v1.8.3"><img src="docs/readme/badge-platform.svg" alt="Windows 11 x64"></a>
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 1.9.0"></a>
  <a href="LICENSE"><img src="docs/readme/badge-license.svg" alt="Apache-2.0"></a>
  <a href="https://github.com/kdydesign/work-rail/actions/workflows/app.yml"><img src="https://github.com/kdydesign/work-rail/actions/workflows/app.yml/badge.svg?branch=main" alt="Application CI"></a>
</p>

<p align="center"><a href="https://github.com/kdydesign/work-rail/releases/tag/v1.8.3"><strong>Windows インストーラー</strong></a>　·　<a href="docs/release/user-guide.md"><strong>利用ガイド（韓国語）</strong></a>　·　<a href="#archify"><strong>設計図</strong></a></p>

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

## 1.9.0 の表示言語と Mac 対応

共通設定の言語タブで日本語、英語、韓国語、簡体字中国語を選べます。新規インストールはシステムの言語を使います。1.8.3 のプロファイルは更新後も韓国語で開きます。

Apple Silicon Mac の初回インストールには DMG を使用します。Mac と Windows のどちらもチームの配布 PC に指定できます。Mac アプリの自動更新には正式に署名されたビルドが必要です。[配布方針（韓国語）](docs/release/policy.md)

## Windows にインストールする

1. [WorkRail 1.8.3 のリリース](https://github.com/kdydesign/work-rail/releases/tag/v1.8.3)から Windows x64 用インストーラー（`.exe`）と `SHA256SUMS.txt` をダウンロードします。
2. EXE の SHA-256 を `SHA256SUMS.txt` の該当する値と照合してから、インストーラーを実行します。現在のユーザー用にインストールされます。EXE は未署名のため、Windows に発行元の警告が表示される場合があります。[ファイルの確認方法（韓国語）](docs/release/user-guide.md#내려받기와-확인)
3. **PlanRail** でプロジェクトと最初の予定を登録します。今日の予定は **Home** で確認できます。

共有日程に参加するには、**PlanRail 画面下部 → 공유 설정（共有設定）→ 멤버로 연결（メンバーとして接続）** を開きます。アドレスの入力、両方の PC でのフィンガープリントの照合、承認の順序は利用ガイドにまとめています。更新を配信する PC は **공통 설정 → 업데이트 배포** で個別に設定できます。[チームへの接続手順（韓国語）](docs/release/user-guide.md#사내-lan-공유-060) · [チームの更新手順（韓国語）](docs/release/user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

<a id="archify"></a>

## WorkRail の設計

[構成図](docs/architecture/1.8.3/runtime.png)では、画面上の操作が React から preload を経由して Electron のメインプロセスに届くまでをたどれます。[メニュー別の設計図集（ZIP）](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/1.8.3/WorkRail-menu-atlas.zip)を展開し、ブラウザーで `WorkRail-menu-atlas.html` を開いてください。6 つのメニューそれぞれに構成図と実行フロー図があります。図は 1.8.3 を対象とし、図中の表記は韓国語です。[アーキテクチャ設計文書（韓国語）](docs/design/architecture.md)

<details>
<summary>ソースから起動する</summary>

<a href=".node-version">指定の Node バージョン</a>で <code>npm ci</code>、続いて <code>npm run dev</code> を実行します。通常の開発起動ではユーザーのアプリデータを使います。同じ PC でメンバー接続を試すときは <code>npm run dev:member</code> で別プロファイルを開き、上記の接続手順に従ってください。

<a href="docs/harness/validation.md">プロファイルの分離と検証（韓国語）</a> · <a href="AGENTS.md">コントリビューター向けガイド（韓国語）</a>
</details>

## ライセンス

WorkRail は [Apache License 2.0](LICENSE) で配布されています。同梱のサードパーティー製コンポーネントには、それぞれの[ライセンスと告知](resources/licenses/)が適用されます。
