<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.svg">
    <img src="docs/readme/logo-light.svg" alt="WorkRail" width="460">
  </picture>
</p>

<p align="center"><a href="README.md">English</a> · <strong>한국어</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h3 align="center">팀 일정과 개발 환경, 테스트 장비를 한곳에서 관리하는 데스크톱 툴킷</h3>

<p align="center"><img src="docs/readme/workspace-overview.webp" width="1200" alt="한 작업 공간에서 다루는 일정, Node.js 버전, SSH 세션, API 요청과 장비 상태의 예시."></p>

<p align="center">
  <a href="https://github.com/kdydesign/work-rail/stargazers"><img src="docs/readme/badge-star.svg" alt="GitHub stars"></a>
  <a href="https://github.com/kdydesign/work-rail/releases"><img src="docs/readme/badge-platform.svg" alt="Windows 11 x64 · macOS arm64"></a>
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 2.0.1"></a>
  <a href="LICENSE"><img src="docs/readme/badge-license.svg" alt="Apache-2.0"></a>
  <a href="https://github.com/kdydesign/work-rail/actions/workflows/app.yml"><img src="https://github.com/kdydesign/work-rail/actions/workflows/app.yml/badge.svg?branch=main" alt="Application CI"></a>
</p>

<p align="center"><a href="#install-windows"><strong>Windows에 설치하기</strong></a>　·　<a href="#install-mac"><strong>Mac에 설치하기</strong></a>　·　<a href="docs/release/user-guide.md"><strong>사용 안내</strong></a>　·　<a href="#archify"><strong>구조도</strong></a></p>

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
| **FileRail** | 내 컴퓨터와 SFTP 서버 사이에서 파일·폴더를 복사하고 여러 서버 연결을 각각의 탭에서 관리 |

<a id="install-windows"></a>

## Windows에 설치하기

1. [Windows 11 x64용 WorkRail 2.0.1](https://github.com/kdydesign/work-rail/releases/download/v2.0.1/WorkRail-2.0.1-win-x64-a2a36678f8c480c9ce8a7463f842f10895453276.exe)을 받으세요.
2. 설치 파일(.exe)을 실행하세요. 현재 Windows 계정에 설치됩니다. 서명되지 않은 설치 파일이라 Windows에 게시자를 확인할 수 없다는 안내가 표시될 수 있습니다.

<a id="install-mac"></a>

## Mac에 설치하기

1. macOS 13 Ventura 이상을 사용하는 Apple Silicon Mac에서 [Mac용 WorkRail 2.0.1 개발 빌드](https://github.com/kdydesign/work-rail/releases/download/v2.0.1/WorkRail-2.0.1-mac-arm64-a2a36678f8c480c9ce8a7463f842f10895453276-development.dmg)를 받으세요.
2. 디스크 이미지(.dmg)를 열고 WorkRail을 **응용 프로그램** 폴더로 드래그한 뒤 실행하세요.

이 Mac 빌드는 Apple 공증을 받지 않아 처음 실행할 때 macOS가 악성 소프트웨어 유무를 확인할 수 없다는 메시지를 표시할 수 있습니다. 공식 WorkRail 릴리즈에서 받은 파일이고 신뢰한다면, 앱 실행을 한 번 시도한 뒤 **시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기**를 선택하세요. [Apple의 앱 실행 안내](https://support.apple.com/ko-kr/102445)

## 로컬 테스트 및 빌드 방법

WorkRail을 소스에서 직접 실행하려면 Git과 **Node.js 24.22.1**을 설치한 뒤 다음 명령을 실행하세요.

```sh
git clone https://github.com/kdydesign/work-rail.git
cd work-rail
npm ci
npm run dev
```

개발 모드에서는 이 PC의 WorkRail 데이터를 사용합니다. 자동 테스트는 임시 프로필에서 실행됩니다.

| 하고 싶은 일 | 명령 |
| --- | --- |
| 단위 테스트 실행 | `npm run test:unit` |
| 빌드와 Electron 실행 테스트를 포함한 앱 전체 검증 | `npm run verify:app` |
| 앱 빌드 | `npm run build` |
| Windows에서 x64 설치 파일 생성 | `npm run dist:win` |
| Apple Silicon Mac에서 개발용 DMG 생성 | `npm run dist:mac:dev` |

## 릴리즈 노트

[GitHub에서 WorkRail 릴리즈 노트 보기](https://github.com/kdydesign/work-rail/releases)

## 도움말 사용 방법

사용 중인 화면에서 **F1**을 누르거나 제목 표시줄의 **물음표(?)**를 클릭하면 현재 메뉴의 오프라인 도움말이 열립니다. 상단에서 메뉴를 고르고 왼쪽 목차에서 기능을 선택하세요. 앱 설정과 트레이 사용법은 **공통**에 있습니다.

어느 메뉴에 있는지 모를 때는 `시작 폴더`처럼 궁금한 내용을 검색하세요. 모든 메뉴의 도움말에서 찾을 수 있습니다. 본문 스크린샷을 클릭하면 확대되고 **Esc**를 누르면 글로 돌아옵니다.

<a id="archify"></a>

## WorkRail 구조도

일곱 메뉴의 구성과 FileRail에서 서버에 연결해 이름 충돌을 처리하는 과정을 볼 수 있습니다. [Electron 실행 구조](docs/architecture/2.0.0/runtime.svg) · [메뉴 구조도](docs/architecture/2.0.0/workrail.svg) · [FileRail 전송 흐름](docs/architecture/2.0.0/filerail.svg) · [대화형 구조도 ZIP](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/2.0.0/WorkRail-architecture.zip)

## 라이선스

WorkRail은 [Apache License 2.0](LICENSE)으로 배포합니다. 함께 제공되는 타사 구성 요소에는 각각의 [라이선스와 고지](resources/licenses/)가 적용됩니다.
