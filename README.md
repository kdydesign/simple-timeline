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
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 2.2.1"></a>
  <a href="LICENSE"><img src="docs/readme/badge-license.svg" alt="Apache-2.0"></a>
  <a href="https://github.com/kdydesign/work-rail/actions/workflows/app.yml"><img src="https://github.com/kdydesign/work-rail/actions/workflows/app.yml/badge.svg?branch=main" alt="Application CI"></a>
</p>

<p align="center"><a href="#install-windows"><strong>Install on Windows</strong></a>　·　<a href="#install-mac"><strong>Install on Mac</strong></a>　·　<a href="docs/release/user-guide.md"><strong>User guide (Korean)</strong></a>　·　<a href="#archify"><strong>Architecture</strong></a></p>

Check today’s deadlines, open a terminal on a test server, send a saved API request and transfer a build over SFTP from one desktop app. Start on your own computer and connect to your team’s LAN when you want to share schedules.

## Choose a tool

| Menu | What you can do |
| --- | --- |
| **Home** | Use **Area capture** to record a demo or take a screenshot. Choose **Edit widgets** beside the date to keep your schedules, requests and servers in view. Drag a title to move a widget or its lower-right corner to resize it. |
| **PlanRail** | Plan design, development and QA on a Gantt chart or calendar. Share selected projects with approved teammates. |
| **NodeRail** | Manage Node.js with nvm-windows, nodenv in WSL2, or nvm and nodenv on Apple Silicon. |
| **TermRail** | Drag an open SSH tab to the edge of another terminal to view both sessions side by side. Save the layout to reopen that group of servers. |
| **PostRail** | Save REST requests, choose an environment and inspect responses. Repeat a POST with a different value on each run. |
| **DeviceRail** | Check SSH and each device's HTTP(S) or TCP services separately. Open an SSH terminal or run a saved device macro. |
| **FileRail** | Copy files and folders between your computer and an SFTP server. Keep each connection in its own tab. |

<a id="install-windows"></a>

## Install on Windows

1. Open the [latest WorkRail release](https://github.com/kdydesign/work-rail/releases/latest). Under **Assets**, download the Windows 11 x64 installer ending in `.exe`.
2. Run the installer (.exe). It installs WorkRail for your Windows account. Windows may show an unknown-publisher warning for this unsigned installer.

<a id="install-mac"></a>

## Install on Mac

1. On an Apple Silicon Mac running macOS 13 Ventura or later, open the [latest WorkRail release](https://github.com/kdydesign/work-rail/releases/latest). Under **Assets**, download the `mac-arm64` file ending in `-development.dmg`.
2. Open the disk image (.dmg), drag WorkRail into **Applications**, then launch it from there.

This Mac build has not been notarized by Apple. On first launch, macOS may say it cannot check WorkRail for malicious software. If you downloaded the DMG from the official WorkRail release and trust it, try opening the app once, then go to **System Settings → Privacy & Security → Open Anyway**. [Apple’s guide to opening trusted apps](https://support.apple.com/en-us/102445)

## Record a demo or capture a screenshot

In **Home → Area capture**, choose **Record area**, drag around the part of the screen you want to share, then select **Start recording**. Stop from the recording timer. Choose **Open save folder** in the widget to find the recording.

For a still image, choose **Screenshot** and drag over the area. The image is copied to the clipboard by default. **Capture settings** lets you choose MP4 or GIF for recordings and save screenshots as PNG, copy them to the clipboard, or do both. The default shortcuts are **Ctrl+Shift+G** to start or stop recording and **Ctrl+Shift+S** for a screenshot.

On Mac, if WorkRail asks for permission to record the screen, allow it under **System Settings → Privacy & Security** and reopen WorkRail.

## Local testing and builds

To run WorkRail from source, install Git and Node.js **24.22.1**, then run the following commands.

```sh
git clone https://github.com/kdydesign/work-rail.git
cd work-rail
npm ci
npm run dev
```

Development mode uses your local WorkRail data. The automated tests use temporary profiles.

| Task | Command |
| --- | --- |
| Run unit tests | `npm run test:unit` |
| Check the whole app, including the build and Electron tests | `npm run verify:app` |
| Build the app | `npm run build` |
| Create a Windows x64 installer on Windows | `npm run dist:win` |
| Create a development DMG on an Apple Silicon Mac | `npm run dist:mac:dev` |

## Release notes

[Read the WorkRail release notes on GitHub.](https://github.com/kdydesign/work-rail/releases)

## Using Help

Press **F1** or click the **?** in the title bar to open offline help for the current menu. Choose a menu at the top and a topic on the left. Use **General** for app settings and tray behavior.

Search for a term such as `SFTP` to find topics across all menus. Click a screenshot to enlarge it and press **Esc** to return to the article.

<a id="archify"></a>

## Inside WorkRail

Follow a screen capture from selection to saving, or a file transfer from connection to conflict resolution. The diagrams are in Korean. [Electron architecture](docs/architecture/2.2.1/runtime.svg) · [Menu overview](docs/architecture/2.2.1/workrail.svg) · [Area capture](docs/architecture/2.2.1/capture.svg) · [FileRail transfer](docs/architecture/2.2.1/filerail.svg) · [Interactive diagrams (ZIP)](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/2.2.1/WorkRail-architecture.zip)

## License

WorkRail is licensed under the [Apache License 2.0](LICENSE). Bundled third-party components retain their respective [licenses and notices](resources/licenses/).
