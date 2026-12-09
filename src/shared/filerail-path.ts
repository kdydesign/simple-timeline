import {tr} from './locale'

/** A folder address can be resolved without a current directory or drive. */
export function fileRailPathError(value: string, windows: boolean): string {
  if (value.length > 32767) return tr("폴더 경로는 32767자 이내로 입력하세요.")
  if (!windows) {
    if (value.includes('\0')) return tr("폴더 경로에서 널 문자를 제거하세요.")
    return value.startsWith('/') ? '' : tr("/로 시작하는 폴더의 절대 경로를 입력하세요.")
  }
  const path = value.replaceAll('/', '\\')
  const drive = /^[a-z]:\\/i.test(path)
  if (!drive && !/^\\\\(?![?.]\\)[^\\]+\\[^\\]+/.test(path)) {
    return tr("드라이브 문자 또는 공유 폴더로 시작하는 절대 경로를 입력하세요.")
  }
  const names = path.slice(drive ? 3 : 2).split('\\')
  if (names.some(name => /[<>:"|?*\x00-\x1f]/u.test(name))) {
    return tr('Windows 폴더 이름에서 < > : " | ? * 또는 제어 문자를 제거하세요.')
  }
  // Server and share names identify a UNC root. Device names are reserved in the directories below it.
  const directories = drive ? names : names.slice(2)
  if (directories.some(name => name !== '.' && name !== '..' && /[. ]$/.test(name))) {
    return tr("Windows 폴더 이름 끝의 점이나 공백을 제거하세요.")
  }
  if (directories.some(name => /^(?:aux|con|conin\$|conout\$|nul|prn|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/iu.test(name))) {
    return tr("Windows 예약어를 폴더 이름으로 사용할 수 없습니다.")
  }
  return ''
}
