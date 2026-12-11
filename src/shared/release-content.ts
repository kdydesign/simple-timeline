import type {HelpSection} from './help'

export const releaseTypes = {Feat:'기능 추가', Fix:'오류 수정', Perf:'성능 개선', Docs:'도움말·문서', Usage:'사용 안내'} as const
interface ReleaseItem {
  type: keyof typeof releaseTypes
  text: string
}
export interface ReleaseNote {
  version: string
  summary: string
  menus: Partial<Record<HelpSection,ReleaseItem[]>>
}

export const releaseNotes: ReleaseNote[] = [
  {
    version: '2.3.0',
    summary: 'DeviceRail 서버 순서 변경과 등록 설정 복사',
    menus: {
      devicerail: [
        {type:'Feat',text:'서버 목록에서 별 왼쪽 손잡이를 끌어 순서를 바꿀 수 있습니다. 손잡이에 포커스를 두고 위·아래 방향키로도 옮길 수 있습니다. 앱을 다시 열면 저장한 순서로 표시됩니다.'},
        {type:'Feat',text:'서버 행의 복사를 누르면 SSH·서비스 설정과 알림을 채운 장비 등록 창이 열립니다. 즐겨찾기는 꺼져 있습니다. 대상을 확인하고 저장하면 매크로와 명령도 새 장비에 복사됩니다. 시작 파일이 필요한 매크로는 파일을 다시 선택하세요.'},
      ],
    },
  },
  {
    version: '2.2.1',
    summary: '영역 녹화 선택과 녹화 시작 응답 개선',
    menus: {
      settings: [
        {type:'Fix',text:'도구 화면을 처음 열 때 시간이 걸리면 메뉴 아래에 가는 진행 표시줄이 나타납니다.'},
      ],
      home: [
        {type:'Perf',text:'영역 녹화를 누르거나 단축키를 사용할 때 선택 도구가 더 빨리 열립니다. 녹화를 준비하는 동안에도 선택한 범위를 확인할 수 있고, 실제 녹화가 시작되면 경과 시간이 표시됩니다.'},
        {type:'Fix',text:'녹화와 스크린샷의 선택 창을 다시 사용할 수 있도록 개선하고, Windows 녹화 테두리가 선택 영역의 내용을 가릴 수 있는 문제를 수정했습니다.'},
      ],
    },
  },
  {
    version: '2.2.0',
    summary: 'Home에서 영역 녹화와 스크린샷 촬영',
    menus: {
      home: [
        {type:'Feat',text:'영역 캡처에서 화면 일부를 H.264 MP4나 반복 GIF로 녹화할 수 있습니다. 스크린샷은 PNG로 저장하거나 클립보드에 복사합니다. 기본 배치에서 영역 캡처는 FileRail 서버 왼쪽에 있습니다.'},
        {type:'Usage',text:'Ctrl+Shift+G로 영역 녹화를 시작하거나 종료하고 Ctrl+Shift+S로 스크린샷을 찍으세요. Windows에서는 작업 표시줄의 WorkRail 아이콘을 우클릭해 두 작업을 열 수 있습니다. 위젯의 톱니바퀴에서 단축키와 저장 폴더를 바꿀 수 있습니다.'},
        {type:'Feat',text:'녹화 시작 전에 선택 영역의 변과 모서리를 끌어 크기를 조절하고, 녹화 중에는 테두리와 경과 시간을 확인할 수 있습니다. 기본 화질을 표준으로 바꾸고 작게 프리셋의 글자 선명도와 GIF 색 표현을 개선했습니다.'},
      ],
      planrail: [
        {type:'Fix',text:'밝은 바탕에서 흰색 프로젝트의 간트·달력 일정도 글자가 잘 보이도록 막대의 명암을 조정했습니다.'},
      ],
    },
  },
  {
    version: '2.1.0',
    summary: 'Home 위젯 편집, 터미널 탭 합치기, 매크로 출력과 서버 파일 삭제 진행 상황',
    menus: {
      home: [
        {type:'Feat',text:'날짜 옆 위젯 편집을 눌러 위젯을 추가하거나 빼고 위치와 크기를 바꿀 수 있습니다. 제목을 끌어 이동하거나 위젯에 마우스를 올려 제목 오른쪽의 ×로 숨기세요. 배치는 이 PC에 저장되며 기본 배치로 복원할 수 있습니다. 위젯 추가 목록은 아이콘과 이름을 한 줄에 표시하고, 오른쪽 아래 모서리의 대각선 핸들로 크기를 조절합니다.'},
      ],
      termrail: [
        {type:'Feat',text:'작업 탭을 다른 탭의 터미널 가장자리로 끌어 두 작업을 합칠 수 있습니다. 옮기는 탭의 세션과 내부 분할 비율이 유지됩니다.'},
        {type:'Usage',text:'서버와 레이아웃 목록 사이의 경계를 끌어 높이를 조절하세요. 각 제목 옆에서 서버를 추가하거나 레이아웃을 저장합니다. 저장한 레이아웃은 목록에서 삭제하거나 더블클릭해 열 수 있습니다. 현재 작업이 열려 있으면 교체 전에 확인합니다.'},
      ],
      devicerail: [
        {type:'Feat',text:'서버 정보와 매크로가 별도 영역에 표시됩니다. 실행한 매크로의 결과가 펼쳐지고 새 표준 출력이 들어오면 마지막 줄로 이동합니다. 표준 오류 상세는 하단 console에서 확인하세요. 최신 실행은 기록 맨 아래에 표시되며 새 출력이 오면 매크로 패널 끝까지 스크롤됩니다.'},
      ],
      filerail: [
        {type:'Feat',text:'서버 파일·폴더의 삭제를 확인한 뒤 FileRail과 Home에서 선택 항목 중 몇 개가 완료됐는지 확인할 수 있습니다. 중단되면 남은 항목을 확인해 다시 시도하세요.'},
        {type:'Usage',text:'폴더 주소에서 경로 목록을 펼치거나 직접 입력한 뒤 Enter로 이동하세요. Home의 FileRail 위젯에서도 목록을 펼쳐 서버를 선택합니다.'},
      ],
    },
  },
  {
    version: '2.0.2',
    summary: 'PostRail 요청 공유와 서버 신원 확인',
    menus: {
      postrail: [
        {type:'Fix',text:'새 환경은 로그인과 API 호출 때 HTTPS 인증서를 검증합니다. 기존 환경에는 저장한 선택을 적용합니다.'},
        {type:'Fix',text:'JSON 내보내기의 기본값인 팀 공유에서는 환경별로 선택한 변수 값만 포함합니다. 저장된 인증 정보까지 옮기려면 전체 백업을 선택하세요.'},
        {type:'Fix',text:'가져온 요청을 각 환경에서 처음 보낼 때 대상 서버와 참조하는 변수 이름을 확인합니다. 대상이나 참조 목록이 바뀌면 다시 확인합니다. 가져온 첨부파일은 보내기 전에 이 PC에서 다시 선택하세요.'},
        {type:'Fix',text:'오류와 진단 로그에서 사용자 지정 로그인 헤더의 인증 값을 가립니다.'},
      ],
      termrail: [
        {type:'Fix',text:'SSH 연결 승인 후 로그인하기 전에 저장된 호스트 키를 다시 확인합니다. 키가 바뀌었거나 확인할 수 없으면 연결을 닫습니다.'},
      ],
      filerail: [
        {type:'Fix',text:'SFTP 로그인 전에도 승인한 호스트 키를 다시 확인합니다. 전송할 항목이 너무 많거나 폴더가 너무 깊으면 복사를 시작하기 전에 알려 줍니다. 더 작은 단위로 나누어 전송하세요.'},
      ],
      settings: [
        {type:'Fix',text:'LAN 업데이트를 확인하거나 받을 때 배포 PC의 인증서를 항상 검증합니다. 업데이트 번들과 Node 설치 파일에 쓰는 ZIP 읽기 라이브러리를 갱신했습니다.'},
      ],
    },
  },
  {
    version: '2.0.1',
    summary: 'FileRail 서버 목록 관리와 파일 이름 충돌 안내',
    menus: {
      settings: [{type:'Fix',text:'기본 창 크기를 1850×1000 DIP로 조정했습니다. 모니터의 작업 영역이 더 작으면 창 크기를 줄여서 엽니다.'}],
      home: [
        {type:'Fix',text:'작은 창에서는 FileRail 서버 위젯의 높이를 PlanRail 상태에 맞추고, 큰 창에서는 남는 공간에 파일 목록을 표시합니다. 키보드로 파일 목록을 이동하면 현재 행이 강조됩니다. 연결 해제 링크로 위젯의 SSH 연결을 닫을 수 있습니다.'},
      ],
      filerail: [
        {type:'Fix',text:'서버에 접속한 뒤에도 서버 목록 탭으로 돌아가 각 서버를 연결·편집·삭제할 수 있습니다. 삭제를 확인하면 저장된 등록 정보만 지워지고 열린 연결은 계속됩니다.'},
        {type:'Fix',text:'서버 편집 창에 로컬·서버 시작 폴더 입력란을 항상 표시합니다. 잘못 입력한 값은 해당 입력란의 안내를 보고 고칠 수 있습니다.'},
        {type:'Fix',text:'같은 이름의 파일을 만나면 충돌 창의 제목에서 업로드·다운로드·복사 중 어떤 작업인지 확인하고 원본과 대상 경로를 비교할 수 있습니다.'},
      ],
    },
  },
  {
    version: '2.0.0',
    summary: 'SFTP 파일 전송과 메뉴 표시·순서 설정',
    menus: {
      settings: [{type:'Feat',text:'공통 설정에서 도구를 숨기거나 상단 메뉴 순서를 바꿀 수 있습니다. Home은 항상 표시됩니다.'}],
      home: [
        {type:'Feat',text:'Home의 FileRail 서버에서 파일을 놓거나 원격 트리·목록에 붙여넣어 전송합니다. 연결 해제는 이 위젯에만 적용되며, 전송 중이면 충돌 처리를 포함해 현재 묶음이 끝난 뒤 연결을 닫습니다.'},
      ],
      filerail: [
        {type:'Feat',text:'첫 화면 오른쪽에서 저장된 SFTP 서버에 연결하고 우측 상단에서 서버를 추가합니다. 파일과 폴더는 유형별 아이콘으로 구별하고, 연결·생성·이름 변경 창에서 대상을 먼저 확인합니다.'},
        {type:'Feat',text:'좌우 패널에서 업로드·다운로드하고 같은 이름의 폴더를 병합합니다. 아래 진행선에서 현재 파일의 방향과 진행률 또는 이름 충돌 선택 대기를 확인할 수 있습니다.'},
        {type:'Feat',text:'서버 선택에서 저장 정보를 편집하고 주소 표시줄에서 경로를 직접 입력합니다. 패널 사이로 파일을 끌면 전송 대상을 확인합니다.'},
      ],
    },
  },
  {
    version: '1.9.1',
    summary: 'NodeRail 공식 배포 목록과 환경 조회 성능 개선',
    menus: {noderail: [
      {type:'Perf',text:'같은 환경에서 NodeRail을 다시 열면 최근 1시간 안에 받은 공식 배포 목록을 바로 표시합니다. 창으로 복귀하면 30초 이내의 정상 검사 결과를 재사용합니다. 목록 새로고침과 환경 다시 검사는 즉시 요청할 수 있습니다.'},
    ]},
  },
  {
    version: '1.9.0',
    summary: '표시 언어 선택과 Apple Silicon Mac 지원',
    menus: {
      settings: [
        {type:'Feat',text:'공통 설정의 언어 탭에서 시스템 설정 따르기, 영어, 한국어, 일본어 또는 중국어 간체를 선택할 수 있습니다. 언어는 이 기기에 저장되며 열린 작업에 적용됩니다.'},
        {type:'Feat',text:'Apple Silicon Mac에서 DMG로 WorkRail을 설치할 수 있습니다. 팀 배포 PC는 Windows x64와 macOS arm64 업데이트를 플랫폼별로 제공합니다.'},
      ],
      noderail: [
        {type:'Feat',text:'Mac에서 nvm-sh 또는 nodenv로 Node를 설치하고 새 터미널의 기본 버전을 선택할 수 있습니다. 프로젝트의 버전 설정은 유지됩니다.'},
      ],
    },
  },
  {
    version: '1.8.3',
    summary: 'DeviceRail 서버 상세 스크롤 개선',
    menus: {devicerail:[
      {type:'Fix',text:'매크로 실행 결과를 여러 개 펼쳐도 서버 상세 안에서 스크롤할 수 있습니다. 서버 목록과 하단 콘솔은 제자리에 유지됩니다.'},
    ]},
  },
  {
    version: '1.8.2',
    summary: 'PlanRail 프로젝트와 일정 JSON 가져오기·내보내기',
    menus: {planrail:[
      {type:'Feat',text:'PlanRail 하단의 공유 설정 왼쪽에서 프로젝트를 선택해 일정과 알림 설정을 JSON으로 옮길 수 있습니다. 가져오기 전에 프로젝트별 일정 수를 확인하고 기존 프로젝트의 갱신 여부를 선택하세요.'},
    ]},
  },
  {
    version: '1.8.1',
    summary: '제품 서비스 편집 정렬·스크롤과 서비스별 상태 표시 개선',
    menus: {
      home: [
        {type:'Usage',text:'DeviceRail 즐겨찾기의 정상·비정상 건수에 마우스를 올리거나 키보드로 포커스하면 등록 순서대로 각 서비스의 검사 결과를 확인할 수 있습니다.'},
      ],
      devicerail: [
        {type:'Fix',text:'장비 편집에서 서비스 이름, 검사 방식, 대상, 알림과 제거 버튼을 행별로 정렬했습니다. 서비스 목록이 길면 아래로 스크롤해 다음 행을 편집할 수 있습니다.'},
        {type:'Fix',text:'서버 목록에 제품 서비스의 정상·비정상 건수를 함께 표시합니다. 비정상 건수가 1 이상이면 해당 숫자를 강조합니다.'},
      ],
    },
  },
  {
    version: '1.8.0',
    summary: '장비별 다중 서비스 검사·개별 알림과 Home 위젯 배치 개선',
    menus: {
      home: [
        {type:'Feat',text:'넓은 창에서 PlanRail 상태, Node 작업, PostRail 즐겨찾기, DeviceRail 즐겨찾기를 한 줄에 표시합니다. DeviceRail 즐겨찾기에서는 서버별 SSH 상태와 서비스 장애 수를 보고 이름을 눌러 상세로 이동할 수 있습니다.'},
      ],
      termrail: [
        {type:'Feat',text:'서버·새 터미널·레이아웃 편집과 작업 탭 대화상자에 공통 팝업 스타일을 적용했습니다.'},
      ],
      devicerail: [
        {type:'Feat',text:'장비마다 이름으로 구분하는 TCP·HTTP(S) 검사를 여러 개 추가할 수 있습니다. 장비 상세에서 검사 대상, 상태, 실패 이유, 마지막 검사 시각과 알림 설정을 확인합니다.'},
        {type:'Feat',text:'SSH와 각 서비스의 Windows 알림을 따로 켤 수 있습니다. 같은 검사에서 두 번 연속 실패하면 알리고, 같은 장비의 같은 회차에 조건을 충족한 항목은 이름과 사유를 한 알림에 표시합니다.'},
        {type:'Feat',text:'장비와 매크로 편집, 이전, 실행 확인에 공통 팝업 스타일을 적용했습니다. 긴 편집기에서는 본문을 스크롤하면서 아래쪽 버튼을 사용할 수 있습니다.'},
        {type:'Usage',text:'기존 단일 검사는 ‘제품 서비스’라는 이름으로 이전되며 기존 SSH·제품 서비스 알림 선택을 유지합니다. 새 서비스의 알림은 기본으로 꺼져 있습니다.'},
        {type:'Usage',text:'JSON 내보내기는 형식 버전 2를 사용하며 가져오기는 형식 버전 1과 2를 지원합니다. 장비를 옮기기 전에 받는 PC를 1.8.0 이상으로 업데이트하세요.'},
      ],
    },
  },
  {
    version: '1.7.0',
    summary: '팀 업데이트 배포 PC 지정과 TermRail·DeviceRail 시작 파일 줄별 전송',
    menus: {
      settings: [
        {type:'Feat',text:'공통 설정 → 업데이트 배포에서 호스트가 승인된 멤버를 배포 PC로 지정할 수 있습니다. 지정을 받은 뒤에는 일정 공유 호스트가 꺼져 있어도 배포 PC와 수신 PC를 다시 실행해 직접 업데이트를 주고받을 수 있습니다.'},
        {type:'Usage',text:'1.6.1 팀은 기존 호스트에 먼저 1.7.0을 설치하고 공유 호스트 사용 상태에서 같은 빌드의 ZIP을 배포하세요. 모든 멤버가 기존 UPDATE로 1.7.0을 설치한 뒤 다른 PC를 지정합니다.'},
      ],
      planrail: [
        {type:'Usage',text:'PlanRail 하단의 공유 설정에서 역할, 호스트 연결, 참여자·승인을 관리합니다. 개인 PC의 첫 연결도 여기서 시작합니다. Home에서는 ‘공유 설정에서 관리’를 누르세요.'},
      ],
      termrail: [
        {type: 'Fix', text: '서버의 시작 파일을 SSH 인증 후 줄별로 보냅니다. 서버 편집에서 파일 작성 예시와 sleep 사용법을 확인할 수 있습니다.'},
      ],
      devicerail: [
        {type:'Fix',text:'매크로 편집 중 배경을 눌러도 초안이 유지됩니다. 취소·Esc로 닫을 때 변경사항을 확인하고, 시작 파일 영역에서 TermRail과 같은 작성 예시를 볼 수 있습니다.'},
        {type:'Usage',text:'매크로 실행을 누르면 앱 안에서 대상 서버와 매크로 이름을 확인할 수 있습니다. 취소가 기본 선택이며 실행을 선택할 때만 작업이 시작됩니다.'},
        {type:'Fix',text:'시작 파일을 첨부하면 SSH 로그인 후 파일 본문과 셸 명령을 같은 터미널에 줄별로 전송합니다. 장비가 아무것도 출력하지 않아도 다음 줄을 보냅니다.'},
        {type:'Usage',text:'셸 명령에서 sleep 1은 WorkRail에서 1초 기다리고, sleep1은 그대로 입력합니다. 추가 입력을 묻는 장비에서도 다음 줄이 자동 전송되므로 기존 매크로의 입력 순서를 확인하세요.'},
      ],
    },
  },
  {
    version: '1.6.2',
    summary: 'TermRail 시작 파일을 지정된 순서와 대기 시간대로 전송',
    menus: {
      termrail: [
        {type: 'Fix', text: '인증 후 줄별 전송은 SSH 터미널이 열리면 출력과 관계없이 시작 파일의 각 줄을 입력하고 Enter를 보냅니다. sleep 2는 다음 줄을 보내기 전에 2초 기다립니다.'},
        {type: 'Usage', text: '기존 프롬프트 대기로 저장한 서버는 서버 수정에서 인증 후 줄별 전송을 선택해 전환할 수 있습니다.'},
      ],
    },
  },
  {
    version: '1.6.1',
    summary: '메뉴별 도움말·릴리즈노트와 TermRail 장비 프롬프트 인식 개선',
    menus: {
      settings: [
        {type: 'Docs', text: '도움말 상단에서 메뉴를 선택하면 왼쪽 목차에 해당 기능이 표시됩니다. 전체 검색으로 다른 메뉴의 글을 열 수 있고, 메뉴로 돌아가면 읽던 위치가 복원됩니다. 기능별 글에서 조작 순서와 결과를 확인할 수 있습니다.'},
        {type: 'Docs', text: '릴리즈노트는 0.8.0부터 각 버전의 변경과 사용 안내를 해당 메뉴 아래에 모아 표시합니다.'},
      ],
      termrail: [
        {type: 'Fix', text: '시작 파일의 기존 프롬프트 대기 방식에서 장비명(IPv4)#>가 표시될 때도 첫 명령을 전송합니다.'},
      ],
    },
  },
  {
    version: '1.6.0',
    summary: 'PostRail 요청 환경·반복 변수와 TermRail 터미널 조작',
    menus: {
      home: [
        {type: 'Fix', text: 'Home에서 반복 실행 결과를 열면 PostRail에서 마지막 처리 회차와 회차별 결과가 함께 열립니다.'},
      ],
      termrail: [
        {type: 'Feat', text: 'TermRail에서 드래그해 복사하고 우클릭으로 붙여넣을 수 있습니다.'},
        {type: 'Feat', text: '작업 탭 오른쪽에서 탭을 닫거나 현재 창의 모든 탭을 함께 닫을 수 있습니다.'},
        {type: 'Fix', text: '장비 이름에 IP가 붙은 프롬프트에서도 직접 추가 인증을 마친 뒤 같은 작업 셸에서 시작 파일을 이어갈 수 있습니다.'},
      ],
      postrail: [
        {type: 'Feat', text: '새 요청은 환경의 로그인 설정을 따릅니다. 요청별 인증과 메서드를 선택하고 URL에서 환경 변수를 자동 완성할 수 있습니다.'},
        {type: 'Feat', text: 'POST 본문에 이름을 붙인 반복 번호를 사용할 수 있습니다.'},
        {type: 'Feat', text: '환경·그룹·요청·다음 번호를 JSON으로 옮길 수 있습니다. 내보낸 파일에는 저장된 환경 변수 값이 포함됩니다.'},
        {type: 'Fix', text: '환경 관리에서 로그인 설정을 스크롤해도 닫기·저장 버튼이 보입니다.'},
        {type: 'Usage', text: '새 환경은 SSL 인증서 검증 건너뛰기가 켜져 있습니다. 기존 환경은 저장된 선택을 사용합니다.'},
      ],
    },
  },
  {
    version: '1.5.0',
    summary: 'PostRail 환경별 HTTPS 설정과 로그인 편집',
    menus: {
      postrail: [
        {type: 'Feat', text: '환경 관리에서 SSL 인증서 검증 건너뛰기를 켜면 해당 환경의 로그인과 API 호출에 적용됩니다. 기본값은 꺼짐입니다.'},
        {type: 'Feat', text: '로그인 본문과 헤더를 키/값 행으로 편집할 수 있습니다. 숫자·배열·객체가 필요한 본문은 JSON 원문에서 입력하세요.'},
        {type: 'Feat', text: '토큰을 보낼 서버는 로그인 URL에서 자동으로 가져옵니다. API 주소가 다르면 다른 API 서버 사용을 선택하세요.'},
        {type: 'Usage', text: '이 PC에 저장했던 로그인 비밀번호는 기존 환경의 password 변수로 이관됩니다. 비밀번호를 포함한 환경 변수 값은 이 PC의 SQLite에 평문으로 저장됩니다.'},
      ],
    },
  },
  {
    version: '1.4.1',
    summary: 'SSH 시작 파일 전송 및 장비 프롬프트 인식',
    menus: {
      termrail: [
        {type: 'Feat', text: 'TermRail에서 새 시작 파일은 인증을 마친 셸에 작업 명령을 한 줄씩 보냅니다. sleep 0.5는 0.5초 대기하고 빈 줄은 Enter 한 번입니다. 기존 첨부는 편집 창에서 전송 방식을 선택할 수 있습니다.'},
        {type: 'Fix', text: 'SSH 로그인 직후 장비명#>가 표시되거나 커서 표시 제어 문자가 붙어도 시작 파일의 첫 명령이 전달됩니다. 추가 비밀번호는 TermRail 터미널에서 직접 입력할 수 있습니다.'},
      ],
      devicerail: [
        {type: 'Feat', text: 'DeviceRail 매크로에 새로 첨부한 시작 파일도 TermRail과 같은 방식으로 인증 후 작업 명령을 한 줄씩 보냅니다. 기존 첨부의 전송 방식은 편집 창에서 선택합니다.'},
      ],
    },
  },
  {
    version: '1.4.0',
    summary: '터미널 직접 입력과 장비 실행 결과 확인',
    menus: {
      home: [
        {type: 'Fix', text: 'Home의 DeviceRail 즐겨찾기에서 서버 이름, SSH 상태, 서비스 상태와 TermRail에 연결하는 작은 SSH 열기 버튼을 한 줄에 표시합니다.'},
      ],
      termrail: [
        {type: 'Fix', text: 'TermRail에서 시작 파일을 사용해도 터미널 안에서 바로 입력할 수 있습니다. 장비가 추가 인증을 요구하면 터미널에서 직접 응답하세요.'},
      ],
      postrail: [
        {type: 'Feat', text: 'PostRail의 하단 console에서 Clear를 눌러 로그를 비울 수 있습니다. 비운 뒤에 발생한 작업부터 새로 표시합니다.'},
      ],
      devicerail: [
        {type: 'Feat', text: 'DeviceRail의 하단 console에서 Clear를 눌러 로그를 비울 수 있습니다. 비운 뒤에 발생한 작업부터 새로 표시합니다.'},
        {type: 'Fix', text: 'DeviceRail 매크로를 실행하면 그 실행 결과가 바로 펼쳐집니다.'},
      ],
    },
  },
  {
    version: '1.3.0',
    summary: '장비 시작 파일과 매크로, 서버 목록 이동',
    menus: {
      home: [
        {type: 'Feat', text: 'Home에서 마감이 가까운 일정부터 표시합니다.'},
        {type: 'Feat', text: '위젯 하단에서 각 메뉴를 열 수 있습니다.'},
        {type: 'Feat', text: 'DeviceRail 즐겨찾기에서 SSH를 누르면 TermRail이 열립니다.'},
      ],
      devicerail: [
        {type: 'Feat', text: 'DeviceRail 매크로에 TermRail 형식의 시작 파일을 첨부할 수 있습니다. 장비의 추가 인증은 가려진 입력란에서 진행하고 준비된 셸에서 본문을 실행합니다.'},
        {type: 'Feat', text: 'DeviceRail 하단 console에서 매크로 실행과 오류를 확인합니다.'},
        {type: 'Feat', text: '등록 장비와 매크로를 JSON으로 내보내거나 선택해 가져올 수 있습니다.'},
        {type: 'Fix', text: '장비 등록·수정에서 잘못된 입력을 해당 칸 아래 표시합니다.'},
        {type: 'Fix', text: '매크로 실행 결과는 필요한 행을 눌러 펼칠 수 있습니다.'},
      ],
    },
  },
  {
    version: '1.2.0',
    summary: 'DeviceRail 장비 상태와 SSH 작업',
    menus: {
      settings: [
        {type: 'Feat', text: 'WorkRail의 새 민트 글래스 아이콘을 창, 트레이, 시작 메뉴와 작업 표시줄에 적용했습니다. 처음 설치할 때는 사용자별 프로그램 폴더의 Workrail에 설치하며 기존 설치는 같은 위치에서 업데이트합니다.'},
      ],
      home: [
        {type: 'Feat', text: 'Home의 서버 상태 즐겨찾기에서 서버 다섯 대까지 SSH와 제품 서비스 상태를 확인합니다. 서버 이름을 눌러 상세를 열거나 하단의 DeviceRail 열기로 전체 목록을 엽니다.'},
      ],
      postrail: [
        {type: 'Fix', text: '앱 시작 후 PostRail을 먼저 열었을 때 추가·그룹·요청 메뉴가 화면 하단에 표시되던 문제를 수정했습니다.'},
        {type: 'Fix', text: 'PostRail에서 긴 요청과 응답을 각각 스크롤할 수 있습니다. 영역에 포인터를 올리거나 키보드로 포커스를 옮기면 손잡이가 나타납니다.'},
      ],
      devicerail: [
        {type: 'Feat', text: '장비 등록·수정에서 장비 이상 알림을 켤 수 있습니다. SSH나 제품 서비스가 두 번 연속 실패하면 Windows 알림으로 알려 줍니다.'},
        {type: 'Feat', text: 'DeviceRail에서 직접 등록한 장비의 SSH와 제품 서비스 상태를 각각 확인합니다. 제품 서비스는 HTTP(S) URL이나 TCP 포트로 검사합니다. 트레이에서도 30초마다 갱신합니다.'},
        {type: 'Feat', text: 'DeviceRail의 SSH 열기로 일치하는 TermRail 저장 서버 또는 임시 탭에 연결합니다. 임시 탭은 서버를 등록한 뒤 레이아웃에 저장할 수 있습니다.'},
        {type: 'Feat', text: '장비별 Linux 매크로는 실행 전에 대상과 명령을 확인합니다. 실행 후 종료 상태와 표준 출력·표준 오류를 확인할 수 있습니다.'},
        {type: 'Feat', text: '서버 목록에서 이름 왼쪽의 별로 즐겨찾기를 바꾸고 오른쪽에서 수정·삭제합니다. 알림을 켠 서버에는 이름 옆에 종이 표시됩니다. DeviceRail과 PostRail은 즐겨찾기에 같은 노란 별을 씁니다.'},
        {type: 'Feat', text: '서버 상세에서 SSH와 제품 서비스의 마지막 검사 시각을 각각 확인할 수 있습니다. 가장 최근 매크로의 성공·실패 결과가 자동으로 펼쳐집니다.'},
        {type: 'Fix', text: '장비 등록 중 창 바깥을 눌러도 작성하던 값이 유지됩니다.'},
        {type: 'Docs', text: 'DeviceRail에서 F1을 누르면 장비 등록, 검사 결과, TermRail 연결, 매크로 실행 도움말을 엽니다.'},
      ],
    },
  },
  {
    version: '1.1.0',
    summary: 'PostRail 요청 편집기와 Home 즐겨찾기 실행',
    menus: {
      home: [
        {type: 'Feat', text: 'Home 즐겨찾기에서 저장한 반복 POST의 횟수를 조절하고 마지막으로 처리한 회차의 응답을 PostRail에서 엽니다.'},
        {type: 'Fix', text: 'Home의 결과 표시를 정리했습니다.'},
      ],
      termrail: [
        {type: 'Fix', text: '터미널 분할선을 정리했습니다.'},
      ],
      postrail: [
        {type: 'Feat', text: '요청의 쿼리·경로·헤더와 POST 폼·파일을 편집하고, 환경별 로그인과 변수를 관리합니다.'},
        {type: 'Feat', text: '응답 본문을 직접 편집·검색·정렬·복사하고 원문으로 전환할 수 있습니다. 전송 오류는 주소 옆 느낌표와 console에서 확인합니다.'},
        {type: 'Fix', text: '쿼리·헤더는 빈 행에서 바로 입력하고, 응답 편집본과 원문은 선택한 상태로 구분합니다.'},
        {type: 'Fix', text: 'console에서 HTTP 오류 본문과 연결 오류를 확인할 수 있습니다. 요청 목록과 드롭다운을 줄였습니다.'},
      ],
    },
  },
  {
    version: '1.0.0',
    summary: 'WorkRail 통합 도구와 Node 버전 관리',
    menus: {
      settings: [
        {type: 'Feat', text: '앱 이름과 아이콘을 WorkRail로 바꾸고 Home·PlanRail·NodeRail·TermRail을 상단 메뉴로 연결합니다.'},
        {type: 'Feat', text: '24px 이상 앱 아이콘의 레일 심벌을 92%로 줄이고 16·20px에는 기존 소형 도안을 사용합니다.'},
        {type: 'Usage', text: '기존 일정·설정·공유 승인과 설치 식별자는 유지합니다. 내부 실행 파일과 데이터 경로에 Planrail 이름이 남을 수 있습니다.'},
      ],
      home: [
        {type: 'Feat', text: '홈에서 오늘의 일정, 간결한 PlanRail 상태 위젯과 내 PC의 Node 환경을 확인합니다.'},
      ],
      planrail: [
        {type: 'Feat', text: 'Planrail에서 작성하던 내용과 날짜·화면 상태는 메뉴를 바꿔도 유지됩니다.'},
        {type: 'Feat', text: '호스트와 멤버를 확인 후 전환합니다. 이전 호스트 자료는 별도 조회로 보존하며 공유와 업데이트 배포는 직접 다시 시작합니다.'},
        {type: 'Docs', text: '기존 일정 관리 도움말은 Planrail 메뉴에 계속 적용됩니다.'},
      ],
      noderail: [
        {type: 'Feat', text: 'Windows x64에서는 nvm의 버전 저장 폴더에 공식 Node ZIP을 설치합니다. WorkRail이 서명된 해시 목록과 ZIP 파일을 확인합니다. nvm 2.x의 첫 설치 후에도 사용 버튼으로 활성 버전을 직접 선택합니다.'},
        {type: 'Feat', text: '공식 Node 배포 표를 버전·분류·npm·상태로 정렬하고 설치 목록과 각각 스크롤합니다.'},
        {type: 'Feat', text: '확인된 공식 MSI Node 설치를 Windows 제거 화면으로 정리하고 nvm-windows 설치를 이어갑니다. 개발 실행에서는 독립 관리 창과 복구 바로가기를 제공합니다.'},
        {type: 'Docs', text: 'Node 설치·권한·충돌 안내를 화면에서 확인할 수 있습니다.'},
        {type: 'Usage', text: 'Node 버전 전환은 이후 실행되는 Node에 적용됩니다. 실행 중인 프로그램은 교체하지 않습니다. 필요한 작업에만 Windows 권한 확인이 표시됩니다.'},
      ],
      termrail: [
        {type: 'Feat', text: 'TermRail에서 SSH 서버에 연결하고 탭과 별도 창의 분할 배치를 저장할 수 있습니다.'},
        {type: 'Fix', text: 'TermRail 시작 파일로 인증하면 기본 터미널을 엽니다. 기존 등록 파일도 프롬프트가 돌아올 때마다 다음 줄을 입력합니다. 여러 줄에 걸친 Bash 구문이나 추가 질문은 터미널에서 직접 이어가세요.'},
        {type: 'Fix', text: '서버 수정 창의 입력 크기와 버튼 배치를 서버 추가 창과 통일했습니다.'},
      ],
    },
  },
  {
    version: '0.8.8',
    summary: '설정 탭과 개인 휴일·워킹데이',
    menus: {
      settings: [
        {type: 'Feat', text: '제목 표시줄에 설정 버튼을 추가하고 기본 설정·공유 설정 탭으로 나눴습니다. 업데이트 배포는 호스트의 기본 설정으로 이동했습니다.'},
        {type: 'Feat', text: 'npm run dev:member로 운영 데이터와 분리된 개발 멤버를 실행할 수 있습니다. 실제 업데이트 설치는 차단합니다.'},
        {type: 'Docs', text: '설정 진입과 트레이 안내를 포함해 전체 기능 도움말과 화면 이미지를 갱신했습니다.'},
        {type: 'Usage', text: '기존 공통 휴일과 개인 데이터는 유지합니다.'},
        {type: 'Usage', text: '도움말 최초 실행 지연의 성능 수정은 이번 버전에 포함하지 않습니다.'},
      ],
      planrail: [
        {type: 'Feat', text: '개인 전용·호스트·멤버 모두 개인 휴일을 별도로 저장합니다. 공통 휴일과 합산해 표시하며 개인 휴일은 다른 PC에 공유하지 않습니다.'},
        {type: 'Feat', text: '일정 편집에 총 기간과 휴일을 제외한 워킹데이를 표시합니다.'},
        {type: 'Fix', text: '반복 휴일과 호스트·멤버 선택의 붉은 활성 표시를 복구했습니다.'},
        {type: 'Fix', text: '프로젝트가 없을 때 일정 추가 안내를 경고 토스트로 표시합니다.'},
        {type: 'Fix', text: '날짜별 휴일의 삭제 버튼을 텍스트로 통일하고 공통·개인 출처를 구분했습니다.'},
        {type: 'Docs', text: '개인 휴일과 워킹데이 안내를 갱신했습니다.'},
        {type: 'Usage', text: '개인 휴일의 기본 반복 요일은 토·일이며 공통 휴일과 중복되는 날짜는 한 번만 제외합니다.'},
      ],
    },
  },
  {
    version: '0.8.7',
    summary: '휴일 기간 관리와 날짜 표시 개선',
    menus: {
      planrail: [
        {type: 'Feat', text: '시작일·종료일로 휴일을 한 기간으로 등록·수정·삭제합니다. 겹치는 기간은 기존 항목을 안내하고 저장하지 않습니다.'},
        {type: 'Fix', text: '휴일 입력을 한 줄로 정리하고 일정 날짜 선택기와 동일한 스타일을 적용했습니다. 공유 설정에서 월 선택 목록이 가려지거나 좁아지던 문제를 수정했습니다.'},
        {type: 'Fix', text: '간트 상단 날짜 눈금과 달력 날짜 칸에 삼각형으로 등록된 휴일을 표시하며 마우스 오버·키보드 포커스 때 이름을 보여줍니다. 반복 요일 문구는 제거했습니다.'},
        {type: 'Docs', text: '휴일 기간 관리와 구버전 멤버 호환 안내를 갱신했습니다.'},
        {type: 'Usage', text: '휴일 변경 알림과 일정 기간 계산은 기존과 같습니다. 구버전 멤버에는 기간을 날짜별로 전달합니다.'},
      ],
    },
  },
  {
    version: '0.8.6',
    summary: '멤버 버전 확인과 공통 휴일표',
    menus: {
      planrail: [
        {type: 'Feat', text: '호스트의 참여자 목록에서 멤버가 마지막으로 보고한 실행 버전을 확인합니다.'},
        {type: 'Feat', text: '공유 설정에서 날짜별 휴일과 반복 요일을 관리하고 승인된 모든 멤버의 간트·달력에 동기화합니다.'},
        {type: 'Feat', text: '멤버가 확인 코드를 확인하고 승인을 기다리면 호스트에게 Windows 알림을 보냅니다.'},
        {type: 'Docs', text: '공통 휴일표와 멤버 버전·연결 승인 요청 알림 사용법을 도움말에 추가했습니다.'},
        {type: 'Usage', text: '휴일 변경은 알림을 보내지 않으며 일정 기간·알림 날짜 계산을 바꾸지 않습니다. 공식 공휴일 자동 수집은 제공하지 않습니다.'},
        {type: 'Usage', text: '구버전의 프로젝트·일정 동기화는 유지됩니다. 새 휴일표와 버전 보고는 호스트·멤버 업데이트가 필요합니다.'},
      ],
    },
  },
  {
    version: '0.8.5',
    summary: '변경 전 확인과 버전별 릴리즈노트',
    menus: {
      settings: [
        {type: 'Feat', text: '제목 표시줄에서 버전별 릴리즈노트를 별도 창으로 볼 수 있습니다.'},
        {type: 'Fix', text: '도움말과 창 제어 버튼 사이에 구분선을 추가하고 앱 바깥 테두리를 제거했습니다.'},
        {type: 'Fix', text: 'Windows 작업표시줄 재실행 항목에 현재 앱 이름·아이콘을 명시합니다.'},
        {type: 'Docs', text: '도움말 최초 로딩의 구간별 진단 기록을 보강했습니다. 기존 사전 준비 시점은 유지합니다.'},
        {type: 'Usage', text: '도움말 최초 실행 지연은 원인 조사 중입니다. 이번 진단 추가를 성능 해결로 안내하지 않습니다.'},
        {type: 'Usage', text: 'Windows에 남은 이전 고정 항목의 아이콘은 별도 확인이 필요할 수 있습니다.'},
      ],
      planrail: [
        {type: 'Feat', text: '일정 추가·수정·삭제·드래그와 알림 설정 저장 전에 변경 내용을 확인합니다.'},
        {type: 'Feat', text: '프로젝트 목록에서 삭제할 때 하위 일정 수를 함께 확인합니다.'},
      ],
    },
  },
  {
    version: '0.8.4',
    summary: '편집 흐름과 전체 기능 도움말',
    menus: {
      settings: [
        {type: 'Feat', text: '주 창 제목 옆에 호스트·멤버 역할 배지를 표시합니다.'},
        {type: 'Feat', text: '저장하지 않은 입력은 닫기·전환·완전 종료 시 확인 없이 폐기합니다. UPDATE 설치도 미저장 입력만으로 대기하지 않습니다.'},
        {type: 'Perf', text: '주 화면 준비 후 도움말을 미리 준비하고, 닫은 창을 재사용해 반복 열기 비용을 줄였습니다.'},
        {type: 'Docs', text: '트레이 등 앱 전반의 기능을 설명하는 도움말을 추가했습니다.'},
        {type: 'Usage', text: '주 창 X는 입력을 유지한 채 트레이로 숨깁니다. 진행 중인 저장과 저장 결과 불명 상태는 별도로 보호합니다.'},
        {type: 'Usage', text: '도움말 최초 열기 성능은 PC 환경의 영향을 받으며 회사 PC에서 지연이 확인되어 추가 조사 중입니다.'},
      ],
      planrail: [
        {type: 'Fix', text: '간트 스크롤 조작 후 Space+드래그가 막히던 문제를 수정했습니다.'},
        {type: 'Fix', text: '저장하거나 변경을 버리라는 행동 안내를 4초 경고 토스트로 표시합니다.'},
        {type: 'Docs', text: '프로젝트·일정·간트·달력·알림 도움말을 추가했습니다.'},
      ],
    },
  },
  {
    version: '0.8.3',
    summary: '알림 제어와 연결된 멤버 확인',
    menus: {
      settings: [
        {type: 'Feat', text: '새 업데이트 발견 시 Windows 알림을 제공합니다.'},
        {type: 'Feat', text: '트레이에 이 PC의 전체 알림을 끄는 메뉴를 추가했습니다.'},
        {type: 'Fix', text: '트레이 최초 표시 시 Windows 자동 실행 체크 상태가 잘못 보이던 문제를 수정했습니다.'},
        {type: 'Usage', text: '멤버도 0.8.3 이상으로 업데이트해야 새 기능을 사용할 수 있습니다.'},
        {type: 'Usage', text: '전체 알림을 꺼도 동기화와 UPDATE 버튼은 계속 동작합니다.'},
      ],
      planrail: [
        {type: 'Feat', text: '호스트에서 연결된 멤버 수·연결 상태·마지막 접속 확인 시각을 표시합니다.'},
      ],
    },
  },
  {
    version: '0.8.2',
    summary: '호스트·멤버 오프라인 도움말',
    menus: {
      settings: [
        {type: 'Feat', text: '제목 표시줄의 물음표 버튼으로 별도 도움말 창을 엽니다.'},
        {type: 'Feat', text: '역할별 시작 화면·목차 검색·화면 이미지 확대와 이동을 제공합니다.'},
        {type: 'Docs', text: '업데이트 안내를 추가했습니다.'},
      ],
      planrail: [
        {type: 'Docs', text: '공유 시작·참여자 승인·동기화·알림·연결 문제 해결 안내를 추가했습니다.'},
      ],
    },
  },
  {
    version: '0.8.1',
    summary: 'Windows 자동 실행과 설치 동작 개선',
    menus: {
      settings: [
        {type: 'Feat', text: '설치 화면과 트레이 메뉴에서 현재 사용자 로그인 시 자동 실행을 선택할 수 있습니다.'},
        {type: 'Feat', text: '자동 실행은 트레이에서 시작하며 저장된 공유·알림 설정을 유지합니다.'},
        {type: 'Fix', text: 'UPDATE 버튼의 색상·테두리 스타일을 정리했습니다.'},
        {type: 'Fix', text: '수동 설치 시 실행 중인 앱을 종료하고 설치를 이어가는 절차를 추가했습니다.'},
        {type: 'Usage', text: '수동 설치는 미저장 입력을 폐기합니다. 0.8.0 설치본의 종료 방식과 이후 버전의 정상 종료 방식은 다릅니다.'},
      ],
      planrail: [
        {type: 'Fix', text: '삭제 버튼의 색상·테두리 스타일을 정리했습니다.'},
      ],
    },
  },
  {
    version: '0.8.0',
    summary: '호스트를 통한 사내 앱 업데이트',
    menus: {
      settings: [
        {type: 'Feat', text: '호스트가 업데이트 ZIP을 등록·검증한 뒤 승인된 멤버에게 배포할 수 있습니다.'},
        {type: 'Feat', text: '멤버의 UPDATE 버튼으로 다운로드·검증·설치·재실행을 진행합니다.'},
        {type: 'Feat', text: '다운로드 진행 안내·취소·재시도와 배포 중지/교체 처리를 제공합니다.'},
        {type: 'Usage', text: '호스트 앱은 수동 설치로 먼저 업데이트합니다. 멤버는 호스트와 같은 새 정식 버전을 받습니다.'},
      ],
    },
  },
]

