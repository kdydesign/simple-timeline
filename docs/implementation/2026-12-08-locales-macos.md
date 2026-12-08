# WorkRail 1.9.0 표시 언어와 Apple Silicon Mac

## 언어와 화면

공통 설정에서 적용한 언어는 기기별로 저장한다. 새 프로필은 운영체제의 선호 언어 순서를 따른다. 기존 SQLite 프로필의 첫 실행은 한국어로 시작한다. 문구를 변경할 때 같은 React 창을 갱신해 편집 중인 값과 열린 세션을 유지한다. 개인이 작성한 일정·서버 이름, API 응답, SSH 출력은 원문으로 표시한다. [언어 이행](../../src/main/locale-preference.ts) · [열린 창 갱신](../../src/renderer/state/locale.ts)

영어, 한국어, 일본어, 중국어 간체로 여섯 메뉴를 640×400과 1280×800에서 확인했다. 좁은 PostRail 요청 제목과 도구 모음은 줄을 나누고, 모달이 창보다 길면 내용을 스크롤해 하단 동작에 접근할 수 있다. 짧은 날짜, 요일, 수량, 동작 이름은 언어별 어순을 적용한다. [Electron 화면 검사](../../tests/e2e/locale-layout.spec.ts) · [날짜와 이행 검사](../../tests/unit/locale.test.ts)

## Mac과 팀 업데이트

Apple Silicon용 NodeRail은 nvm-sh와 nodenv를 탐지한다. 사용자가 고른 도구를 기억하고 새 로그인 셸에서 버전 전환 결과를 검증한다. 프로젝트별 설정은 기존 관리자가 적용한다. [Mac Node 어댑터](../../src/main/node-management/mac.ts) · [버전 관리 사용 안내](../release/user-guide.md#apple-silicon-mac에서-node-버전-관리하기)

배포 PC는 같은 버전의 Windows x64 및 macOS arm64 파일을 함께 보관한다. Windows의 기존 업데이트 피드는 계속 제공한다. Mac 수신기는 ZIP의 앱 ID·버전·아키텍처와 무결성을 검증하고 설치를 macOS 업데이트 서비스에 넘긴다. [패키지 수락 검사](../../tests/unit/update-bundle.test.ts) · [설치 전 검증](../../tests/unit/update-installer.test.ts)

Mac 개발 DMG는 임시 서명으로 빌드한다. 정식 자동 업데이트 검증에는 같은 Developer ID로 서명·공증한 두 버전과 실제 설치 사이의 업데이트가 필요하다. Linux에서 통과한 플랫폼 분기 검사와 Apple Silicon CI의 개발 DMG 설치 검사는 이 정식 업데이트 인수 검사를 대체하지 않는다. [macOS 빌드와 검사](../../.github/workflows/macos.yml) · [배포 정책](../release/policy.md#apple-silicon-패키지)

## 로컬 검증 기록

Linux x64의 샌드박스 Electron에서 네 언어로 여섯 메뉴와 보조 창을 검사했다. 125% 확대에서는 기본 창과 최소 창에서 활성화된 적용·저장 버튼의 중앙을 클릭할 수 있었다. 간체에서 일본어 글꼴로 대체되던 현상을 수정하고 Chromium이 한국어·일본어·간체에 각각 KR·JP·SC 글리프를 사용함을 확인했다. 도움말 64개와 릴리즈노트 25개는 오프라인으로 읽을 수 있다. 도움말 캡처 속 픽셀은 기존 한국어 예시이며 캡션과 대체 텍스트는 선택한 언어로 표시한다.

통합 검사에서 590×640 창의 PostRail 콘솔을 열면 검색 결과 끝부분이 응답 패널 밖으로 잘려 클릭할 수 있는 영역과 화면이 어긋났다. 저장 요청의 헤더를 조밀하게 배치한 뒤 원문과 편집본의 검색 결과 모두 클릭한 위치로 커서가 이동했다. 두 프로필을 사용하는 업데이트 검사는 설치 인계 실패를 주입한 프로세스가 완전히 종료된 후 같은 프로필로 한 번만 재시작하도록 정리했다. [응답 스크롤과 검색](../../tests/e2e/postrail.spec.ts) · [업데이트 인계와 재시작](../../tests/e2e/updates.spec.ts)

Windows CI에서 NSIS가 다국어 문자열의 추가 include 경로를 열지 못했다. 네 언어의 문자열 선언을 설치기·제거기가 함께 읽는 헤더에 두고 두 템플릿을 각각 컴파일해 확인했다. Ubuntu에서는 PlanRail 하단의 가져오기·내보내기 버튼이 아이콘으로 바뀌면서 참여자 영역이 다시 넓어졌다. 화면 검사는 창을 줄이면서 실제 참여자 영역의 폭을 측정하고, 기존과 같이 참여자 표시 수·전체 목록·버튼 간 겹침을 확인한다. [실패한 실행](https://github.com/kdydesign/work-rail/actions/runs/47972310466)
