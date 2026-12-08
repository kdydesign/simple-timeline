const messages: Record<string, readonly [string, string, string]> = {
  '{0} 설치': ['Install {0}', '{0} をインストール', '安装 {0}'],
  '{0} 사용': ['Use {0}', '{0} を使用', '使用 {0}'],
  '{0} {1} 설치': ['{0} {1} installed', '{0} {1} インストール済み', '已安装 {0} {1}'],
  '{0} 확인됨': ['{0} detected', '{0} を検出', '已检测到 {0}'],
  '{0} 설치 필요': ['{0} installation required', '{0} のインストールが必要です', '需要安装 {0}'],
  '{0} 상태 확인 필요': ['Check {0} status', '{0} の状態を確認してください', '请检查 {0} 状态'],
  '{0} 검사 중…': ['Checking {0}…', '{0} を確認中…', '正在检查 {0}…'],
  '{0} 최신 릴리스를 기본 브라우저에서 열기': ['Open the latest {0} release in your browser', 'ブラウザーで {0} の最新リリースを開く', '在浏览器中打开 {0} 最新发行版'],
  '{0} 정렬': ['Sort by {0}', '{0} で並べ替え', '按{0}排序'],
  '{0} 전환에 필요한 공식 elevate.cmd 및 elevate.vbs를 확인해 주세요.': ['Check the official elevate.cmd and elevate.vbs files required to switch versions with {0}.', '{0} でのバージョン切り替えに必要な公式の elevate.cmd と elevate.vbs を確認してください。', '请检查使用 {0} 切换版本所需的官方 elevate.cmd 和 elevate.vbs 文件。'],
  'Windows 정책 또는 컴퓨터 기본 설정이 {0} 값을 관리하므로 기본 버전을 전환할 수 없습니다.': ['Windows policy or machine settings control {0}, so the default version cannot be changed.', 'Windows ポリシーまたはコンピューターの設定で {0} が管理されているため、既定のバージョンを変更できません。', 'Windows 策略或计算机设置正在管理 {0}，因此无法更改默认版本。'],
  'Node 관리는 Apple Silicon Mac과 Windows x64에서 사용할 수 있습니다.': [
    'Node management is available on Apple Silicon Macs and Windows x64.', 'Node 管理は Apple Silicon Mac と Windows x64 で利用できます。', 'Apple 芯片 Mac 和 Windows x64 支持 Node 管理。'],
  'Mac 기본 버전 변경 중': ['Changing the Mac default version', 'Mac のデフォルトバージョンを変更中', '正在更改 Mac 默认版本'],
  'Node 관리자 설치 필요': ['Node version manager required', 'Node バージョン管理ツールが必要です', '需要安装 Node 版本管理器'],
  '이 Mac에서 사용할 Node 관리자를 선택하세요. 다음 실행에도 같은 관리자를 사용합니다.': [
    'Choose the Node version manager for this Mac. WorkRail will remember your choice.', 'この Mac で使用する Node バージョン管理ツールを選択してください。次回の起動時も同じツールを使用します。', '请选择此 Mac 使用的 Node 版本管理器。WorkRail 将记住您的选择。'],
  '사용을 누르면 새 터미널의 기본 Node 버전이 바뀝니다. 프로젝트의 .nvmrc와 .node-version은 유지됩니다.': [
    'Use changes the default Node version for new terminals. Project .nvmrc and .node-version files are preserved.', '「使用」で新しいターミナルのデフォルト Node バージョンを変更します。プロジェクトの .nvmrc と .node-version は保持されます。', '点击“使用”可更改新终端的默认 Node 版本。项目中的 .nvmrc 和 .node-version 文件会保留。'],
  '공식 안내에 따라 nvm을 설치하고 새 터미널에서 nvm을 확인한 뒤 환경을 다시 검사하세요.': [
    'Install nvm using the official guide. Check that nvm works in a new terminal, then check the environment again.', '公式ガイドに従って nvm をインストールし、新しいターミナルで nvm が動作することを確認してから環境を再検査してください。', '请按照官方指南安装 nvm，在新终端中确认 nvm 可用后重新检查环境。'],
  'nvm 설치 안내': ['nvm installation guide', 'nvm インストールガイド', 'nvm 安装指南'],
  'NodeRail에서 nvm 설치 안내를 확인하세요.': ['Open NodeRail for the nvm installation guide.', 'NodeRail で nvm インストールガイドを確認してください。', '请在 NodeRail 查看 nvm 安装指南。'],
  '프로젝트의 .nvmrc와 .node-version은 유지됩니다.': ['Project .nvmrc and .node-version files are preserved.', 'プロジェクトの .nvmrc と .node-version は保持されます。', '项目中的 .nvmrc 和 .node-version 文件会保留。'],
  '새 터미널에서 선택한 Node를 확인하지 못했습니다. 셸 시작 설정에서 선택한 관리자를 초기화한 뒤 다시 확인하세요.': [
    'The new terminal did not use the selected Node installation. Initialize the selected manager in your shell startup file and check again.', '新しいターミナルで選択した Node を確認できませんでした。シェルの起動設定で選択した管理ツールを初期化し、再度確認してください。', '未能在新终端中确认所选的 Node。请在 shell 启动配置中初始化所选管理器后再次检查。'],
  'nodenv로 설치하려면 node-build 플러그인을 설치하세요.': ['Install the node-build plugin to install Node with nodenv.', 'nodenv で Node をインストールするには node-build プラグインをインストールしてください。', '要使用 nodenv 安装 Node，请先安装 node-build 插件。'],
  'Mac의 Node 관리자를 읽을 수 없습니다. 셸 시작 설정과 관리자 경로를 확인하세요.': [
    'Could not read the Node manager on this Mac. Check your shell startup settings and the path to the manager.', 'Mac の Node 管理ツールを読み取れません。シェルの起動設定と管理ツールのパスを確認してください。', '无法读取此 Mac 上的 Node 管理器。请检查 shell 启动配置和管理器路径。'],
  'Node 작업이 시간 제한을 넘어 중지되었습니다. 설치 상태를 확인하고 다시 시도하세요.': [
    'The Node operation timed out and was stopped. Check the installation and try again.', 'Node の操作が制限時間を超えたため停止しました。インストール状態を確認し、再試行してください。', 'Node 操作超时并已停止。请检查安装状态后重试。'],
  'Mac에서 Node 작업을 완료하지 못했습니다. 관리자 설정, 네트워크 연결과 폴더 권한을 확인하세요.': [
    'The Node operation failed on this Mac. Check the manager settings, network connection, and folder permissions.', 'Mac で Node の操作を完了できませんでした。管理ツールの設定、ネットワーク接続、フォルダの権限を確認してください。', '未能在此 Mac 上完成 Node 操作。请检查管理器设置、网络连接和文件夹权限。'],
  '선택한 Mac 관리자에 이 Node 버전이 설치되어 있지 않습니다.': ['This Node version is not installed with the selected Mac manager.', '選択した Mac の管理ツールにこの Node バージョンがインストールされていません。', '所选 Mac 管理器中未安装此 Node 版本。'],
  'Apple Silicon용 공식 배포 목록에서 이 버전을 찾을 수 없습니다.': ['This version is unavailable in the official Apple Silicon release list.', 'Apple Silicon 向けの公式配布一覧にこのバージョンはありません。', '在 Apple 芯片的官方发行列表中找不到此版本。'],
}
export default messages
