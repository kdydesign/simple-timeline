# PostRail 환경 관리 구현 계획

WorkRail 1.5.0에서 Q1~Q5를 환경 편집, 저장, PostRail·Home 실행에 함께 적용한다. 기존 Electron 메인 프로세스의 전송 권한, SQLite 환경 ID, 요청별 인증 선택과 토큰 재사용 규칙을 따른다. [승인 설계](../specs/2026-11-30-postrail-environment-login.md)

| 작업 | 대상 | 확인 방법 |
|---|---|---|
| 저장된 비밀번호 이관 | `postrail/store.ts`, `shared/postrail.ts` | 일회성 SQLite에서 암호문이 있는 기존 행을 읽고 변수 저장과 암호문 삭제의 원자성, 실패 후 복구, 재실행을 검증한다. |
| 로그인 편집 | `EnvironmentDialog.tsx`, `environment-draft.ts` | 문자열 표·JSON 전환에 따른 값 보존, 헤더 오류, 추가·삭제, 저장·취소와 기존 환경 재열기를 확인한다. |
| 요청 준비 | `postrail/prepare.ts`, `runner.ts`, 요청 편집기 | 변수 치환 뒤 로그인 URL에서 origin을 얻고 주소·포트 일치와 별도 대상 보존, 로그인 실패·토큰 재사용·로그 마스킹을 검사한다. |
| HTTPS 전송 | `postrail/ipc.ts`, `transport.ts` | 실행 환경과 정책에 따라 Electron 연결을 격리한다. 실제 HTTPS에서 엄격·예외 환경, 설정 왕복과 캐시, 로그인 및 본 요청을 검증한다. |
| 배포·안내 | 사용법, 릴리즈노트, 제품 버전 | 격리 프로필의 전체 앱 검사 및 저장소 하네스 결과를 기록한다. |

변수명 `password`는 일반 입력으로 허용한다. 인증서 예외 기본은 꺼짐이다. 토큰 목적지는 `apiOrigin`이 비면 로그인 URL에서 계산하고 기존의 명시적 주소는 그대로 보관한다. 숫자·객체가 있는 본문은 원문 그대로 편집한다. 각 작업에서 먼저 기존 동작의 실패를 재현한 뒤 수정한다.
