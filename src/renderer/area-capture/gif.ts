// GIF89a with a global RGB332 palette and independently decodable LZW frames.
export function gifHeader(width: number, height: number): Uint8Array {
  const header = [71, 73, 70, 56, 57, 97, width & 255, width >> 8, height & 255, height >> 8, 0xf7, 0, 0]
  for (let index = 0; index < 256; index++) {
    header.push(Math.round((index >> 5) * 255 / 7), Math.round(((index >> 2) & 7) * 255 / 7), (index & 3) * 85)
  }
  header.push(0x21, 0xff, 11, ...Array.from('NETSCAPE2.0', char => char.charCodeAt(0)), 3, 1, 0, 0, 0)
  return Uint8Array.from(header)
}

export function indexPixels(rgba: Uint8ClampedArray) {
  const pixels = new Uint8Array(rgba.length / 4)
  for (let i = 0; i < pixels.length; i++) {
    const offset = i * 4
    pixels[i] = (rgba[offset] & 0xe0) | ((rgba[offset + 1] >> 3) & 0x1c) | (rgba[offset + 2] >> 6)
  }
  return pixels
}

export function gifFrame(pixels: Uint8Array, width: number, height: number, milliseconds: number, previous?: Uint8Array) {
  let left = 0, top = 0
  if (previous) {
    left = width; top = height
    let right = -1, bottom = -1
    for (let y = 0; y < height; y++) {
      const row = y * width
      for (let x = 0; x < width; x++) {
        if (pixels[row + x] === previous[row + x]) continue
        left = Math.min(left, x); right = Math.max(right, x)
        top = Math.min(top, y); bottom = y
      }
    }
    if (right < 0) { left = top = right = bottom = 0 }
    const changedWidth = right - left + 1
    const changed = new Uint8Array(changedWidth * (bottom - top + 1))
    for (let y = top; y <= bottom; y++) {
      changed.set(pixels.subarray(y * width + left, y * width + right + 1), (y - top) * changedWidth)
    }
    pixels = changed
    width = changedWidth
    height = bottom - top + 1
  }
  const delay = Math.max(1, Math.min(65535, Math.round(milliseconds / 10)))
  const bytes = [0x21, 0xf9, 4, 4, delay & 255, delay >> 8, 0, 0, 0x2c, left & 255, left >> 8, top & 255, top >> 8, width & 255, width >> 8, height & 255, height >> 8, 0, 8]
  let blockStart = bytes.length
  bytes.push(0)
  let bits = 0, count = 0, widthBits = 9, nextCode = 258
  const dict = new Map<number, number>()
  const putByte = (value: number) => {
    if (bytes[blockStart] === 255) { blockStart = bytes.length; bytes.push(0) }
    bytes[blockStart]++
    bytes.push(value)
  }
  const emit = (value: number) => {
    bits |= value << count
    count += widthBits
    while (count >= 8) { putByte(bits & 255); bits >>>= 8; count -= 8 }
  }
  emit(256)
  let prefix = pixels[0]
  for (let i = 1; i < pixels.length; i++) {
    const key = prefix * 256 + pixels[i]
    const known = dict.get(key)
    if (known !== undefined) { prefix = known; continue }
    emit(prefix)
    if (nextCode === 1 << widthBits && widthBits < 12) widthBits++
    if (nextCode < 4096) dict.set(key, nextCode++)
    else { emit(256); dict.clear(); widthBits = 9; nextCode = 258 }
    prefix = pixels[i]
  }
  emit(prefix)
  if (nextCode === 1 << widthBits && widthBits < 12) widthBits++
  emit(257)
  if (count) putByte(bits & 255)
  bytes.push(0)
  return Uint8Array.from(bytes)
}
