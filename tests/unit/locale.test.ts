import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {afterEach, beforeEach, expect, it} from 'vitest'
import {resolveSystemLocale} from '../../src/shared/locale-preference'
import {openLocalePreference} from '../../src/main/locale-preference'

import {PostRailConsole} from '../../src/main/postrail/console'
import {postRailDiagnostic} from '../../src/shared/postrail-display'

let profile: string
beforeEach(() => { profile = mkdtempSync(join(tmpdir(), 'workrail-locale-')) })
afterEach(() => rmSync(profile, {recursive: true, force: true}))

it('uses the first supported OS language and falls back to English', () => {
  expect(resolveSystemLocale(['fr', 'ja-JP', 'ko-KR'])).toBe('ja')
  expect(resolveSystemLocale(['zh-TW', 'zh-Hans-SG'])).toBe('zh-CN')
  expect(resolveSystemLocale(['zh-Hant-HK', 'de'])).toBe('en')
})
it('fresh profiles follow the system across restarts and keep explicit preferences', () => {
  const open = (languages: string[]) => openLocalePreference(profile, languages)
  expect(open(['ja']).read()).toEqual({preference: 'system', locale: 'ja'})
  mkdirSync(join(profile, 'data'))
  writeFileSync(join(profile, 'data', 'timeline.sqlite3'), '')
  expect(open(['en']).read()).toEqual({preference: 'system', locale: 'en'})
  open(['en']).save('zh-CN')
  expect(open(['ja']).read()).toEqual({preference: 'zh-CN', locale: 'zh-CN'})
})
it('migrates an existing profile once, then honors switching back to system', () => {
  mkdirSync(join(profile, 'data'))
  writeFileSync(join(profile, 'data', 'timeline.sqlite3'), '')
  const store = openLocalePreference(profile, ['ja'])
  expect(store.read()).toEqual({preference: 'ko', locale: 'ko'})
  expect(store.save('system')).toEqual({preference: 'system', locale: 'ja'})
  expect(openLocalePreference(profile, ['en']).read().locale).toBe('en')
})

import {presentChangeNotice} from '../../src/main/sharing/present-change-notice'
import {formatBusinessDate, getLocale, setLocale, tr} from '../../src/shared/locale'
import {toPublicError} from '../../src/main/errors'
import {hostError} from '../../src/shared/termrail-endpoint'

it('translates local delivery and preserves user-authored names and canonical inbox text', () => {
  setLocale('en')
  try {
    const notice = {id:'id', projectId:'p', title:'공유 변경 알림', body:'이름 변경 · 일정 추가 · 일정 삭제',target:{kind:'list' as const}}
    expect(presentChangeNotice(notice)).toEqual({title:'공유 변경 알림', body:'이름 변경 · 일정 추가 · Schedule deleted'})
    const dated = {...notice,target:{kind:'schedule' as const,id:'s',projectId:'p'},body:'장비 · 이름 변경 · 기간 변경 · 2026-01-01 ~ 2026-01-02'}
    expect(presentChangeNotice(dated, () => '장비 · 이름 변경').body).toMatch(/^장비 · 이름 변경 · Dates changed/)
    expect(presentChangeNotice(dated, () => '장비').body).toMatch(/^장비 · Name changed · Dates changed/)
    expect(notice.body).toEqual('이름 변경 · 일정 추가 · 일정 삭제')
    expect(toPublicError({code:'DB_BUSY'}).message).toBe(tr('저장소가 사용 중입니다. 잠시 후 다시 시도해 주세요.'))
    expect(hostError('')).not.toMatch(/[가-힣]/)
    expect(formatBusinessDate('0001-01-01')).toBe('Jan 1, 1')
    expect(formatBusinessDate('2026-01-01', true)).toBe('January 2026')
    expect(getLocale()).toBe('en')
  } finally {setLocale('ko')}
})


it('localizes a composed PostRail error while leaving server output and user labels intact', () => {
  setLocale('en')
  try {
    const message = '실행 전 로그인 실패 (HTTP 401) · 본 요청 미전송'
    expect(postRailDiagnostic(message)).toBe('Pre-request sign-in failed (HTTP 401) · Main request not sent')
    const log = new PostRailConsole(() => {})
    log.write({requestName:'요청',environmentName:'환경',method:'GET',requestId:'r',environmentId:'e'},
      message, {error:true, source:'서버 오류 원문'})
    const lines = log.since(0)
    expect(lines[0].text).toContain('요청 · 환경 · GET · Pre-request sign-in failed')
    expect(lines[1].text).toBe('서버 오류 원문')
  } finally { setLocale('ko') }
})

it('localizes tab replacement counts and remote deletion progress in every supported language', () => {
  const replace = '작업 탭 {0}개와 별도 창 {1}개를 닫고 ‘{2}’ 레이아웃을 열까요? 연결 중이거나 연결된 터미널 {3}개가 종료됩니다.'
  try {
    for (const language of ['en', 'ja', 'zh-CN'] as const) {
      setLocale(language)
      const message = tr(replace, 2, 1, 'QA', 3)
      for (const value of ['2', '1', 'QA', '3']) expect(message).toContain(value)
      expect(message).not.toMatch(/[가-힣]/)
      expect(tr('삭제 완료 {0}/{1}개', 2, 5)).not.toMatch(/[가-힣]/)
    }
  } finally { setLocale('ko') }
})