export function validateReleaseNotes(notes:ReleaseNote[], menuOrder:readonly HelpSection[]):string[] {
  const errors:string[] = []
  const versions = new Set<string>()
  let previous:number[] | undefined
  for (const note of notes) {
    if (!/^\d+\.\d+\.\d+$/.test(note.version) || versions.has(note.version)) {
      errors.push(`Invalid or duplicate version ${note.version}`)
    }
    versions.add(note.version)
    const version = note.version.split('.').map(Number)
    if (previous) {
      const difference = version.findIndex((part,index)=>part!==previous![index])
      if (difference < 0 || version[difference] > previous[difference]) errors.push('Versions must be descending')
    }
    previous = version
    const groups = Object.entries(note.menus)
    if (!note.summary.trim() || !groups.length) errors.push(`Empty release ${note.version}`)
    const texts = new Set<string>()
    for (const [menu,items] of groups) {
      if (!menuOrder.some(id=>id===menu) || !items.length) errors.push(`Invalid menu in ${note.version}: ${menu}`)
      for (const item of items) {
        if (!Object.hasOwn(releaseTypes,item.type) || !item.text.trim() || texts.has(item.text)) {
          errors.push(`Invalid or duplicate item in ${note.version}: ${menu}`)
        }
        texts.add(item.text)
      }
    }
  }
  return errors
}
