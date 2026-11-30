import {expect, it} from 'vitest'
import {DeviceConsoleBuffer} from '../../src/main/devicerail/console-buffer'
import type {DeviceMacroRun} from '../../src/shared/device-rail'

const run: DeviceMacroRun = {id:'a', deviceId:'server', macroId:'check', deviceName:'server', macroName:'check',
  host:'server.test', port:22, phase:'running', startedAt:0, account:'private-account', stdout:'private-source',
  stderr:'private-error', truncated:false}

it('paginates remote output in receive order and copies only explicit source and display context', () => {
  const log = new DeviceConsoleBuffer()
  log.write(run)
  log.write(run,'first\r\npart')
  log.write(run,' two\nECONNRESET',true)
  const page = log.since(1)
  expect(page.entries.map(({text,error}) => [text,error])).toEqual([['first\r\npart',false],[' two\nECONNRESET',true]])
  expect(page.firstId).toBe(1)
  expect(JSON.stringify(log.since(0))).not.toContain('private-')
  expect(log.since(log.version).entries).toEqual([])
})

it('bounds retained characters and record count while preserving the newest output', () => {
  const log = new DeviceConsoleBuffer()
  log.write(run,'x'.repeat(512 * 1024))
  expect(log.since(0).entries[0].text.length).toBeLessThan(512 * 1024)
  for (let i = 0; i < 1200; i++) log.write(run, String(i))
  const page = log.since(0)
  expect(page.entries.length).toBeLessThanOrEqual(1000)
  expect(page.firstId).toBe(page.entries[0].id)
  expect(page.entries.at(-1)?.text).toBe('1199')
})

it('clears retained output for new readers and advances existing readers past the cleared records', () => {
  const log = new DeviceConsoleBuffer()
  log.write(run, 'before clearing')
  const cursor = log.version
  log.clear()
  expect(log.version).toBeGreaterThan(cursor)
  expect(log.since(0).entries).toEqual([])
  expect(log.since(cursor).firstId).toBeGreaterThan(cursor)
  log.write(run, 'after clearing')
  expect(log.since(cursor).entries.map(entry => entry.text)).toEqual(['after clearing'])
})
