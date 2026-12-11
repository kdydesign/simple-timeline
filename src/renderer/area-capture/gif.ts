import { indexGifColors } from './gif-palette'

export function gifHeader(width: number, height: number) {
  return Uint8Array.of(
    71, 73, 70, 56, 57, 97, width & 255, width >> 8, height & 255, height >> 8, 0x70, 0, 0,
    0x21, 0xff, 11, ...Array.from('NETSCAPE2.0', char => char.charCodeAt(0)), 3, 1, 0, 0, 0,
  )
}

export function createGifBuffers(width: number, height: number) {
  const area = width * height
  return {
    region: new Uint8ClampedArray(area * 4),
    pixels: new Uint8Array(area),
    bytes: new Uint8Array(area * 2 + 18 + 768 + 16),
  }
}

type GifBuffers = ReturnType<typeof createGifBuffers>

function changedRectangle(rgba: Uint8ClampedArray, previous: Uint8ClampedArray, width: number, height: number, buffers?: GifBuffers) {
  let left = width, top = height, right = -1, bottom = -1
  // Compare source colors before indexing. Palette index 0 can mean a different color in each frame.
  const current = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length / 4)
  const last = new Uint32Array(previous.buffer, previous.byteOffset, previous.length / 4)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (current[row + x] === last[row + x]) continue
      left = Math.min(left, x); right = Math.max(right, x)
      top = Math.min(top, y); bottom = y
    }
  }
  if (right < 0) return { rgba: rgba.subarray(0, 4), left: 0, top: 0, width: 1, height: 1, transparent: true }
  const changedWidth = right - left + 1, changedHeight = bottom - top + 1
  if (changedWidth === width) return { rgba: rgba.subarray(top * width * 4, (bottom + 1) * width * 4), left, top, width, height: changedHeight }
  const length = changedWidth * changedHeight * 4
  const region = buffers?.region.subarray(0, length) ?? new Uint8ClampedArray(length)
  for (let y = top; y <= bottom; y++) {
    region.set(rgba.subarray((y * width + left) * 4, (y * width + right + 1) * 4), (y - top) * changedWidth * 4)
  }
  return { rgba: region, left, top, width: changedWidth, height: changedHeight }
}

export function gifFrame(rgba: Uint8ClampedArray, width: number, height: number, milliseconds: number, previous?: Uint8ClampedArray, buffers?: GifBuffers) {
  const frame = previous ? changedRectangle(rgba, previous, width, height, buffers) : { rgba, left: 0, top: 0, width, height }
  const area = frame.width * frame.height
  const { pixels, palette } = indexGifColors(frame.rgba, buffers?.pixels.subarray(0, area) ?? new Uint8Array(area))
  const paletteBits = Math.max(1, Math.ceil(Math.log2(palette.length / 3)))
  const minCodeSize = Math.max(2, paletteBits)
  const clearCode = 1 << minCodeSize
  const paletteEnd = 18 + 3 * (1 << paletteBits)
  // LZW uses at most 12 bits per pixel plus occasional clear codes and block lengths.
  const bytes = buffers?.bytes ?? new Uint8Array(paletteEnd + area * 2 + 16)
  const delay = Math.max(1, Math.min(65535, Math.round(milliseconds / 10)))
  bytes.set([0x21, 0xf9, 4, frame.transparent ? 5 : 4, delay & 255, delay >> 8, 0, 0, 0x2c,
    frame.left & 255, frame.left >> 8, frame.top & 255, frame.top >> 8,
    frame.width & 255, frame.width >> 8, frame.height & 255, frame.height >> 8, 0x80 | (paletteBits - 1)])
  bytes.set(palette, 18)
  bytes.fill(0, 18 + palette.length, paletteEnd)
  bytes[paletteEnd] = minCodeSize
  let blockStart = paletteEnd + 1
  let cursor = blockStart + 1
  bytes[blockStart] = 0
  let bits = 0, count = 0, widthBits = minCodeSize + 1, nextCode = clearCode + 2
  // A GIF dictionary can contain at most 4096 codes. A half-full typed hash table
  // avoids allocating a Map entry for every new byte pair in a scrolling frame.
  const tableBits = Math.min(13, Math.ceil(Math.log2(pixels.length)) + 1)
  const tableSize = 1 << tableBits
  const keys = new Uint32Array(tableSize), codes = new Uint16Array(tableSize)
  const putByte = (value: number) => {
    if (bytes[blockStart] === 255) {
      blockStart = cursor++
      bytes[blockStart] = 0
    }
    bytes[blockStart]++
    bytes[cursor++] = value
  }
  const emit = (value: number) => {
    bits |= value << count
    count += widthBits
    while (count >= 8) { putByte(bits & 255); bits >>>= 8; count -= 8 }
  }
  emit(clearCode)
  let prefix = pixels[0]
  for (let i = 1; i < pixels.length; i++) {
    const key = prefix * 256 + pixels[i] + 1 // Zero denotes an empty slot.
    let slot = Math.imul(key, 0x9e3779b1) >>> (32 - tableBits)
    while (keys[slot] && keys[slot] !== key) slot = (slot + 1) & (tableSize - 1)
    if (keys[slot]) { prefix = codes[slot]; continue }
    emit(prefix)
    if (nextCode === 1 << widthBits && widthBits < 12) widthBits++
    if (nextCode < 4096) {
      keys[slot] = key
      codes[slot] = nextCode++
    } else {
      emit(clearCode)
      keys.fill(0)
      widthBits = minCodeSize + 1
      nextCode = clearCode + 2
    }
    prefix = pixels[i]
  }
  emit(prefix)
  if (nextCode === 1 << widthBits && widthBits < 12) widthBits++
  emit(clearCode + 1)
  if (count) putByte(bits & 255)
  bytes[cursor] = 0 // Zero-length data block ends the image.
  return bytes.slice(0, cursor + 1)
}
