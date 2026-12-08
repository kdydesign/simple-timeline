import {useSyncExternalStore} from 'react'
import {setLocale} from '../../shared/locale'
import type {LocaleState} from '../../shared/locale-preference'

let state: LocaleState = {preference: 'ko', locale: 'ko'}
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function useLocale() { return useSyncExternalStore(subscribe, () => state) }

export function applyLocale(next: LocaleState) {
  setLocale(next.locale)
  document.documentElement.lang = next.locale
  if (state.preference === next.preference && state.locale === next.locale) return
  state = next
  for (const listener of listeners) listener()
}

/** The same React root is rendered again on change to preserve edits, sessions and focus. */
export async function startLocalizedWindow(render: () => void) {
  const api = window.workrailLocale ?? window.workrailLocaleReader
  if (api) {
    let notified = false
    api.onChange(next => { notified = true; applyLocale(next) })
    try {
      const initial = await api.read()
      if (!notified) applyLocale(initial)
    } catch { /* Show an operable window even if IPC is unavailable. */ }
  }
  subscribe(render)
  render()
}
