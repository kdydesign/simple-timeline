import {tr} from './locale'
export function deviceServiceUrlError(value: string): string {
  const parsed = URL.parse(value.trim())
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    return tr("제품 서비스에는 로그인 정보가 없는 HTTP(S) 주소를 입력하세요.")
  }
  return ''
}
