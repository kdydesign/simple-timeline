# WorkRail 1.6.0 · PostRail과 TermRail

[개선 22개와 승인 조건](../design/postrail-termrail-2026-12-01.md) · [사용 안내](../release/user-guide.md#postrail로-rest-요청-보내기)

## PostRail

새 요청의 인증은 선택한 환경에서 결정하고, 기존 요청의 명시적 설정은 유지한다. URL 자동완성은 커서 위치의 참조만 바꾼다. POST 본문의 반복 키와 환경 변수 이름이 같으면 툴팁에도 실제 전송에 사용할 반복 번호가 표시된다. 번호는 본 요청을 보내기 직전에 참조한 키들을 한 트랜잭션에서 예약한다. 가져오기 미리보기는 ID로 항목을 대조하고 반복 요청에는 양쪽의 다음 번호를 표시한다. [요청 준비](../../src/main/postrail/prepare.ts) · [저장소](../../src/main/postrail/store.ts) · [가져오기](../../src/main/postrail/transfer.ts)

Home의 결과 요약은 현재 Home 방문에서 시작한 실행 ID를 가리킨다. 반복 실행의 결과를 열면 회차별 결과와 마지막 처리 회차의 응답을 함께 표시한다. [Home 위젯](../../src/renderer/workrail/PostRailWidget.tsx) · [결과 조회](../../src/renderer/postrail/Results.tsx)

## TermRail

추가 인증은 사용자가 터미널에서 직접 마친다. 단독 `#`처럼 보이는 출력이 섞여도 실제 작업 셸에서 확인 후 같은 세션으로 작업 명령을 이어갈 수 있다. 드래그한 텍스트는 시스템 클립보드로 복사하고 우클릭과 Ctrl+V는 대상 터미널의 붙여넣기 동작을 사용한다. 작업 탭의 전체 닫기는 메뉴를 연 창에만 적용된다. [프롬프트 판별](../../src/main/termrail/startup-prompt.ts) · [터미널 클립보드](../../src/renderer/termrail/terminal-clipboard.ts)

## 검증 범위

격리된 Electron 창에서 편집기와 Home이 같은 반복 키를 사용해 로컬 HTTP 서버에 `QA_10`, `QA_11`, `QA_12`를 보내고 다음 번호 `13`을 표시하는 것을 확인했다. 짧은 환경 관리 창에서도 마지막 설정과 저장 버튼에 접근할 수 있었다. 메인 터미널에서 드래그한 한글 두 줄을 메인 창과 별도 창에 붙여넣어 각 SSH 연결이 받은 실제 입력을 대조했다. [HTTP 전송 검사](../../tests/e2e/postrail.spec.ts) · [환경 관리 화면 검사](../../tests/e2e/postrail-controls.spec.ts)

두 장비의 프롬프트는 일회성 SSH 서버와 Bash에서 재현했다. 장비별 펌웨어와 사내 장비의 출력은 현장 인수 대상이다. [SSH 세션 검사](../../tests/unit/termrail-ssh.test.ts) · [클립보드 E2E](../../tests/e2e/termrail-ssh.spec.ts)

Linux x64와 Node 24.22.1에서 제품 빌드, 세 시간대별 단위 검사 각 920개, UI 475개, 네이티브 103개를 통과했다. Electron E2E 142개 중 첫 실행에서 140개가 통과했다. 새 가져오기·내보내기 API를 검사 목록에 반영하고 1px의 초기 창 크기 차이가 생긴 가상 디스플레이를 1920×1080·96dpi로 맞춘 뒤 나머지 2개도 통과했다.
