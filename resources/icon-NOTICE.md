# WorkRail 민트 글래스 아이콘

2026년 11월 28일 승인본은 투명한 모서리와 청록색 타일, 민트색 갈림 심벌이 있는 1254 × 1254px PNG다. 원본의 SHA-256은 `6b526259be11d13a117f958758ab4055200f3b29e9c6fbae31315f31807179f6`이다. 교체 전 파일 6개는 당시 저장소 경로 그대로 ZIP에 보관했다. [승인 원본](../docs/design/assets/workrail-icon-2026-11-28/WorkRail-mint-glass.png) · [이전 아이콘 백업](../docs/design/assets/workrail-icon-2026-11-28/previous-app-icons.zip)

| 용도 | 내보내기 |
| --- | --- |
| 트레이·Windows 셸 16·20px | 원본의 왼쪽 44, 위 45에서 1161 × 1161px를 잘라 타일 바깥 여백을 줄였다. 두 크기 모두 이 영역에서 직접 축소해 갈림 심벌과 네 모서리를 살렸다. |
| Windows 셸 24·32·40·48·64·128·256px | 승인본의 전체 캔버스를 각 크기로 직접 축소했다. |
| 제목 표시줄·알림·앱 정보 | 256px PNG를 사용한다. Windows 이외 플랫폼에서는 주 창과 트레이에도 같은 PNG를 쓴다. |

축소 필터는 Pillow 13.0.0의 `Image.Resampling.LANCZOS`다. ImageMagick 7.1.1-43에서 크기순으로 아홉 PNG에 `-strip -depth 8 -type TrueColorAlpha`를 적용해 ICO로 묶었다. 16~128px 프레임은 32비트 비트맵, 256px 프레임은 PNG다. 두 SVG는 각각 256px와 20px PNG를 내장한 미리보기다. [PNG](icon.png) · [Windows ICO](icon.ico) · [일반 미리보기](icon.svg) · [소형 미리보기](icon-small.svg)

Windows 창, 트레이, 실행 파일, 설치·제거 프로그램은 같은 ICO를 쓴다. 시작 메뉴 바로가기와 작업 표시줄 우클릭의 WorkRail 재실행 항목은 설치 폴더의 `resources/WorkRail-<ICO SHA-256>.ico`를 참조한다. [셸 아이콘 파일명](../scripts/release/shell-icon-name.mjs) · [작업 표시줄 재실행](../src/main/taskbar-details.ts) · [시작 메뉴 바로가기 갱신](../scripts/release/installer.nsh)
