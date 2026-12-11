import {normalizeCaptureShortcut, type CaptureAction, type CaptureSettings, type CaptureSettingsPatch, type ShortcutError} from '../../shared/area-capture'

const actions = ['record', 'screenshot'] as const
interface Registry {
  register(key: string, callback: () => void): boolean
  unregister(key: string): void
}
export class CaptureShortcuts {
  readonly registrationErrors: Partial<Record<CaptureAction, ShortcutError>> = {}
  private draftErrors: Partial<Record<CaptureAction, ShortcutError>> = {}
  get errors() { return {...this.registrationErrors, ...this.draftErrors} }
  private readonly bindings = new Map<string, CaptureAction>()
  private editing = false
  constructor(private registry: Registry, private invoke: (action: CaptureAction) => void) {}

  private bind(key: string, action: CaptureAction) {
    if (!this.bindings.has(key)) {
      try {
        if (!this.registry.register(key, () => {
          const current = this.bindings.get(key)
          if (current && !this.editing) this.invoke(current)
        })) return false
      } catch { return false }
    }
    this.bindings.set(key, action)
    return true
  }
  private unbind(key: string) {
    this.registry.unregister(key)
    this.bindings.delete(key)
  }
  dispose() { for (const key of this.bindings.keys()) this.unbind(key) }
  restore(settings: CaptureSettings) {
    for (const action of actions) {
      if (this.bind(settings[`${action}Shortcut`], action)) delete this.registrationErrors[action]
      else this.registrationErrors[action] = 'unavailable'
    }
  }
  edit(editing: boolean, settings: CaptureSettings) {
    if (this.editing === editing) return
    this.editing = editing
    if (editing) this.dispose()
    else this.restore(settings)
  }

  apply(current: CaptureSettings, next: CaptureSettings, persist: (value: CaptureSettings) => void, patch?: CaptureSettingsPatch): boolean {
    const changed = actions.filter(action => {
      const key = `${action}Shortcut` as const
      return current[key] !== next[key] || (this.errors[action] && patch && Object.hasOwn(patch, key))
    })
    this.draftErrors = {}
    if (changed.length === 0) { persist(next); return true }
    for (const action of changed) {
      const normalized = normalizeCaptureShortcut(next[`${action}Shortcut`])
      if (!normalized) { this.draftErrors[action] = 'invalid'; return false }
      next[`${action}Shortcut`] = normalized
    }
    if (next.recordShortcut === next.screenshotShortcut) {
      for (const action of changed) this.draftErrors[action] = 'duplicate'
      return false
    }

    // Acquire the new keys while their previous registrations are still ours.
    const previous = new Map(this.bindings)
    let committed = false
    try {
      for (const action of changed) {
        if (!this.bind(next[`${action}Shortcut`], action)) {
          this.draftErrors[action] = 'unavailable'
          return false
        }
      }
      persist(next)
      committed = true
      for (const action of changed) delete this.registrationErrors[action]
      for (const key of this.bindings.keys())
        if (key !== next.recordShortcut && key !== next.screenshotShortcut) this.unbind(key)
      return true
    } finally {
      if (!committed) {
        for (const key of this.bindings.keys()) {
          const old = previous.get(key)
          if (old) this.bindings.set(key, old)
          else this.unbind(key)
        }
      }
      if (this.editing) this.dispose()
    }
  }
}
