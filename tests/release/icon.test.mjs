import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PNG } from 'playwright-core/lib/utilsBundle'
import { Data } from 'resedit'

const design = 'docs/design/assets/workrail-icon-2026-11-28'
const iconFrames = () => Data.IconFile.from(readFileSync('resources/icon.ico')).icons

function rgba(frame) {
  if (frame.isRaw()) return PNG.sync.read(Buffer.from(frame.bin)).data
  // Windows DIBs store the rows bottom-up with blue first.
  assert.equal(frame.bitmapInfo.bitCount, 32)
  const bitmap = Buffer.from(frame.pixels)
  const pixels = Buffer.alloc(frame.width * frame.height * 4)
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < frame.width; x++) {
      const from = ((frame.height - 1 - y) * frame.width + x) * 4
      const to = (y * frame.width + x) * 4
      pixels[to] = bitmap[from + 2]
      pixels[to + 1] = bitmap[from + 1]
      pixels[to + 2] = bitmap[from]
      pixels[to + 3] = bitmap[from + 3]
    }
  }
  return pixels
}

test('all nine decoded icon frames match exports of the approved mint-glass master', () => {
  const pixels = createHash('sha256')
  const frames = iconFrames().map(entry => entry.data).sort((a, b) => a.width - b.width)
  for (const frame of frames) pixels.update(rgba(frame))
  // Independent Lanczos exports from the approved master, in ascending size.
  assert.equal(pixels.digest('hex'), 'cef8d70d53f03db4f8470165125e7a897c643567c9911d7768d3db85e365bfa3')
  const master = readFileSync(`${design}/WorkRail-mint-glass.png`)
  assert.equal(createHash('sha256').update(master).digest('hex'), '6b526259be11d13a117f958758ab4055200f3b29e9c6fbae31315f31807179f6')
  const windowIcon = PNG.sync.read(readFileSync('resources/icon.png'))
  assert.deepEqual([windowIcon.width, windowIcon.height], [256, 256])
  assert.deepEqual(windowIcon.data, rgba(frames.at(-1)))
})

test('16px and 20px tray frames fill both axes and retain two distinct mint branches', () => {
  for (const size of [16, 20]) {
    const frame = iconFrames().find(entry => entry.data.width === size).data
    const pixels = rgba(frame)
    const channel = (x, y, c) => pixels[(y * size + x) * 4 + c]
    const mid = size / 2, end = size - 1
    for (const [x, y] of [[0, mid], [end, mid], [mid, 0], [mid, end]])
      assert.ok(channel(x, y, 3) >= 230, `${size}px tile at (${x}, ${y})`)
    for (const [x, y] of [[0, 0], [end, 0], [0, end], [end, end]])
      assert.ok(channel(x, y, 3) < 16, `${size}px transparent corner at (${x}, ${y})`)

    const top = Math.floor(size * 0.31)
    const gapGreen = channel(mid, top, 1)
    for (const x of [Math.floor(size * 0.31), Math.floor(size * 0.70)]) {
      const green = channel(x, top, 1)
      assert.ok(green - gapGreen > 110 && green - channel(x, top, 0) > 35, `${size}px mint branch at x=${x}`)
    }
  }
})
