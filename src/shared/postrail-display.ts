import {tr} from './locale'

export function postRailFileSelectionError(message:string) {
  return /^(?:binary|form-data \d+행): 파일을 다시 선택하세요\.$/.test(message)
}

/** Format WorkRail diagnostics after validation. Never pass response bodies, transport logs, or a user's request data here. */
export function postRailDiagnostic(message: string): string {
  const loginFailure = /^실행 전 로그인 실패 \(HTTP (\d{3})\)$/.exec(message)
  if (loginFailure) return tr('실행 전 로그인 실패 (HTTP {0})', loginFailure[1])
  for (const prefix of ['응답 ', '환경 토큰을 붙인 본 요청 ', '환경 인증 없이 전송한 본 요청 ']) {
    if (message.startsWith(prefix + 'HTTP ')) return tr(prefix) + postRailDiagnostic(message.slice(prefix.length))
  }
  for (const suffix of [' · 응답 본문 시간 초과', ' · 응답 본문 수신 중단', ' · 결과 확인 필요', ' · 캐시 폐기', ' · 본 요청 미전송']) {
    if (message.endsWith(suffix)) return postRailDiagnostic(message.slice(0, -suffix.length)) + tr(suffix)
  }
  const row = /^(form-data )?(\d+)행(: | · )(.+)$/s.exec(message)
  if (row) {
    return (row[1] ?? '') + tr('{0}행', row[2]) + row[3] + tr(row[4])
  }
  const variable = /^환경 관리에서 (URL|본문|헤더)에 사용한 변수 ‘(.*)’를 등록하세요\.$/s.exec(message)
  if (variable) return tr('환경 관리에서 {0}에 사용한 변수 ‘{1}’를 등록하세요.', tr(variable[1]), variable[2])
  const path = /^경로 값 (.*)을 입력하세요\.$/s.exec(message)
  if (path) return tr('경로 값 {0}을 입력하세요.', path[1])
  const missing = '환경 로그인에 필요한 항목 · '
  if (message.startsWith(missing)) return tr(missing) + message.slice(missing.length).split(', ').map(value => tr(value)).join(', ')
  return tr(message)
}
