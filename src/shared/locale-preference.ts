export const localeNames = {en: 'English', ko: '한국어', 'zh-CN': '简体中文', ja: '日本語'} as const
export type AppLocale = keyof typeof localeNames
export type LocalePreference = AppLocale | 'system'
export interface LocaleState { preference: LocalePreference; locale: AppLocale }
export interface LocaleReader {
  read(): Promise<LocaleState>
  onChange(listener: (state: LocaleState) => void): () => void
}
export interface LocaleApi extends LocaleReader {
  save(preference: LocalePreference): Promise<LocaleState>
}
export const localeChannel = 'workrail:locale'
export const localeChanged = 'workrail:locale-changed'

export function isLocalePreference(value: unknown): value is LocalePreference {
  return typeof value === 'string' && (value === 'system' || Object.hasOwn(localeNames, value))
}

export function resolveSystemLocale(languages: readonly string[]): AppLocale {
  for (const name of languages) {
    try {
      const locale = new Intl.Locale(name.replaceAll('_', '-'))
      if (locale.language === 'zh') {
        if (locale.maximize().script === 'Hans') return 'zh-CN'
      } else if (locale.language === 'en' || locale.language === 'ja' || locale.language === 'ko') {
        return locale.language
      }
    } catch { /* Skip invalid OS preference entries. */ }
  }
  return 'en'
}
