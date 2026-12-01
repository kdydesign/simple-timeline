import type { HelpArticle } from './help-content'

export const nodeArticles: HelpArticle[] = [
  {
    id: 'node-management', menu: 'noderail', section: '기본 사용법', title: 'Node 버전 설치와 전환',
    intro: 'NodeRail에서 관리할 환경을 선택하고 해당 환경에 설치한 Node 버전을 전환합니다. Home과 NodeRail은 같은 환경을 사용합니다.',
    steps: [
      {title:'관리할 환경을 선택합니다',text:'환경이 하나면 자동으로 선택합니다. 여러 개면 마지막으로 사용한 환경을 복원하고, 처음에는 직접 선택합니다. Home과 NodeRail에서 같은 대상을 사용하며 환경 변경 버튼으로 바꿀 수 있습니다. 종료된 WSL 배포판은 환경 시작 버튼을 누른 뒤 내부 Node 설정을 조회합니다. 환경 다시 검사 중에는 버전 패널 상단에 진행선이 표시됩니다. 제목 옆의 최신 릴리스로 선택한 관리자의 공식 다운로드 페이지를 열 수 있습니다.'},
      {title:'설치할 버전과 사용할 버전을 구별합니다',text:'공식 배포 목록의 LTS 필터로 장기 지원 계열을 찾은 뒤 원하는 버전 옆 설치를 누릅니다. 설치한 버전 옆 파란 양방향 화살표의 사용을 누르면 그 버전으로 전환합니다. 녹색 체크와 사용 중은 현재 버전을 표시합니다. 작업을 실행할 수 없으면 버튼 옆 안내나 툴팁에서 이유를 확인하세요.'},
      {title:'전환 결과를 확인합니다',text:'설치된 버전에서 사용할 버전을 찾아 사용을 누르세요. 완료 후 상단의 현재 사용 버전 또는 기본 버전과 목록의 사용 중 표시를 확인합니다. 이미 실행 중인 Node 프로세스에는 적용되지 않습니다. 작업 결과가 불확실하면 환경 다시 검사를 누르세요.'},
    ], related: ['node-environments', 'node-catalog', 'node-operation-log', 'workrail-home'],
  },
  {
    id: 'node-catalog', menu: 'noderail', section: '기본 사용법', title: '공식 배포 목록에서 버전 찾기',
    intro: 'NodeRail에서 환경을 고르면 공식 배포 목록에 Node 버전, 분류, 함께 배포하는 npm 버전, 선택한 환경의 설치 상태가 표시됩니다.',
    steps: [
      {title: '버전이나 LTS 코드명으로 찾습니다', text: '버전 검색에 22 또는 Krypton처럼 버전 번호 일부나 코드명을 입력합니다. 전체·LTS·설치됨 필터로 범위를 좁힙니다. 분류의 LTS는 장기 지원 계열, 비 LTS는 장기 지원 계열에 속하지 않는 배포입니다. 코드명은 계열을 나타내며 현재 지원 종료 여부를 뜻하지 않습니다.'},
      {title: '상태와 작업을 고릅니다', text: '상태 아이콘 위에 마우스를 올리거나 키보드로 초점을 옮겨 보세요. 미설치 행에는 설치, 설치됨 행에는 사용이 나타납니다. 사용 중은 이미 선택된 버전입니다. 확인 불가이면 다시 확인으로 설치 상태를 조회하세요.'},
      {title: '보이지 않는 버전을 찾습니다', text: '필터와 검색어를 확인하고 버전 더 보기로 다음 30개를 표시하세요. 열 제목을 누르면 정렬 순서가 바뀝니다. 마지막으로 조회한 목록이라는 안내가 보이면 공식 배포 목록 새로고침을 누르세요. 환경 다시 검사는 PC의 관리자와 설치 상태를 조회하는 버튼입니다.'},
    ], related: ['node-install','node-management','node-environments'],
  },
  {
    id: 'node-environments', menu: 'noderail', section: '기본 사용법', title: 'Windows nvm과 WSL2 nodenv 환경 확인하기',
    intro: 'NodeRail에서 환경 선택(이미 선택했다면 환경 변경)을 열어 Windows 또는 관리하려는 WSL2 배포판을 고릅니다. 종료된 배포판은 환경 시작을 눌러야 확인할 수 있습니다.',
    steps: [
      {title:'기존 Windows nvm을 확인합니다',text:'WorkRail은 nvm 실행 파일과 설정된 버전 저장 폴더를 확인합니다. 조회·설치·사용 중 제한된 기능이 있으면 환경 상태에서 이유를 확인하세요. nvm 2.x에 설치한 Node가 없어도 저장 폴더에 쓸 수 있으면 첫 버전을 설치할 수 있습니다. 현재 버전은 사용을 눌러 선택합니다.'},
      {title:'Windows에 nvm이 없는 경우',text:'별도의 공식 nvm-windows 1.2.2 설치 지원을 사용할 수 있습니다. 최초 설치로 PATH가 바뀌면 터미널을 다시 여세요. 다운로드가 실패하면 공식 nvm-windows 릴리스에서 수동 설치한 뒤 환경을 다시 확인하세요. 기존 Node와 충돌하는 경우 공식 MSI 대상을 확인했을 때 Windows 표준 화면에서 제거할 수 있습니다. 전역 도구·설정은 직접 백업하고, 개발 실행에서는 WorkRail Node 환경 복구 창에서 계속합니다.'},
      {title:'WSL의 nodenv와 빌드 도구를 준비합니다',text:'배포판의 기본 사용자로 공식 nodenv와 node-build 안내(github.com/nodenv/nodenv, github.com/nodenv/node-build)를 따라 설치하고 셸 초기화를 확인하세요. WorkRail은 도구를 자동 설치하지 않습니다. node-build가 없어도 지원되는 조회·전환은 사용할 수 있습니다. 필요한 경우 Node를 소스에서 빌드하며 시간과 디스크 공간, 배포판의 컴파일 도구가 필요합니다.'},
    ], related: ['node-management', 'node-install', 'node-operation-log'],
  },
  {
    id: 'node-install', menu: 'noderail', section: '기본 사용법', title: '공식 버전 설치와 프록시 설정 확인하기',
    intro: 'NodeRail에서 대상 환경과 설치 권한을 확인한 뒤 공식 배포 목록에서 미설치 버전을 선택합니다. 다운로드에는 공식 서버에 연결할 수 있는 네트워크가 필요합니다.',
    steps: [
      {title:'Windows에서 ZIP으로 설치합니다',text:'설치할 버전을 선택하면 WorkRail이 nodejs.org에서 Windows x64용 Node ZIP을 받습니다. 서명된 해시 목록과 ZIP의 SHA-256을 확인한 뒤 nvm에 설정된 버전 폴더에 압축을 풀고 설치 목록을 확인합니다. 설치 후 사용을 누르면 해당 버전으로 전환합니다. 오류가 발생하면 환경 다시 검사로 실제 설치 목록과 작업 상태를 확인하세요.'},
      {title:'사내 프록시로 설치합니다',text:'Windows nvm에 설정한 사용자명·비밀번호 없는 HTTP(S) 주소·포트 프록시를 사용할 수 있습니다. ZIP은 nvm의 개인 미러 설정과 관계없이 공식 Node 배포 서버에서 받습니다. 조직 정책이 공식 서버를 통한 설치를 제한하면 환경 안내를 확인하세요. WSL은 선택한 배포판 기본 사용자의 로그인 환경에 내보낸 프록시와 NO_PROXY 예외를 따릅니다. 공식 배포 목록 조회는 WorkRail의 네트워크 연결을 사용합니다.'},
      {title:'공식 목록에서 설치하고 사용합니다',text:'설치와 사용은 별개입니다. LTS는 장기 지원 계열로 Krypton처럼 계열 코드명이 있으며 코드명만으로 현재 지원 여부를 판단할 수 없습니다. 공식 목록에 있어도 환경의 아키텍처와 도구의 지원 여부에 따라 설치가 제한될 수 있습니다. WSL에서 사용을 누르면 기본 사용자의 nodenv 기본 버전이 바뀝니다. 프로젝트의 .node-version과 셸의 NODENV_VERSION이 기본값보다 우선합니다. 실행 중인 Node 프로세스는 그대로 유지됩니다.'},
      {title:'작업 취소와 상태를 확인합니다',text:'설치·사용 단계는 두 목록 위의 작업 레이어에 표시됩니다. 작업 중에는 환경 변경, 앱 종료와 업데이트 설치를 기다립니다. WSL 작업의 종료 여부가 불명확하면 해당 배포판이 종료된 상태임을 다시 확인할 때까지 잠금이 유지됩니다. 로그를 보존하고 작업을 확인한 뒤 필요한 경우 배포판을 직접 종료하세요. WorkRail은 배포판을 자동 종료하지 않습니다. 중단된 작업 뒤 nodenv rehash에서 잠금 오류가 나오면 실제 로그와 공식 nodenv 복구 방법을 확인하세요.'},
    ], related: ['node-catalog', 'node-operation-log', 'home-node'],
  },
 {id:'node-operation-log',menu:'noderail',section:'문제 해결',title:'작업 로그와 실패 진단',image:{file:'node-log.png',alt:'Node 설치 실패 요약, 단계별 이력과 오른쪽의 진단 복사·닫기 버튼',caption:'Windows nvm 버전 폴더에 쓰기 권한이 없을 때의 예시',points:[{step:1,x:91,y:21},{step:2,x:97,y:39}]},intro:'Node 설치나 전환이 실패하면 해당 환경의 작업 로그가 열립니다. 경고의 요약을 읽은 뒤 아래 이력에서 실패 단계와 오류 코드를 확인하세요.',steps:[
  {title:'진단 이력을 확인합니다',text:'작업 로그의 진단 복사로 표시된 이력을 복사합니다. 복사 안내에 Ctrl+C가 나오면 선택된 이력을 Ctrl+C로 복사하세요. WSL 작업은 표시된 로그 경로도 확인할 수 있습니다.'},
  {title:'로그를 닫거나 다시 엽니다',text:'경고 오른쪽 ×를 누르면 현재 환경의 로그를 접습니다. 작업 로그 보기로 다시 열어 이전 이력을 확인할 수 있습니다. 메뉴를 옮기거나 환경을 다시 검사해도 접은 상태가 유지됩니다. 다른 작업이 실패하면 같은 오류 코드여도 새 실패 내용이 열립니다.'},
  {title:'작업 진행과 취소를 확인합니다',text:'설치나 전환이 진행 중이면 작업 화면에서 단계를 확인하세요. 로그를 닫아도 작업은 계속됩니다. 진행 중인 작업을 중단하려면 취소가 제공되는 단계에서 작업 취소를 누르세요.'},
 ],related:['node-management','node-environments','workrail-home']},
]
