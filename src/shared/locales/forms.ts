export default {
  '# workrail-user: <아이디>\n# workrail-password: <비밀번호>\n키워드1\nsleep 2\n키워드2': [
    '# workrail-user: <username>\n# workrail-password: <password>\npwd\nsleep 2\nls',
    '# workrail-user: <ユーザー名>\n# workrail-password: <パスワード>\npwd\nsleep 2\nls',
    '# workrail-user: <用户名>\n# workrail-password: <密码>\npwd\nsleep 2\nls',
  ],
  '실패 {0}건': ['Failed: {0}', '失敗 {0} 件', '失败 {0} 次'],
  '결과 확인 필요 {0}건': ['Needs review: {0}', '要確認 {0} 件', '需确认 {0} 次'],
  '미전송 {0}건': ['Not sent: {0}', '未送信 {0} 件', '未发送 {0} 次'],
  '실행 전 로그인 실패 (HTTP {0})': ['Pre-request sign-in failed (HTTP {0})', '送信前のログインに失敗しました (HTTP {0})', '请求前登录失败 (HTTP {0})'],
  "{0}행": [
    "Row {0}",
    "{0} 行目",
    "第 {0} 行"
  ],
  "환경 관리에서 {0}에 사용한 변수 ‘{1}’를 등록하세요.": [
    "Define “{1}” in environment settings to use it in {0}.",
    "{0} で使う変数「{1}」を環境管理で登録してください。",
    "请在环境管理中注册 {0} 使用的变量“{1}”。"
  ],
  "경로 값 {0}을 입력하세요.": [
    "Enter a value for path parameter {0}.",
    "パスパラメーター {0} の値を入力してください。",
    "请输入路径参数 {0} 的值。"
  ],
  "총 기간: {0}일,": [
    "Duration: {0} days,",
    "期間：{0} 日、",
    "总时长：{0} 天，"
  ],
  "워킹데이: {0}일": [
    "Working days: {0}",
    "稼働日数：{0} 日",
    "工作日：{0} 天"
  ],
  "{0}회차": [
    "Run {0}",
    "{0} 回目",
    "第 {0} 轮"
  ]
} satisfies Record<string, readonly [string, string, string]>
