# FileRail 탐색기와 Home 서버 위젯 구현 계획

WorkRail 2.0.0에서 저장된 서버를 찾아 접속하고, 전송 중인 파일을 확인하고, Home 연결을 작업 경계에서 닫을 수 있게 한다. 기존 서버 등록·편집, 폴더 병합과 파일별 충돌 선택은 같은 FileRail API를 사용한다. [기본 설계](../specs/2026-12-08-filerail.md) · [기존 구현 계획](2026-12-08-filerail-200.md)

## 구현 순서와 인수 조건

1. **탐색기 진입.** `src/renderer/filerail/FileRail.tsx`, `SavedServerPane.tsx`, `FileWorkspace.tsx`에서 첫 화면 오른쪽에 저장된 서버와 연결 동작을 표시한다. 목록이 비었을 때도 등록할 수 있고, 우측 상단에는 별도의 서버 추가 버튼을 둔다. 저장만 하면 목록에 나타나고, 저장 후 연결하면 해당 서버 탭이 열린다. 기존 탭을 선택하면 같은 연결과 경로로 돌아간다.
2. **대상 확인과 입력.** `Dialogs.tsx`와 `FileWorkspace.tsx`의 연결·새 파일·새 폴더·이름 변경 창은 공통 글래스 스타일을 사용한다. 접속할 서버나 작업 경로를 입력란 위에 표시하고 비밀번호나 이름 입력란으로 포커스를 옮긴다. `FileEntryIcon.tsx`를 공유해 탐색기와 Home에서 폴더·파일 유형을 같은 색과 모양으로 구별한다. 이름과 조작 레이블도 함께 표시한다.
3. **파일별 전송 진행.** `src/main/filerail/transfer.ts`, `ipc.ts`, `src/shared/filerail.ts`, `src/preload/filerail.ts`를 통해 현재 파일의 이름·방향·전송 바이트와 알 수 있는 크기를 해당 화면에 전달한다. 대상 파일에 기록한 바이트를 사용하며, SFTP 쓰기는 서버가 확인한 바이트를 센다. 전송 전 원본 항목의 안전 스냅샷을 유지하고 진행률을 구하기 위한 전체 폴더 순회는 추가하지 않는다. `FileTransferProgress.tsx`의 하단 진행선은 현재 파일을 기준으로 하며, 이름 충돌 때는 ‘이름 충돌 · 선택 대기’를 표시한다. 다른 탭이나 Home의 전송 상태가 섞이지 않아야 한다.
4. **Home 전송과 연결 해제.** `HomeFileRail.tsx`와 `ExplorerPane.tsx`에서 ‘FileRail 서버’의 독립 SSH 연결로 파일을 놓거나 붙여넣는다. 원격 트리·목록에 포커스가 있을 때 Ctrl+V 또는 ⌘V를 현재 폴더의 붙여넣기로 처리한다. main에서 운영체제 파일 목록 또는 FileRail에서 복사한 항목을 읽는다. 유휴 상태에서 연결 해제는 즉시 실행한다. 전송 중에는 현재 요청의 모든 항목과 충돌 선택을 마친 뒤 연결을 해제한다. 대기 중 추가 드롭·붙여넣기는 받지 않는다. Home을 떠나도 이 요청은 유효하며 FileRail 탭의 연결을 유지한다.
5. **표시 언어와 사용 안내.** 기존 도움말 `file-servers`, `file-transfers`와 기존 2.0.0 릴리즈노트를 한국어·영어·일본어·중국어 간체로 맞춘다. 사용자 안내, 아키텍처와 현재 상태 문서에서 새 진입점과 전송 경계를 설명한다.

## 검증 경로

| 범위 | 확인 위치와 관찰할 결과 |
| --- | --- |
| 전송과 IPC | `tests/unit/filerail-transfer.test.ts`, `tests/unit/filerail-ipc.test.ts`에서 스트림 진행·충돌 선택과 연결별 이벤트를 확인한다. |
| 탐색기와 Home | `tests/ui/filerail.test.tsx`, `tests/ui/home-filerail.test.tsx`에서 서버 없이 처음 시작하는 경우, 저장·재접속, 입력 포커스, 트리·목록 붙여넣기, 전송 묶음 종료 시 Home 연결만 해제하는 흐름을 확인한다. |
| 대화상자·아이콘·진행선 | `tests/ui/filerail-dialog-icons.test.tsx`, `tests/ui/filerail-progress.test.tsx`에서 대상 표시와 입력 포커스, 유형별 아이콘, 현재 탭과 Home의 전송 상태 표시를 확인한다. |
| Electron | `tests/e2e/filerail.spec.ts`의 격리된 프로필과 일회성 SFTP 서버에서 등록, 업로드·다운로드, 충돌 선택과 Home 전송을 확인한다. |
| 도움말·버전 | `tests/unit/help-content.test.ts`, `release-content.test.ts`, `offline-content-locales.test.ts`에서 네 언어의 글 순서·링크와 버전을 확인한다. |
| 저장소·앱 | 저장소 루트에서 `node scripts/harness/run.mjs verify`와 `xvfb-run -a npm run verify:app`를 실행한다. 대상 OS에서 직접 수행한 검증은 실행 환경과 함께 기록한다. |

네 언어의 도움말과 기존 릴리즈노트는 Node 24.22.1에서 다음 검사로 확인했다. 단위 테스트 3개 파일, 41건이 통과했다. 저장소 하네스 검사 7개도 통과했다.

```sh
npm run test:unit -- tests/unit/help-content.test.ts tests/unit/release-content.test.ts tests/unit/offline-content-locales.test.ts --reporter=dot
```

Linux x64와 Node 24.22.1에서 변경 작업 트리(기준 커밋 `7482039`)의 `verify:app` 7단계가 통과했다. UI 534건과 Electron E2E 157건이 통과했으며, 후자에는 일회성 SFTP 서버로 실행한 FileRail 시나리오 6건이 포함된다. 업로드·다운로드 중 표시한 진행률을 대상 디스크의 바이트 수와 비교했고, Home 연결 해제 대기 중 충돌과 마지막 파일을 처리한 뒤 같은 서버의 FileRail 탭에서 계속 탐색할 수 있음을 확인했다.
