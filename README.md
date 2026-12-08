<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.svg">
    <img src="docs/readme/logo-light.svg" alt="WorkRail" width="460">
  </picture>
</p>

<p align="center"><strong>English</strong> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h3 align="center">One desktop toolkit for team schedules, development environments and test devices.</h3>

<p align="center"><img src="docs/readme/workspace-overview.webp" width="1200" alt="Examples of work in one workspace: schedules, Node.js versions, SSH sessions, API requests and device status."></p>

<p align="center">
  <a href="https://github.com/kdydesign/work-rail/stargazers"><img src="docs/readme/badge-star.svg" alt="GitHub stars"></a>
  <a href="https://github.com/kdydesign/work-rail/releases"><img src="docs/readme/badge-platform.svg" alt="Windows 11 x64 · macOS arm64"></a>
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 2.0.0"></a>
  <a href="LICENSE"><img src="docs/readme/badge-license.svg" alt="Apache-2.0"></a>
  <a href="https://github.com/kdydesign/work-rail/actions/workflows/app.yml"><img src="https://github.com/kdydesign/work-rail/actions/workflows/app.yml/badge.svg?branch=main" alt="Application CI"></a>
</p>

<p align="center"><a href="#install-windows"><strong>Install on Windows</strong></a>　·　<a href="#install-mac"><strong>Install on Mac</strong></a>　·　<a href="docs/release/user-guide.md"><strong>User guide (Korean)</strong></a>　·　<a href="#archify"><strong>Architecture</strong></a></p>

On release day, check what is due, switch to the project's Node.js version, send a saved API request and see whether the test device is reachable. Home puts today's schedule and your favorite requests and devices within reach. Start using WorkRail on your own PC, then connect over your team's LAN when you want to share schedules.

## Choose a tool

| Menu | What you can do |
| --- | --- |
| **Home** | See deadlines in order, switch Node.js versions, run a favorite request or open SSH for a favorite device. |
| **PlanRail** | Plan design, development and QA on a Gantt chart or calendar. Share selected projects with approved teammates. |
| **NodeRail** | Manage Node.js with nvm-windows, nodenv in WSL2, or nvm and nodenv on Apple Silicon. |
| **TermRail** | Open SSH sessions side by side. Save a layout to reopen a set of servers together. |
| **PostRail** | Save REST requests, choose an environment and inspect responses. Repeat a POST with a different value on each run. |
| **DeviceRail** | Check SSH and each device's HTTP(S) or TCP services separately. Open an SSH terminal or run a saved device macro. |
| **FileRail** | Copy files and folders between your computer and an SFTP server. Keep each connection in its own tab. |

<a id="install-windows"></a>

## Install on Windows

1. Download [WorkRail 1.9.0 for Windows 11 x64](https://github.com/kdydesign/work-rail/releases/download/v1.9.0/WorkRail-1.9.0-win-x64-240946fc3bcf5176b8b86f3b92e48b64137b85e5.exe).
2. Run the installer (.exe). It installs WorkRail for your Windows account. Windows may show an unknown-publisher warning for this unsigned installer.

<a id="install-mac"></a>

## Install on Mac

1. On an Apple Silicon Mac running macOS 13 Ventura or later, download the [WorkRail 1.9.0 Mac development build](https://github.com/kdydesign/work-rail/releases/download/v1.9.0/WorkRail-1.9.0-mac-arm64-240946fc3bcf5176b8b86f3b92e48b64137b85e5-development.dmg).
2. Open the disk image (.dmg) and drag WorkRail into Applications. Open it from there. This build has not been notarized by Apple, so your Mac’s security settings may prevent it from opening.

## Set up your workspace

Choose your display language under **General settings → Language → Display language**. WorkRail supports English, Korean, Japanese and Simplified Chinese.

Under **General settings → Menus**, choose which tools appear and arrange them with the arrow buttons or by dragging. Apply the changes to this device. Home stays first.

In **FileRail**, add a server with its host, port (usually 22) and username. Enter your password and choose **Save and connect**. Copy a file from the left pane and paste it on the right to upload. Copy in the other direction to download.

Start with one project in **PlanRail**. Add its first schedule, then open **Home** to see what’s due today.

To join your team’s schedule, open **Sharing settings → Connect as member** at the bottom of **PlanRail**. Enter the host address, compare the fingerprints on both PCs and ask the host to approve your connection. To choose where your team gets app updates, open **General settings → Update distribution**. [Join a team (Korean)](docs/release/user-guide.md#사내-lan-공유-060) · [Team updates (Korean)](docs/release/user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

<a id="archify"></a>

## Inside WorkRail

Explore the seven menus and follow a FileRail transfer from connection to conflict resolution. The diagrams are in Korean. [Electron architecture](docs/architecture/2.0.0/runtime.svg) · [Menu overview](docs/architecture/2.0.0/workrail.svg) · [FileRail transfer](docs/architecture/2.0.0/filerail.svg) · [Interactive diagrams (ZIP)](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/2.0.0/WorkRail-architecture.zip)

## License

WorkRail is licensed under the [Apache License 2.0](LICENSE). Bundled third-party components retain their respective [licenses and notices](resources/licenses/).
