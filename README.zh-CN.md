<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.svg">
    <img src="docs/readme/logo-light.svg" alt="WorkRail" width="460">
  </picture>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README.ko.md">한국어</a> · <strong>简体中文</strong> · <a href="README.ja.md">日本語</a></p>

<h3 align="center">在同一个 桌面工具箱中管理团队日程、开发环境和测试设备</h3>

<p align="center"><img src="docs/readme/workspace-overview.webp" width="1200" alt="One workspace. Dashboard、Schedule Manager、Node Version Manager、SSH Terminal、API Testing Tool 和 Device Status 各自指向中央的 Work。"></p>

<p align="center">
  <a href="https://github.com/kdydesign/work-rail/stargazers"><img src="docs/readme/badge-star.svg" alt="GitHub stars"></a>
  <a href="https://github.com/kdydesign/work-rail/releases/tag/v1.8.3"><img src="docs/readme/badge-platform.svg" alt="Windows 11 x64"></a>
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 1.9.0"></a>
  <a href="LICENSE"><img src="docs/readme/badge-license.svg" alt="Apache-2.0"></a>
  <a href="https://github.com/kdydesign/work-rail/actions/workflows/app.yml"><img src="https://github.com/kdydesign/work-rail/actions/workflows/app.yml/badge.svg?branch=main" alt="Application CI"></a>
</p>

<p align="center"><a href="https://github.com/kdydesign/work-rail/releases/tag/v1.8.3"><strong>下载 Windows 安装包</strong></a>　·　<a href="docs/release/user-guide.md"><strong>使用指南（韩文）</strong></a>　·　<a href="#archify"><strong>架构图</strong></a></p>

准备发布版本时，你可以先查看临近截止的日程，切换项目所需的 Node.js 版本，再发送已保存的 API 请求并检查测试设备的响应。在 Home 中可以直接打开当天的日程、收藏的请求和设备。先在自己的电脑上使用，需要共享日程时再连接团队局域网。

## 选择工具

| 菜单 | 用途 |
| --- | --- |
| **Home** | 按截止时间查看当天的日程、切换 Node.js 版本、执行收藏的请求，或通过 SSH 连接收藏的设备。 |
| **PlanRail** | 在甘特图和日历中安排设计、开发及测试，把选定的项目共享给已获批准的成员。 |
| **NodeRail** | 通过 Windows 上的 nvm-windows、WSL2 中的 nodenv，或 Apple 芯片 Mac 上的 nvm 和 nodenv 管理 Node.js。 |
| **TermRail** | 并排打开多个 SSH 会话，保存布局，下次一次打开同一组服务器。 |
| **PostRail** | 保存 REST 请求，选择环境并检查响应。重复发送 POST 时可为每次请求使用不同的值。 |
| **DeviceRail** | 分别检查 SSH 及各项 HTTP(S) 或 TCP 服务，打开终端或运行已保存的设备宏。 |

## 1.9.0 的显示语言与 Mac 支持

在通用设置的语言标签页中可选择简体中文、英语、韩语或日语。新安装默认跟随系统语言，1.8.3 用户升级后会继续使用韩语。

Apple 芯片 Mac 首次安装使用 DMG。Mac 和 Windows 电脑均可作为团队分发电脑。Mac 应用自动更新需要正式签名的构建。[分发说明（韩文）](docs/release/policy.md)

## 在 Windows 上安装

1. 从 [WorkRail 1.8.3 发布页面](https://github.com/kdydesign/work-rail/releases/tag/v1.8.3)下载 Windows x64 安装程序（`.exe`）和 `SHA256SUMS.txt`。
2. 将 EXE 的 SHA-256 与 `SHA256SUMS.txt` 中的对应值核对，然后运行安装程序。程序安装到当前用户账户。由于 EXE 未签名，Windows 可能提示发布者未知。[文件校验方法（韩文）](docs/release/user-guide.md#내려받기와-확인)
3. 在 **PlanRail** 中新建项目并添加第一项日程，然后在 **Home** 查看当天的安排。

要加入团队日程，请打开 **PlanRail 页面底部 → 공유 설정（共享设置）→ 멤버로 연결（以成员身份连接）**，按指南输入地址、核对两台电脑上的指纹并批准连接。团队的更新分发电脑可在 **공통 설정 → 업데이트 배포** 中单独设置。[团队连接步骤（韩文）](docs/release/user-guide.md#사내-lan-공유-060) · [团队更新指南（韩文）](docs/release/user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

<a id="archify"></a>

## WorkRail 的架构

[架构图](docs/architecture/1.8.3/runtime.png)展示了界面操作如何从 React 经 preload 传递到 Electron 主进程。下载并解压[菜单架构图集（ZIP）](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/1.8.3/WorkRail-menu-atlas.zip)，用浏览器打开 `WorkRail-menu-atlas.html`。六个菜单各有一张组件图和一张执行流程图，均对应 1.8.3 版本，图中标注为韩文。[架构设计文档（韩文）](docs/design/architecture.md)

<details>
<summary>从源码运行</summary>

使用 <a href=".node-version">.node-version 指定的 Node 版本</a>，依次运行 <code>npm ci</code> 和 <code>npm run dev</code>。常规开发模式会使用当前用户的应用数据。在同一台电脑上测试成员连接时，使用 <code>npm run dev:member</code> 打开独立配置，再按照上方的团队连接步骤操作。

<a href="docs/harness/validation.md">配置隔离与验证（韩文）</a> · <a href="AGENTS.md">贡献指南（韩文）</a>
</details>

## 许可证

WorkRail 采用 [Apache License 2.0](LICENSE)。随附的第三方组件遵循各自的[许可证和声明](resources/licenses/)。
