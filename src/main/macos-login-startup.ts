import { tr } from '../shared/locale'
import type { App } from 'electron'
import type { LoginStartupState } from './login-startup'

export function macLoginStartup(app: Pick<App, 'isPackaged' | 'getLoginItemSettings' | 'setLoginItemSettings'>) {
  async function read(): Promise<LoginStartupState> {
    const { status } = app.getLoginItemSettings()
    const enabled = status === 'enabled'
    const disabled = status === 'requires-approval'
    return { supported: app.isPackaged, enabled, selected: enabled || disabled, registered: enabled || disabled, disabled }
  }
  return { read, async set(enabled: boolean) {
    if (!app.isPackaged) return { state: await read() }
    app.setLoginItemSettings({ openAtLogin: enabled })
    const state = await read()
    if (state.enabled !== enabled || (!enabled && state.registered)) {
      return { state, error: tr('시스템 설정의 로그인 항목에서 WorkRail을 허용해 주세요.') }
    }
    return { state }
  } }
}
