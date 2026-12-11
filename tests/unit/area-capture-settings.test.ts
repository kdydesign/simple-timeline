import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {expect, it} from 'vitest'
import {CapturePreferences, defaultCaptureSettings, validSettingsPatch} from '../../src/main/area-capture/settings'
import {CaptureShortcuts} from '../../src/main/area-capture/shortcuts'

it('accepts capture options while reserving filesystem paths to the main process', () => {
  expect(validSettingsPatch({format:'gif',cursor:false})).toBe(true)
  expect(validSettingsPatch({folder:'/tmp'})).toBe(false)
  expect(validSettingsPatch({format:'mkv'})).toBe(false)
  expect(validSettingsPatch({cursor:1})).toBe(false)
})
it('defaults a new or missing preset to standard and respects a saved small preset on restart', () => {
  const profile = mkdtempSync(join(tmpdir(),'workrail-capture-profile-'))
  try {
    const prefs = new CapturePreferences(profile,profile)
    expect(prefs.read().preset).toBe('standard')
    writeFileSync(join(profile,'area-capture.json'), JSON.stringify({folder:profile, format:'gif'}))
    expect(new CapturePreferences(profile,profile).read()).toMatchObject({folder:profile,format:'gif',preset:'standard'})
    prefs.save({...prefs.read(),folder:profile,format:'gif',preset:'small'})
    expect(new CapturePreferences(profile,profile).read()).toMatchObject({folder:profile,format:'gif',preset:'small'})
  } finally { rmSync(profile,{force:true,recursive:true}) }
})
it('suspends registrations during editing and restores previous shortcuts when an OS registration conflicts', () => {
  const keys = new Map<string,()=>void>()
  const shortcuts = new CaptureShortcuts({
    register:(key,fn)=>{if(keys.has(key)||key==='Alt+G')return false;keys.set(key,fn);return true},
    unregister:key=>{keys.delete(key)}
  },()=>{})
  const current = defaultCaptureSettings('/pictures')
  shortcuts.restore(current)
  expect([...keys.keys()].sort()).toEqual(['Ctrl+Shift+G','Ctrl+Shift+S'])
  shortcuts.edit(true,current)
  expect(keys.size).toBe(0)
  const next = {...current, recordShortcut:'Alt+G'}
  expect(shortcuts.apply(current,next,()=>{})).toBe(false)
  shortcuts.edit(false,current)
  expect(shortcuts.errors.record).toBe('unavailable')
  expect([...keys.keys()].sort()).toEqual(['Ctrl+Shift+G','Ctrl+Shift+S'])
})

it('allows retrying a previously unavailable default without choosing an intermediate key', () => {
  let blocked = true
  const registered = new Set<string>()
  const shortcuts = new CaptureShortcuts({
    register:(key)=>{if(blocked && key==='Ctrl+Shift+G') return false; registered.add(key); return true},
    unregister:key=>{registered.delete(key)},
  },()=>{})
  const settings = defaultCaptureSettings('/pictures')
  shortcuts.restore(settings)
  expect(shortcuts.errors.record).toBe('unavailable')
  blocked = false
  shortcuts.apply(settings, {...settings}, ()=>{}, {recordShortcut:settings.recordShortcut})
  expect(registered.has('Ctrl+Shift+G')).toBe(true)
  expect(shortcuts.errors.record).toBeUndefined()
})

it('clears the startup registration warning if the OS key becomes available after editing', () => {
  let blocked = true
  const shortcuts = new CaptureShortcuts({
    register:key=>!blocked || key !== 'Ctrl+Shift+G', unregister:()=>{},
  },()=>{})
  const settings = defaultCaptureSettings('/pictures')
  shortcuts.restore(settings)
  expect(shortcuts.errors.record).toBe('unavailable')
  shortcuts.edit(true,settings)
  blocked = false
  shortcuts.edit(false,settings)
  expect(shortcuts.errors).toEqual({})
})

it('restores shortcut ownership when saving the capture preferences fails', () => {
  const bound = new Map<string,()=>void>()
  const actions:string[] = []
  const shortcuts = new CaptureShortcuts({
    register:(key,cb)=>{if(bound.has(key))return false;bound.set(key,cb);return true},
    unregister:key=>{bound.delete(key)},
  },action=>actions.push(action))
  const settings = defaultCaptureSettings('/pictures')
  shortcuts.restore(settings)
  expect(() => shortcuts.apply(settings,{...settings,recordShortcut:'Alt+G'},() => {throw Error('disk full')})).toThrow('disk full')
  expect(bound.has('Alt+G')).toBe(false)
  bound.get('Ctrl+Shift+G')!()
  expect(actions).toEqual(['record'])
})
