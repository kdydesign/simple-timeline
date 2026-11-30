import {expect, it} from 'vitest'
import {SecretEcho} from '../../src/main/termrail/secret-echo'

it('withholds partial echoes across chunks and preserves mismatching text', () => {
  const filter = new SecretEcho('ababa장비')
  const output: Buffer[] = []
  for (const byte of Buffer.from('xabababa장비ababZababa장비> ')) {
    output.push(filter.push(Buffer.from([byte])))
  }
  expect(Buffer.concat(output).toString()).toBe('xab*ababZ*> ')
  expect(filter.push(Buffer.from('aba')).length).toBe(0)
  filter.dispose()
})

it('suppresses terminal styling inserted within a character-by-character password echo', () => {
  const filter = new SecretEcho('device-private')
  const output = []
  for (const byte of Buffer.from('banner\r\ndevi\x1b[31mce-\x1b[0mprivate\r\nDevice# ')) {
    output.push(filter.push(Buffer.from([byte])))
  }
  expect(Buffer.concat(output).toString()).toBe('banner\r\n*\r\nDevice# ')
  filter.dispose()
})
