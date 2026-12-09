<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.svg">
    <img src="docs/readme/logo-light.svg" alt="WorkRail" width="460">
  </picture>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README.ko.md">한국어</a> · <strong>简体中文</strong> · <a href="README.ja.md">日本語</a></p>

<h3 align="center">在同一个桌面工具箱中管理团队日程、开发环境和测试设备</h3>

<p align="center"><img src="docs/readme/workspace-overview.webp" width="1200" alt="同一工作区内的部分工作示例，包括日程、Node.js 版本、SSH 会话、API 请求和设备状态。"></p>

<p align="center">
  <a href="https://github.com/kdydesign/work-rail/stargazers"><img src="docs/readme/badge-star.svg" alt="GitHub stars"></a>
  <a href="https://github.com/kdydesign/work-rail/releases"><img src="docs/readme/badge-platform.svg" alt="Windows 11 x64 · macOS arm64"></a>
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 2.0.1"></a>
  <a href="LICENSE"><img src="docs/readme/badge-license.svg" alt="Apache-2.0"></a>
  <a href="https://github.com/kdydesign/work-rail/actions/workflows/app.yml"><img src="https://github.com/kdydesign/work-rail/actions/workflows/app.yml/badge.svg?branch=main" alt="Application CI"></a>
</p>

<p align="center"><a href="#install-windows"><strong>在 Windows 上安装</strong></a>　·　<a href="#install-mac"><strong>在 Mac 上安装</strong></a>　·　<a href="docs/release/user-guide.md"><strong>使用指南（韩文）</strong></a>　·　<a href="#archify"><strong>架构图</strong></a></p>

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
| **FileRail** | 在本机和 SFTP 服务器之间复制文件或文件夹，在独立标签页中管理各个服务器连接。 |

<a id="install-windows"></a>

## 在 Windows 上安装

1. 下载 [Windows 11 x64 版 WorkRail 1.9.0](https://github.com/kdydesign/work-rail/releases/download/v1.9.0/WorkRail-1.9.0-win-x64-240946fc3bcf5176b8b86f3b92e48b64137b85e5.exe)。
2. 运行安装程序（.exe）。WorkRail 会安装到当前 Windows 用户账户。由于安装程序未签名，Windows 可能会提示无法验证发布者。

<a id="install-mac"></a>

## 在 Mac 上安装

1. 在运行 macOS 13 Ventura 或更高版本的 Apple 芯片 Mac 上下载 [Mac 版 WorkRail 1.9.0 开发构建](https://github.com/kdydesign/work-rail/releases/download/v1.9.0/WorkRail-1.9.0-mac-arm64-240946fc3bcf5176b8b86f3b92e48b64137b85e5-development.dmg)。
2. 打开磁盘映像（.dmg），将 WorkRail 拖入“应用程序”文件夹，然后从该文件夹启动。此构建尚未通过 Apple 公证，Mac 的安全设置可能会阻止其运行。

## 设置工作区

在 **通用设置 → 语言 → 显示语言** 中，可以选择简体中文、英语、日语或韩语。

在**通用设置 → 菜单**中选择要显示的工具。拖动手柄或使用上下按钮调整顺序，然后应用到本机。Home 始终显示在最左侧。

在 **FileRail** 中添加服务器，输入主机地址、端口（通常为 22）、用户名和密码，然后保存并连接。从左侧复制文件并粘贴到右侧即可上传，反向操作即可下载。

先在 **PlanRail** 中创建项目并添加第一条日程，再打开 **Home** 查看今天的安排。

要加入团队日程，请在 **PlanRail** 底部打开 **共享设置 → 以成员身份连接**。输入主机地址，核对两台电脑上显示的指纹，然后请主机用户批准连接。要指定团队获取应用更新的来源，请打开 **通用设置 → 更新分发**。[加入团队（韩文）](docs/release/user-guide.md#사내-lan-공유-060) · [团队更新指南（韩文）](docs/release/user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

<a id="archify"></a>

## WorkRail 架构图

查看七个菜单的结构，以及 FileRail 从连接服务器到处理同名文件的流程。图中使用韩文。 [Electron 运行架构](docs/architecture/2.0.0/runtime.svg) · [菜单结构图](docs/architecture/2.0.0/workrail.svg) · [FileRail 传输流程](docs/architecture/2.0.0/filerail.svg) · [交互式结构图（ZIP）](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/2.0.0/WorkRail-architecture.zip)

## 许可证

WorkRail 采用 [Apache License 2.0](LICENSE)。随附的第三方组件遵循各自的[许可证和声明](resources/licenses/)。
