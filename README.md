# WorkRail

일정·Node 버전·SSH 터미널·REST 요청·장비 상태를 관리하는 Windows 통합 도구. 상단의 Home·PlanRail·NodeRail·TermRail·PostRail·DeviceRail 메뉴에서 이동한다. 기존 Electron + React + SQLite 기반 일정·공유·알림과 사용자 데이터를 유지한다.

WorkRail 1.2.0의 DeviceRail에서 등록한 장비의 SSH·제품 서비스 상태를 확인하고 장비별 Linux 매크로를 실행한다. [장비 사용 안내](docs/release/user-guide.md#devicerail에서-장비-확인하기) · [구현과 검증](docs/implementation/2026-11-24-devicerail.md)

WorkRail 1.0.0에 기존 nvm의 기능별 연동, WSL2 nodenv 환경 선택, compact Home·footer와 메뉴별 도움말을 추가했다. 로컬 전체 검사·독립 코드 검토를 완료했으며 원격 Windows 설치 검증과 사용자 PC 인수는 구분한다. 최신 구현·검증 및 실제 Windows/WSL 인수 범위는 [환경 연동·통합 화면 구현 기록](docs/implementation/2026-11-19-workrail-environments.md)을 따른다. 이전 화면·역할 전환·Node 충돌 복구는 [이전 개선 기록](docs/implementation/2026-11-18-workrail-polish-and-recovery.md)에 보존한다. 초기 통합 도구의 [확정 설계](docs/design/team-tool-expansion.md) · [구현 계획](docs/superpowers/plans/2026-11-18-workrail.md) · [검증 기록](docs/implementation/2026-11-18-workrail.md)도 별도 이력이다.

스테이지 1~7은 완료됐다. 사용자는 기본 설치·실행·업데이트·제거/재설치와 데이터 보존을 확인했으며,
상세 개선·오류 검증은 별도 후속 요청으로 분리했다. [사용자 인수 기록](docs/release/user-acceptance.md)의 범위와 한계를 따른다.

## 설치·사용

WorkRail은 누구나 Windows 11 x64에 설치할 수 있다. 설치본은 서명 없는 사용자별 NSIS 패키지다.
공개 저장소의 GitHub Actions에서 내려받으려면 GitHub에 로그인한다. [1.8.3 설치본·소스 SHA·해시](docs/release/windows-validation.md#workrail-183) · [설치 방법](docs/release/user-guide.md#내려받기와-확인)
`UPDATE-TEST-ONLY`는 같은 소스의 가상 다음 버전 fixture이며 일반 배포본이 아니다.
이전 Planrail 0.8.8 변경과 검증 근거는 [설정·개인 휴일·워킹데이 구현 기록](docs/implementation/2026-11-18-settings-working-days.md)을 따른다.
팀에서 LAN 업데이트를 사용하면 지정된 배포 PC에 새 버전을 먼저 설치한다. 승인된 수신 PC는 앱의 **UPDATE**로 받는다. 배포 PC는 기본적으로 일정 공유 호스트이며 **공통 설정 → 업데이트 배포**에서 변경할 수 있다. 업데이트·제거 후에도 일정 DB는 보존된다. [팀 업데이트 안내](docs/release/user-guide.md#팀의-배포-pc에서-workrail-업데이트-받기)

## 개발 시작

저장소 루트에서 [.node-version](.node-version)의 Node 24.22.1과 npm을 사용한다.

```sh
npm ci
npm run dev
```

의존성 설치는 Electron·native 모듈 다운로드/준비 때문에 네트워크가 필요하며,
prebuilt가 없으면 대상 플랫폼의 C++ 빌드 도구가 필요하다. 제품의 오프라인 실행 요구와 구분한다.
일반 개발 실행도 사용자 앱 데이터의 `SimpleTimeline/data/timeline.sqlite3`를 사용한다.
시험 입력은 [프로필 격리 절차](docs/harness/validation.md)를 따른다.

설치된 호스트와 같은 PC에서 멤버를 개발하려면 `npm run dev:member`를 사용한다.
Windows의 `%APPDATA%\PlanrailDev\member`에 별도 DB·접속 자격·업데이트 캐시를 유지한다.
**PlanRail 하단 → 공유 설정 → 멤버로 연결**에서 실제 호스트 주소를 입력하고,
호스트에 멤버 IP를 등록한 뒤 양쪽 지문 확인과 연결 승인을 완료한다. 기존 호스트 역할을 변경하지 않는다.
개발 멤버는 실제 업데이트 설치와 Windows 자동 실행 등록을 제공하지 않는다.
일반 dev와 개발 멤버 개발 서버를 동시에 띄우는 구성은 지원하지 않는다.

```sh
npm run verify:app
npm run build
```

Linux headless 검사는 Xvfb를 준비해 `xvfb-run -a npm run verify:app`로 실행한다.
타입·release·3개 시간대 unit·UI·build·실제 Electron SQLite·E2E를 순서대로 검사한다. 제품 빌드 결과는 `out/`이다.
개별 명령·로그·Windows 패키징·실행 조건은 [검증 안내](docs/harness/validation.md)를 기준으로 한다.

## 구조와 문서

### 메뉴별 구조와 실행 흐름

WorkRail 1.8.3의 Home·PlanRail·NodeRail·TermRail·PostRail·DeviceRail을 각각 내부 구성도와 실행 흐름도로 살펴볼 수 있다. ZIP을 풀고 `WorkRail-menu-atlas.html`을 브라우저에서 열면 메뉴와 그림 유형을 전환할 수 있다. [다이어그램 12개 다운로드 (ZIP)](https://github.com/kdydesign/work-rail/raw/refs/heads/main/docs/architecture/1.8.3/WorkRail-menu-atlas.zip) · [분석 기준 커밋](https://github.com/kdydesign/work-rail/commit/f1fb36ab8e52761e3b99c2a1b7773983f1e21146)

![PlanRail의 일정 편집기, 달력·간트, SQLite 저장소와 LAN 공유 사이의 관계](docs/architecture/1.8.3/menu-atlas-preview.png)

### 소스와 설계 문서

main이 SQLite·트랜잭션을 소유하고 제한된 preload API로 React와 연결한다.
날짜·간트·달력 계산은 [domain](src/domain/)과 [visualization](src/visualization/)의 순수 함수에 둔다.
공통 UI는 shadcn/ui·Radix·Tailwind를 사용하며 [원본 출처와 라이선스](resources/licenses/shadcn-ui-NOTICE.md)를 설치본에도 포함한다.
권한·오류 계약은 [구조 설계](docs/design/architecture.md), 데이터 보존은 [저장 설계](docs/design/storage.md),
현재 설정·개인 휴일·워킹데이는 [0.8.8 승인 설계](docs/design/settings-and-working-days.md), 창·트레이 동작은 [구조 설계](docs/design/architecture.md)를 따른다. 버전별 변경은 [문서 지도](docs/agents/domain.md)에서 찾는다. [HTML 목업](docs/design/mockups/stage-03.html)은 과거 설계 자료다.
전체 문서와 실제 코드의 탐색 경로는 [문서 기준](docs/agents/domain.md)에 있다.

Codex 작업은 [AGENTS.md](AGENTS.md)에서 시작한다. Node 24 이상과 Git만으로 다음 하네스를 실행할 수 있다.

```sh
node scripts/harness/run.mjs context
node scripts/harness/run.mjs verify
```

완료된 지도의 context는 `selected: null`, `frontier: []`를 반환한다.
새 개선·오류 요청은 [세션 절차](docs/harness/session.md)에 따라 진행하며 기존 단계를 자동 재개하지 않는다.
[최종 인수인계](docs/wayfinder/handoffs/07-windows-release.md)는 MVP 종료 근거,
[하네스 재점검](docs/harness/review.md)은 현재 문서·운영 절차의 점검 기록이다.
