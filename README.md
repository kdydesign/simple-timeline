<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.svg">
    <img src="docs/readme/logo-light.svg" alt="WorkRail" width="460">
  </picture>
</p>

<p align="center"><strong>English</strong> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h3 align="center">One desktop toolkit for team schedules, development environments and test devices.</h3>

<p align="center"><img src="docs/readme/workspace-overview.webp" width="1200" alt="One workspace. Six tools point to Work: Dashboard, Schedule Manager, Node Version Manager, SSH Terminal, API Testing Tool, Device Status."></p>

<p align="center">
  <a href="https://github.com/kdydesign/work-rail/stargazers"><img src="docs/readme/badge-star.svg" alt="GitHub stars"></a>
  <a href="https://github.com/kdydesign/work-rail/releases/tag/v1.8.3"><img src="docs/readme/badge-platform.svg" alt="Windows 11 x64"></a>
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 1.9.0"></a>
  <a href="LICENSE"><img src="docs/readme/badge-license.svg" alt="Apache-2.0"></a>
  <a href="https://github.com/kdydesign/work-rail/actions/workflows/app.yml"><img src="https://github.com/kdydesign/work-rail/actions/workflows/app.yml/badge.svg?branch=main" alt="Application CI"></a>
</p>

<p align="center"><a href="https://github.com/kdydesign/work-rail/releases/tag/v1.8.3"><strong>Get the Windows installer</strong></a>　·　<a href="docs/release/user-guide.md"><strong>User guide (Korean)</strong></a>　·　<a href="#archify"><strong>Architecture</strong></a></p>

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

## Display language and Mac support in 1.9.0

Open **General settings → Language → Display language** to choose English, Korean, Japanese or Simplified Chinese. New installations follow your system language. Existing 1.8.3 profiles open in Korean after upgrading.

Apple Silicon builds use a DMG for first installation. Your team’s distribution PC can be a Mac or a Windows PC. Automatic updates on Mac require an officially signed Mac build. [Build and distribution policy (Korean)](docs/release/policy.md)

## Install on Windows

1. Download the Windows x64 installer (`.exe`) and `SHA256SUMS.txt` from the [WorkRail 1.8.3 release](https://github.com/kdydesign/work-rail/releases/tag/v1.8.3).
2. Compare the EXE's SHA-256 with its entry in `SHA256SUMS.txt`, then run the installer. It installs for the current user. Windows may show an unknown-publisher warning because the EXE is unsigned. [File verification (Korean)](docs/release/user-guide.md#내려받기와-확인)
3. Open **PlanRail** and add a project and its first schedule. Check **Home** to see what's due today.

To join a shared schedule, open **PlanRail → 공유 설정 → 멤버로 연결** at the bottom of the page. The guide walks both PCs through the address, fingerprint and approval steps. The team configures its update publisher separately under **공통 설정 → 업데이트 배포**. [Join a team (Korean)](docs/release/user-guide.md#사내-lan-공유-060) · [Team updates (Korean)](docs/release/user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

<a id="archify"></a>

## Inside WorkRail

The [architecture diagram](docs/architecture/1.8.3/runtime.png) follows a screen action from React through preload to the Electron main process. For a closer look, download the [menu atlas (ZIP)](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/1.8.3/WorkRail-menu-atlas.zip), extract it and open `WorkRail-menu-atlas.html` in a browser. Each of the six menus has a component diagram and an execution flow. The diagrams cover version 1.8.3 and are labeled in Korean. [Architecture design (Korean)](docs/design/architecture.md)

<details>
<summary>Run from source</summary>

Use the Node version in <a href=".node-version">.node-version</a>, run <code>npm ci</code>, then <code>npm run dev</code>. Normal development uses your app data. To test a member on the same PC, use <code>npm run dev:member</code> for a separate profile and follow the team connection guide above.

<a href="docs/harness/validation.md">Profile isolation and verification (Korean)</a> · <a href="AGENTS.md">Contributor instructions (Korean)</a>
</details>

## License

WorkRail is licensed under the [Apache License 2.0](LICENSE). Bundled third-party components retain their respective [licenses and notices](resources/licenses/).
