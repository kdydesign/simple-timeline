import {existsSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {isLocalePreference, resolveSystemLocale, type LocalePreference, type LocaleState} from '../shared/locale-preference'

export const localeFilename = 'display-language.json'
export function readLocalePreference(profile: string, languages: readonly string[]): LocaleState {
  let preference: LocalePreference = existsSync(join(profile, 'data', 'timeline.sqlite3')) ? 'ko' : 'system'
  try {
    const value: unknown = JSON.parse(readFileSync(join(profile, localeFilename), 'utf8'))
    if (isLocalePreference(value)) preference = value
  } catch { /* A preference file may not exist yet. */ }
  return {preference, locale: preference === 'system' ? resolveSystemLocale(languages) : preference}
}

/** Open before SQLite initializes, so a newly-created database never looks like an upgrade. */
export function openLocalePreference(profile: string, languages: readonly string[]) {
  const file = join(profile, localeFilename)
  const system = resolveSystemLocale(languages)
  let {preference} = readLocalePreference(profile, languages)
  function read(): LocaleState { return {preference, locale: preference === 'system' ? system : preference} }
  function save(value: LocalePreference): LocaleState {
    if (!isLocalePreference(value)) throw new RangeError('Invalid language preference')
    const temp = file + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify(value) + '\n', {mode: 0o600, flag: 'wx', flush: true})
      renameSync(temp, file)
    } finally { rmSync(temp, {force: true}) }
    preference = value
    return read()
  }
  if (!existsSync(file)) {
    try { save(preference) } catch { /* A read-only profile can still show the app; explicit saves report failure. */ }
  }
  return {read, save}
}
