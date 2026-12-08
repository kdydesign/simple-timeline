<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.svg">
    <img src="docs/readme/logo-light.svg" alt="WorkRail" width="460">
  </picture>
</p>

<p align="center"><a href="README.md">English</a> · <strong>한국어</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h3 align="center">팀 일정과 개발 환경, 테스트 장비를 한곳에서 관리하는 데스크톱 툴킷</h3>

<p align="center"><img src="docs/readme/workspace-overview.webp" width="1200" alt="One workspace. Dashboard, Schedule Manager, Node Version Manager, SSH Terminal, API Testing Tool, Device Status에서 나온 화살표가 중앙의 Work로 모이는 그림."></p>

<p align="center">
  <a href="https://github.com/kdydesign/work-rail/stargazers"><img src="docs/readme/badge-star.svg" alt="GitHub stars"></a>
  <a href="https://github.com/kdydesign/work-rail/releases/tag/v1.8.3"><img src="docs/readme/badge-platform.svg" alt="Windows 11 x64"></a>
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 1.9.0"></a>
  <a href="LICENSE"><img src="docs/readme/badge-license.svg" alt="Apache-2.0"></a>
  <a href="https://github.com/kdydesign/work-rail/actions/workflows/app.yml"><img src="https://github.com/kdydesign/work-rail/actions/workflows/app.yml/badge.svg?branch=main" alt="Application CI"></a>
</p>

<p align="center"><a href="https://github.com/kdydesign/work-rail/releases/tag/v1.8.3"><strong>Windows 설치본 받기</strong></a>　·　<a href="docs/release/user-guide.md"><strong>사용 안내</strong></a>　·　<a href="#archify"><strong>설계도 보기</strong></a></p>

릴리즈를 준비할 때는 남은 일정을 확인하고, 프로젝트에 맞는 Node.js 버전을 고르고, API를 호출해 테스트 장비의 응답을 살펴봅니다. WorkRail에서는 Home에서 오늘의 일정과 즐겨찾는 요청·장비를 열어 이 작업을 이어갈 수 있습니다. 개인 PC에서 먼저 사용하고, 일정을 팀과 나눌 때 사내 LAN 공유를 연결하세요.

## 어떤 일을 할 수 있나요?

| 메뉴 | 할 수 있는 일 |
| --- | --- |
| **Home** | 마감이 가까운 오늘의 일정 확인, Node.js 버전 전환, 즐겨찾는 요청 실행과 장비 SSH 접속 |
| **PlanRail** | 설계·개발·QA 일정을 간트와 달력으로 보고, 선택한 프로젝트를 승인된 팀원과 공유 |
| **NodeRail** | Windows의 nvm-windows, WSL2의 nodenv, Apple Silicon의 nvm·nodenv로 Node.js 버전을 관리 |
| **TermRail** | 여러 SSH 세션을 나란히 열고 자주 쓰는 서버 조합과 화면 배치를 저장 |
| **PostRail** | REST 요청을 저장하고 환경별로 응답을 확인하거나, 회차별로 값을 바꿔 POST 반복 전송 |
| **DeviceRail** | 장비의 SSH와 각 HTTP(S)·TCP 서비스를 따로 확인하고, 터미널을 열거나 저장한 매크로 실행 |

## 1.9.0 표시 언어와 Mac 지원

**공통 설정 → 언어 → 표시 언어**에서 한국어·영어·일본어·중국어 간체를 선택합니다. 신규 설치는 시스템 언어를 따르고, 1.8.3 프로필은 업데이트 후 한국어로 열립니다.

Apple Silicon Mac은 DMG로 처음 설치합니다. 팀 배포 PC는 Mac과 Windows 모두 사용할 수 있고, Mac 앱의 자동 업데이트에는 정식 서명된 빌드가 필요합니다. [패키지와 서명 안내](docs/release/policy.md)

## Windows에 설치하기

1. [WorkRail 1.8.3 릴리즈](https://github.com/kdydesign/work-rail/releases/tag/v1.8.3)에서 Windows x64 설치 파일(`.exe`)과 `SHA256SUMS.txt`를 받으세요.
2. EXE의 SHA-256을 `SHA256SUMS.txt`의 해당 값과 대조한 뒤 설치 파일을 실행하세요. 현재 사용자용 설치본이며, 서명이 없어 Windows가 게시자 경고를 표시할 수 있습니다. [설치 파일 확인 방법](docs/release/user-guide.md#내려받기와-확인)
3. **PlanRail**에서 프로젝트와 첫 일정을 등록하세요. 오늘 진행할 일정은 **Home**에서 확인할 수 있습니다.

팀 일정에 참여하려면 **PlanRail 하단 → 공유 설정 → 멤버로 연결**을 여세요. 주소 입력, 양쪽 PC의 지문 확인과 승인 순서는 사용 안내에서 확인할 수 있습니다. 팀의 업데이트 배포 PC는 **공통 설정 → 업데이트 배포**에서 별도로 지정합니다. [팀 연결 절차](docs/release/user-guide.md#사내-lan-공유-060) · [팀 업데이트 안내](docs/release/user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

<a id="archify"></a>

## WorkRail 설계도

[구조도](docs/architecture/1.8.3/runtime.png)에서 React 화면의 작업이 preload를 거쳐 Electron 메인 프로세스로 전달되는 경로를 볼 수 있습니다. [메뉴별 설계도 ZIP](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/1.8.3/WorkRail-menu-atlas.zip)을 풀고 브라우저에서 `WorkRail-menu-atlas.html`을 열면 여섯 메뉴의 구성도와 실행 흐름도 12개를 탐색할 수 있습니다. 설계도는 1.8.3 기준입니다. [아키텍처 설계 문서](docs/design/architecture.md)

<details>
<summary>소스에서 실행하기</summary>

<a href=".node-version">지정된 Node 버전</a>으로 <code>npm ci</code> 후 <code>npm run dev</code>를 실행합니다. 일반 개발 실행은 사용자 앱 데이터를 사용합니다. 같은 PC에서 멤버를 시험할 때는 <code>npm run dev:member</code>로 별도 프로필을 열고 위의 팀 연결 절차를 따르세요.

<a href="docs/harness/validation.md">프로필 격리와 검증</a> · <a href="AGENTS.md">기여 작업 지침</a>
</details>

## 라이선스

WorkRail은 [Apache License 2.0](LICENSE)으로 배포합니다. 함께 제공되는 타사 구성 요소에는 각각의 [라이선스와 고지](resources/licenses/)가 적용됩니다.
