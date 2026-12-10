# 데스크톱 배포 정책

## 제품 버전

제품 변경을 배포 단위로 묶어 기능 추가는 minor, 호환되는 오류 수정은 patch, 기존 사용 방식과 호환되지 않는 변경은 major를 올린다. 같은 변경 묶음에는 가장 큰 변경의 기준을 한 번 적용한다. package.json과 package-lock.json의 제품 버전, 앱 내 릴리즈노트를 함께 갱신한다. 문서·시안만 검토하거나 같은 커밋을 다시 빌드할 때는 현재 버전을 사용한다.

## 앱 내 릴리즈 노트 작성

버전별 요약을 쓰고 변경 사항과 사용 안내를 **공통 → Home → PlanRail → NodeRail → TermRail → PostRail → DeviceRail → FileRail** 순서로 묶는다. 변경된 메뉴만 표시하고, 각 항목에는 기존 변경 유형을 붙인다. 여러 메뉴를 연결하는 작업은 사용자가 시작하는 메뉴에 한 번 기록한다. 설치·트레이 등 앱 전체에 적용되는 변경은 공통에 둔다. 과거 기록을 정리할 때는 당시 제품명, 기본값, 제한과 사용 안내를 보존한다. [작성 예시와 분류 기준](../superpowers/specs/2026-12-01-help-release-1.6.1-design.md)

## Apple Silicon 패키지

대상은 Apple Silicon(arm64), macOS 13 Ventura 이상이다. 정식 빌드는 소스 SHA를 파일명과 앱 메타데이터에 넣으며 서명·공증된 결과를 확인한다. Mac 제품 빌드에는 해당 CPU에서 실행 중인 저장소 지정 Node, Xcode 명령줄 도구, 깨끗한 체크아웃과 비어 있는 출력 폴더가 필요하다.

| 목적 | 명령과 결과 |
| --- | --- |
| 내부 개발 확인 | `npm run dist:mac:dev`는 ad hoc 서명한 앱과 `*-development.dmg`를 `artifacts/macos-development`에 만든다. |
| 첫 설치용 DMG와 LAN 업데이트 | `npm run dist:mac`는 `release/`에 Developer ID 서명과 공증을 받은 DMG, 앱 ZIP, `latest-mac.yml`, 블록맵, `*-update.zip` 및 SHA-256을 만든다. 팀 배포 PC에는 `*-update.zip`을 가져온다. |

정식 빌드에서는 키체인에 Developer ID Application 인증서와 개인 키를 준비하고 `APPLE_TEAM_ID`를 지정한다. `xcrun notarytool store-credentials`로 등록한 프로필 이름을 `APPLE_KEYCHAIN_PROFILE`로 전달한다. 빌더는 앱을 먼저 서명·공증하고, DMG도 별도로 서명·공증하고 티켓을 붙인다. 마운트한 DMG 내부와 압축을 푼 ZIP 내부의 앱 ID·버전·SHA·arm64 실행 파일·SQLite 모듈·서명과 티켓을 확인한다.

