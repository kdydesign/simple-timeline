# WorkRail 1.2.0 화면과 Windows 설치

제품 버전은 1.2.0이다. 기준 커밋 `beed640`의 Home 하단 링크와 PostRail 컨텍스트 메뉴에 이어, 서버 편집·상세, 본문 스크롤, 앱 아이콘과 설치 기본 경로를 반영했다. [통합 설계](../superpowers/specs/2026-11-28-workrail-ui-install-design.md) · [서버 UI 12개 항목](2026-11-24-devicerail.md#서버-ui-후속-설계-반영)

## DeviceRail

서버 목록의 별은 해당 ID의 즐겨찾기 필드만 저장한다. 장비를 등록·수정하거나 별을 바꾸면 저장 응답으로 확정된 서버 ID·설정과 그 서버의 검사·매크로 결과를 함께 반영한다. 목록을 다시 읽는 데 실패해도 직전에 바꾼 명령이나 주소가 다음 수정에서 덮어써지지 않는다. 삭제가 확정된 장비는 목록과 Home에서 즉시 빠진다. [저장 후 화면 갱신](../../src/renderer/devicerail/useDeviceRail.ts)

도움말의 서버 상세, 매크로 추가 창, Home 즐겨찾기는 일회성 프로필과 같은 로컬 테스트 서버에서 촬영했다. [서버 상세 화면](../../src/renderer/help/images/device-status.png) · [매크로 추가 창](../../src/renderer/help/images/device-macro-editor.png) · [Home 위젯](../../src/renderer/help/images/device-favorites.png)

## PostRail

낮은 창에서는 본문 편집기의 최소 높이와 설정 줄을 합친 크기가 요청 패널을 넘었고, 좁은 창에서는 키보드로 마지막 줄에 갈 때 작업 영역 전체가 움직였다. 요청과 응답의 공간을 각각 제한하고 실제 입력·목록·응답 뷰포트에 PlanRail의 스크롤 표시를 적용했다. 원시 텍스트와 강조 레이어는 같은 여백과 스크롤 위치를 사용한다. [요청 화면 스타일](../../src/renderer/postrail/request-editor.css) · [실제 Electron 스크롤 검사](../../tests/e2e/postrail.spec.ts)

콘솔을 펼친 790×490, 590×640, 440×640 창에서 본문을 이동해도 분할선이 제자리에 있었다. 검색 결과가 8px 스크롤바에 걸치면 원문과 편집본 모두 글자가 보이는 위치로 이동한다. 390×500에서 콘솔을 펼치면 고정 컨트롤의 높이가 작업 공간을 넘어 편집 영역 전체에도 스크롤이 생긴다.

## 아이콘과 신규 설치

최종 PNG를 기준으로 9개 Windows ICO 프레임과 제목 표시줄 PNG를 만들었다. 16·20px에는 바깥 여백을 줄인 소형 프레임을 사용한다. 시작 메뉴 바로가기와 작업 표시줄 재실행 항목은 새 ICO의 SHA-256이 들어간 파일을 가리킨다. [아이콘 원본·백업과 렌더링 기준](../../resources/icon-NOTICE.md)

기존 설치 프로그램은 실행 파일명에서 기본 폴더 `Planrail`을 파생했다. 새 기본 경로는 Windows가 결정한 사용자별 프로그램 폴더 아래의 `Workrail`이다. 등록된 설치, 명시한 `/D=`, 설치 화면의 사용자 선택은 각각 보존한다. 테스트는 실제 설치 등록에서 읽은 위치, 시작 바로가기, 실행 파일과 DB를 확인한다. [설치 확장](../../scripts/release/installer.nsh) · [설치·업데이트 검사](../../tests/e2e/packaged.spec.ts) · [설치 화면과 자동 실행 검사](../../tests/e2e/packaged.startup.spec.ts)

## 검증 환경

`beed640`의 변경 작업 트리에서 Linux x64·Node 24.22.1, 일회성 사용자 프로필과 Electron sandbox로 하네스 7개와 앱 전체 검사 7단계를 통과했다. 이 실행에서 릴리스 37개, 각 시간대의 단위 테스트 780개, UI 426개, 네이티브 103개, Electron E2E 133개가 통과했다. E2E의 건너뜀·재시도 통과는 각각 0개였다. 저장 직후 읽기 실패를 다룬 마지막 수정은 타입 검사와 DeviceRail·Home 관련 단위 52개 및 UI 52개로 확인했다.

`06e6643`의 깨끗한 체크아웃에서는 UI 429개가 통과했고, Electron 133개 중 창 분할 손잡이 검사 한 건이 실패했다. 실패 시점의 창에는 도움말 목차가 표시되어 있었다. 테스트가 앱에서 다음으로 생성되는 임의의 창을 기다리던 중 도움말 사전 로딩과 터미널 분리가 겹쳤다. 분할·SSH 검사에서 메인 페이지의 팝업 이벤트로 분리 터미널을 식별하도록 바꾸고 두 검사를 실제 Electron에서 통과시켰다. [분할 손잡이 검사](../../tests/e2e/pane-dividers.spec.ts) · [분리 창과 SSH 세션 검사](../../tests/e2e/termrail-ssh.spec.ts)

고정 버전 electron-builder로 NSIS 설치·제거 템플릿을 각각 컴파일했다. 설치 경로 확인과 신·구 버전 설치·업데이트는 GitHub Actions의 일회성 Windows VM에서 실제 실행한다. 작업 표시줄과 시작 메뉴에서 Windows가 합성한 아이콘의 육안 인수 기준은 [Windows 실기 확인](../release/manual-checklist.md#workrail-120-설치아이콘-실기-확인)에 있다.
