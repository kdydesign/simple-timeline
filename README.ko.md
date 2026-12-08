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
  <a href="package.json"><img src="docs/readme/badge-version.svg" alt="WorkRail 2.0.0"></a>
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

1. [Windows 11 x64용 WorkRail 1.9.0](https://github.com/kdydesign/work-rail/releases/download/v1.9.0/WorkRail-1.9.0-win-x64-240946fc3bcf5176b8b86f3b92e48b64137b85e5.exe)을 받으세요.
2. 설치 파일(.exe)을 실행하세요. 현재 Windows 계정에 설치됩니다. 서명되지 않은 설치 파일이라 Windows에 게시자를 확인할 수 없다는 안내가 표시될 수 있습니다.

<a id="install-mac"></a>

## Mac에 설치하기

1. macOS 13 Ventura 이상을 사용하는 Apple Silicon Mac에서 [Mac용 WorkRail 1.9.0 개발 빌드](https://github.com/kdydesign/work-rail/releases/download/v1.9.0/WorkRail-1.9.0-mac-arm64-240946fc3bcf5176b8b86f3b92e48b64137b85e5-development.dmg)를 받으세요.
2. 디스크 이미지(.dmg)를 여세요. WorkRail을 응용 프로그램 폴더로 옮긴 뒤 그곳에서 실행하세요. Apple 공증을 받지 않은 빌드이므로 Mac 보안 설정에 따라 실행이 제한될 수 있습니다.

## 내 작업 공간 설정하기

**공통 설정 → 언어 → 표시 언어**에서 한국어, 영어, 일본어, 중국어 간체 중 원하는 언어를 선택하세요.

**공통 설정 → 메뉴**에서 사용할 도구를 고르세요. 손잡이를 끌거나 위·아래 버튼으로 순서를 바꾸고 **적용**을 누르면 이 기기에 저장됩니다. Home은 맨 왼쪽에 표시됩니다.

**FileRail**에서 서버를 추가하고 호스트, 포트(보통 22), 사용자 이름과 비밀번호를 입력한 뒤 **저장 후 연결**을 누르세요. 왼쪽에서 파일을 복사해 오른쪽에 붙여넣으면 업로드되고, 반대로 하면 다운로드됩니다.

**PlanRail**에서 프로젝트를 만들고 첫 일정을 추가해 보세요. **Home**에서 오늘 진행할 일정을 확인할 수 있습니다.

팀 일정에 참여하려면 **PlanRail** 하단에서 **공유 설정 → 멤버로 연결**을 여세요. 호스트 주소를 입력하고 두 PC에 표시된 지문이 같은지 확인한 뒤 호스트에게 연결 승인을 요청하세요. 팀에서 앱 업데이트를 받을 배포 PC는 **공통 설정 → 업데이트 배포**에서 지정합니다. [팀 연결 절차](docs/release/user-guide.md#사내-lan-공유-060) · [팀 업데이트 안내](docs/release/user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

<a id="archify"></a>

## WorkRail 구조도

일곱 메뉴의 구성과 FileRail에서 서버에 연결해 이름 충돌을 처리하는 과정을 볼 수 있습니다. [Electron 실행 구조](docs/architecture/2.0.0/runtime.svg) · [메뉴 구조도](docs/architecture/2.0.0/workrail.svg) · [FileRail 전송 흐름](docs/architecture/2.0.0/filerail.svg) · [대화형 구조도 ZIP](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/2.0.0/WorkRail-architecture.zip)

## 라이선스

WorkRail은 [Apache License 2.0](LICENSE)으로 배포합니다. 함께 제공되는 타사 구성 요소에는 각각의 [라이선스와 고지](resources/licenses/)가 적용됩니다.
