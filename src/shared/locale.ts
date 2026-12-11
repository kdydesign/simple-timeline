import type {AppLocale} from './locale-preference'
import areaCapture from './locales/area-capture'
import workspaceTools from './locales/workspace-tools'
import postRailSecurity from './locales/postrail-security'
import language from './locales/language'
import secondary from './locales/secondary'
import nodeMac from './locales/node-mac'
import layout from './locales/layout'
import notices from './locales/notices'
import common from './locales/interface'
import forms from './locales/forms'
import fileRail from './locales/filerail'
import fileRailAddress from './locales/filerail-address'
import fileRailService from './locales/filerail-service'

type Catalog = Readonly<Record<string, readonly [string, string, string]>>
const catalogs: Catalog[] = [language, secondary, nodeMac, notices, layout, forms, common, fileRail, fileRailService, fileRailAddress, postRailSecurity, workspaceTools, areaCapture]
const positions = {en: 0, ja: 1, 'zh-CN': 2} as const
let locale: AppLocale = 'ko'

export function getLocale(): AppLocale { return locale }
export function setLocale(next: AppLocale) { locale = next }

/** Call only for application-authored message templates. Arguments are displayed verbatim. */
export function tr(source: string, ...values: unknown[]): string {
  let message = source
  if (locale !== 'ko') {
    for (const catalog of catalogs) {
      if (Object.hasOwn(catalog, source)) {
        message = catalog[source][positions[locale]]
        break
      }
    }
  }
  return values.length ? message.replace(/\{(\d+)\}/g, (token, i) => i < values.length ? String(values[i]) : token) : message
}

const formats = new Map<string, Intl.DateTimeFormat>()
export function formatLocaleDate(value: Date | number, options?: Intl.DateTimeFormatOptions) {
  const key = locale + JSON.stringify(options)
  let format = formats.get(key)
  if (!format) { format = new Intl.DateTimeFormat(locale, options); formats.set(key, format) }
  return format.format(value)
}

/** Use a known UTC Sunday to format calendar weekday numbers without displacing business dates. */
export function weekdayLabel(day: number, width: 'short' | 'long' = 'short') {
  return formatLocaleDate(Date.UTC(2023, 0, 1 + day), {weekday: width, timeZone: 'UTC'})
}
export function monthLabel(month: number) {
  return formatLocaleDate(Date.UTC(2023, month - 1), {month: 'long', timeZone: 'UTC'})
}

/** Format a time-zone-free business date without changing the date used for editing or storage. */
export function formatBusinessDate(date: string, monthOnly = false) {
  if (getLocale() === 'ko') return monthOnly ? date.slice(0,7) : date
  const value = new Date(date + 'T00:00:00Z')
  return formatLocaleDate(value, monthOnly
    ? {year:'numeric', month:'long', timeZone:'UTC'}
    : {year:'numeric', month:'short', day:'numeric', timeZone:'UTC'})
}