Apple Silicon Actions 개발 작업은 DMG를 `/Applications`에 설치하고 일회성 사용자 프로필에 프로젝트를 저장한 뒤 Dock 재열기와 앱 재실행 후 조회를 검사한다. 정식 작업은 `main`에서 수동 실행의 `distribution`을 선택하면 시작한다. `macos-distribution` 환경에 `MAC_CERTIFICATE_P12`(base64 PKCS#12), `MAC_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`를 등록한다. 작업 결과는 Actions artifact로 전달한다. [Mac workflow](../../.github/workflows/macos.yml)

실기 인수에서는 Finder 설치와 Gatekeeper, 터미널·장비 연결, Keychain·알림·로컬 네트워크 권한, 로그인 항목, 잠자기 후 복귀를 확인한다. 실제 Developer ID로 서명한 연속 두 버전을 사용해 Windows·Mac 배포 PC별 LAN 업데이트, 재실행과 기존 데이터 보존을 확인하고 OS 버전·CPU·소스 SHA와 함께 기록한다.

## Windows 배포 범위

WorkRail 1.2.0의 신규 설치는 Windows 사용자별 프로그램 폴더 아래 `Workrail`을 기본으로 사용한다. 일반 경로는 `%LOCALAPPDATA%\Programs\Workrail`이다. 수동·LAN 업데이트는 등록된 기존 설치 경로를 이어 쓰며 앱 ID와 `Planrail.exe`를 보존한다. [확정한 설치·아이콘 기준](../superpowers/specs/2026-11-28-workrail-ui-install-design.md)

1.9.0 Windows 설치기는 운영체제의 언어에 따라 영어·한국어·일본어·중국어 간체 안내를 표시하고, 지원 언어가 없으면 영어로 표시한다. 무인 업데이트는 언어 선택 창을 열지 않는다.

현재 Windows 설치·배포 기준은 다음과 같다.

- 대상: Windows 11 x64. Windows Server CI는 자동 검증 환경이며 Windows 11 실기 확인을 대신하지 않는다.
- 설치: 현재 사용자용 NSIS. 관리자 권한을 요구하지 않는다. 고정 appId는 `com.kdydesign.simpletimeline`이다.
- 데이터: 사용자 AppData의 `SimpleTimeline/data/timeline.sqlite3`. 업데이트·재설치와 제거 후에도 보존한다.
- 누구나 설치할 수 있다. 공개 저장소의 GitHub Actions가 서명 없는 정식 설치본을 제공하며, 서명이 없어 Windows가 알 수 없는 게시자 또는 SmartScreen 경고를 표시할 수 있다. 공개 설치 파일은 [GitHub 최신 릴리즈](https://github.com/kdydesign/work-rail/releases/latest)의 **Assets**에서 받는다. Windows 첫 설치에는 EXE를, 팀 배포 PC에는 LAN 업데이트 ZIP을 사용한다. 함께 제공하는 `SHA256SUMS.txt`에서 파일별 해시를 확인할 수 있다.
- Actions 산출물을 다운로드하려면 GitHub 로그인과 저장소 읽기 권한이 필요하다. 설치 파일을 이미 받은 사용자는 GitHub 로그인 없이 설치한다. 앱에서 LAN 업데이트를 받으려면 별도로 팀의 연결 승인이 필요하다. [GitHub 다운로드 기준](https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-workflow-runs/downloading-workflow-artifacts) · [팀 업데이트 안내](user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

MVP 구현 당시 에이전트의 구체화: one-click의 사용자별 설치를 사용해 전체 사용자 선택 화면을 만들지 않는다.
설치 직후 자동 실행은 끈다. 기본 설치 위치는 사용자 로컬 AppData의 Programs 아래이며,
설치 파일·앱 버전·CPU·소스 SHA·설치 파일 SHA256을 산출물에 기록한다.
실행하지 않은 검증을 통과로 표시하지 않는다. 실제 사용자 인수와 이후 범위 조정은 아래 기록을 따른다.

2026-11-04 승인된 [후속 개선 설계](../design/post-mvp-improvements.md)는 완료 화면과
기본 체크된 실행 옵션·마침 버튼을 추가해 위 one-click·설치 후 실행 끔 결정을 대체한다.
전용 아이콘은 사용자 선택 B를 적용한다. `oneClick: false`, `runAfterFinish: true`,
`allowElevation: false`로 사용자별 완료 화면을 구성했으며,
사용자별 설치·DB 보존·서명·배포 정책은 유지한다.

CI의 방화벽 검증은 격리된 VM의 관리자 권한을 쓴다. 사용자 앱/설치본의 관리자 권한 요구와 구분한다.
Windows 11 수동 업데이트 확인에는 UPDATE-TEST-ONLY 검증용 fixture를 별도로 제공할 수 있다. 정식 배포본과 혼동하지 않도록 이름·manifest에 표시한다.

2026-11-04 사용자는 기본 설치·실행·업데이트·제거·재설치 및 데이터 보존을 확인하고,
상세 개선·오류 검증은 별도 후속 작업으로 분리했다. 이번 MVP는 이 인수 범위로 마무리한다.
이는 오프라인 요구나 저장 정책의 변경이 아니다. 미확인 항목과 관측의 경계는 [사용자 인수 기록](user-acceptance.md)을 따른다.

## Planrail 후속 변경 (0.3.0)

[Planrail 승인 설계](../design/planrail-improvements.md)에 따라 표시명·실행 파일·설치 파일·바로가기는 Planrail이다.
기존 사용자 데이터와 설정을 이어 쓰기 위해 내부 package/appId·프로필·설정 키는 유지한다.
0.3.0 당시 새 기본 설치 위치는 `%LOCALAPPDATA%\Programs\Planrail`이었고 기존 설치는 이전 위치를 재사용했다.
표준 폴더 선택 화면을 제공하되 선택한 경로 뒤에 제품명을 강제로 덧붙이지 않는다.
사용자별 설치·비승격·완료 후 기본 체크 실행·제거 후 DB 보존 정책은 그대로다.

CI는 고정된 실제0.2.1 소스를 별도 worktree에서 빌드해 이름 변경 업그레이드를 검증하고,
현재 버전의 가상 다음 버전 업데이트도 별도로 검사한다. 실행 결과는 [Planrail 구현 기록](../implementation/2026-11-05-planrail.md)을 따른다.
대화형 폴더 선택·권한 거부·Windows11 트레이/배율 확인은 silent 설치 CI와 구분한다.
설치/제거 전 트레이의 ‘종료’를 사용한다. 창 X는 숨김이므로 실제 종료와 다르다.

## LAN 공유 후속 (0.6.0)

선택적인 [사내 LAN 공유](../design/lan-project-sharing.md)를 추가한다. 외부 서버·클라우드 로그인·자동 실행은 제공하지 않는다.
0.6.0 당시에는 개인 일정의 오프라인 사용, 설치 정체성, 서명 없는 비공개 배포와 데이터 보존 정책을 유지했다.
X/Alt+F4는0.5.0부터 숨김/완전 종료/취소를 선택하며, 설치/제거 전 트레이의 현재 문구 `Exit`로 완전히 종료한다.
0.6.0 schema v3로 업그레이드한 DB를 구버전 앱으로 여는 것은 지원하지 않는다.
[사용 안내](user-guide.md)는 선택 포트/회사 방화벽 설정과 실제 Windows·LAN 인수 한계를 설명한다.

## 팀 배포 PC 지정 (1.7.0)

공유 호스트를 기본 배포 PC로 사용한다. 1.6.1 팀은 기존 호스트에 정식 1.7.0을 설치하고 같은 빌드의 ZIP을 배포한다. 승인된 멤버는 기존 UPDATE로 설치한다. 전원이 1.7.0이 된 뒤 호스트가 승인된 PC를 지정해 배포를 맡길 수 있다. 이후 새 버전은 지정된 배포 PC에 먼저 설치하고 그 PC에서 같은 정식 빌드의 ZIP을 등록한다. 일정 공유 호스트도 다른 배포 PC에서 새 버전을 받을 수 있다. [배포 PC 분리 설계](../superpowers/specs/2026-12-02-lan-update-publisher-design.md) · [사용 안내](user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

## 호스트 배포 기반 업데이트 (0.8.0)

[승인된 업데이트 설계](../design/lan-app-updates.md)의 Q1~Q20에 따라 호스트가 ZIP을 등록·공개하고 승인된 멤버의 UPDATE 클릭으로 전체 파일을 내려받는다. 검증 후 모든 입력이 깨끗하고 저장이 끝나면 안전한 종료·현재 사용자 설치·재실행으로 인계한다. 미저장 입력으로 대기했거나 재실행한 대기 파일은 명시적 ‘설치 후 재시작’이 필요하다. 일반 Exit는 설치하지 않는다. 종료 실패 시 강제 종료하지 않고 편집을 차단한 채 재실행을 안내한다.

최초 도입은 호스트와 멤버 모두0.8.0 이상을 한 번 수동 설치한다. 호스트는 계속 수동 설치하고, 같은 정식 버전·소스의 `WorkRail-LAN-UPDATE-<SHA>` Actions artifact ZIP을 공유 설정에서 그대로 가져온다. GitHub가 제공하는 이 ZIP은 EXE·blockmap·`latest.yml`·manifest·체크섬·안내 파일을 루트에 담는다. 등록과 ‘배포 시작’은 분리한다. `WorkRail-UPDATE-TEST-ONLY-<SHA>`에 담긴 가상 다음 버전은 실제 배포 등록에서 거부한다.

수동 설치용 `WorkRail-Windows11-x64-unsigned-<SHA>` Actions artifact는 `WorkRail-<버전>-win-x64-<SHA>.exe`와 빌드에서 생성한 `WorkRail-<버전>-win-x64-<SHA>-update.zip`을 포함한다.

기존 프로필·appId·설치 위치·알림·연결 자격과 자료 보존 정책은 유지한다. updater는 승격·강제 종료를 사용하지 않는다. host 저장 위치는 `%LOCALAPPDATA%\Planrail\updates`이며 앱 종료 후에는 확인·다운로드하지 않는다. 실제 Windows11 NSIS 인계·자동 재실행·파일 잠금·권한·사내망 검증은 [구현 기록](../implementation/2026-11-11-lan-app-updates.md)의 미검증 항목으로 남아 있다.


## 로그인 자동 실행·수동 설치 종료 (0.8.1)

[확정 설계](../design/windows-login-startup.md)는 이전 로그인 자동 실행 제외 정책을 변경한다. 현재 사용자 로그인 실행을 설치에서 처음 선택할 때 기본 체크하고, 이후 설치·무인 업데이트는 기존 선택과 Windows 사용 중지를 보존한다. 트레이의 체크 항목에서 명시적으로 변경한다. 자동 실행은 트레이에서 시작하며 개발 실행은 등록하지 않는다. 실제 제거는 자동 실행 등록만 정리하고 DB를 보존한다.

수동 설치는 실행 중인0.8.1 이상 앱에 종료 요청을 보내 미저장 입력을 확인 없이 버리고, 이미 수락한 쓰기·서비스·DB 종료를 기다린다. 기존0.8.0은 정상 종료 요청을 지원하지 않아 현재 사용자·정확한 설치 경로·버전·프로세스 신원이 확인된 대화형 수동 설치에만 강제 종료 예외를 허용한다. 미완료 작업·일부 설정·알림 결과가 소실 또는 불명확할 수 있으며, 종료 직전 commit된 데이터는 남을 수 있다. 알 수 없는 대상·확인 실패·종료 실패에서는 설치 파일을 교체하지 않는다. 앱 내 UPDATE·무인 설치에는 강제 종료를 추가하지 않으며 기존 입력 보호를 유지한다.

자동 검증과 실제 Windows11 로그인·회사 보안 정책 인수는 [0.8.1 구현 기록](../implementation/2026-11-12-startup-and-install.md)에서 구분한다.
