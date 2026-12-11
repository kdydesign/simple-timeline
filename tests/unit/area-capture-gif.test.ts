import { expect, it } from 'vitest'
import { gifFrame, createGifBuffers } from '../../src/renderer/area-capture/gif'

function rgba(colors: number[][]) {
  return Uint8ClampedArray.from(colors.flatMap(color => [...color, 255]))
}

it('preserves the exact shades of flat UI colors and antialiased text in a frame', () => {
  const colors = [[249, 250, 251], [246, 247, 248], [235, 237, 239], [38, 51, 66]]
  const frame = gifFrame(rgba(colors), 4, 1, 80)
  // GIF graphic control extension (8 bytes) and image descriptor (10 bytes).
  expect(frame[17] & 0x80).toBe(0x80)
  expect(Array.from(frame.slice(18, 30))).toEqual(colors.flat())
})

it('gives new colors in a small changed rectangle their own palette', () => {
  const previous = rgba([[30, 40, 50], [30, 40, 50], [30, 40, 50]])
  const frame = gifFrame(rgba([[30, 40, 50], [31, 41, 51], [30, 40, 50]]), 3, 1, 130, previous)
  expect(Array.from(frame.slice(9, 17))).toEqual([1, 0, 0, 0, 1, 0, 1, 0])
  expect(Array.from(frame.slice(18, 21))).toEqual([31, 41, 51])
  expect(frame[4]).toBe(13)
})

it('allocates colors to gray and tinted gradients when the source exceeds 256 colors', () => {
  const colors = Array.from({ length: 1024 }, (_, i) => {
    const value = i % 256
    return [value, value, Math.min(255, value + Math.floor(i / 256) * 12)]
  })
  const frame = gifFrame(rgba(colors), 1024, 1, 80)
  const count = 1 << ((frame[17] & 7) + 1)
  const palette = Array.from({ length: count }, (_, i) => frame.slice(18 + i * 3, 21 + i * 3))
  for (const color of colors) {
    expect(palette.some(entry => color.every((channel, i) => Math.abs(entry[i] - channel) <= 6))).toBe(true)
  }
})

it('holds the composited image on an identical frame, including previously quantized colors', () => {
  const original = rgba([[241, 243, 249], [30, 40, 50]])
  const frame = gifFrame(original, 2, 1, 250, original)
  expect(frame[3] & 1).toBe(1) // Pixel 0 is transparent during the hold.
  expect(frame[4]).toBe(25)
  expect(frame[6]).toBe(0)
})

it('keeps streamed frames intact and resets GIF sub-blocks when reusing frame buffers', () => {
  const pixels = rgba(Array.from({length: 128}, (_, i) => [i, 255 - i, i]))
  const solid = rgba(Array.from({length: 128}, () => [0, 1, 2]))
  const buffers = createGifBuffers(16, 8)
  const first = gifFrame(pixels, 16, 8, 90, undefined, buffers)
  const saved = first.slice()
  expect(gifFrame(solid, 16, 8, 80, pixels, buffers)).toEqual(gifFrame(solid, 16, 8, 80, pixels))
  expect(first).toEqual(saved)
})
