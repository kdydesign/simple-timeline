function binKey(rgba: Uint8ClampedArray, i: number) {
  return ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)
}

function quantize(rgba: Uint8ClampedArray, pixels: Uint8Array) {
  // 5 bits per channel bounds the histogram even if every source pixel has a different color.
  const counts = new Uint32Array(32768)
  const sums = new Uint32Array(32768 * 3)
  const keys = new Uint16Array(32768)
  let used = 0
  for (let i = 0; i < rgba.length; i += 4) {
    const key = binKey(rgba, i)
    if (counts[key]++ === 0) keys[used++] = key
    sums[key * 3] += rgba[i]
    sums[key * 3 + 1] += rgba[i + 1]
    sums[key * 3 + 2] += rgba[i + 2]
  }

  function box(start: number, end: number) {
    let count = 0, minR = 31, minG = 31, minB = 31, maxR = 0, maxG = 0, maxB = 0
    for (let i = start; i < end; i++) {
      const key = keys[i], r = key >> 10, g = (key >> 5) & 31, b = key & 31
      count += counts[key]
      minR = Math.min(minR, r); maxR = Math.max(maxR, r)
      minG = Math.min(minG, g); maxG = Math.max(maxG, g)
      minB = Math.min(minB, b); maxB = Math.max(maxB, b)
    }
    const range = Math.max(maxR - minR, maxG - minG, maxB - minB)
    const shift = range === maxR - minR ? 10 : range === maxG - minG ? 5 : 0
    const maximum = shift === 10 ? maxR : shift === 5 ? maxG : maxB
    return { start, end, count, shift, maximum, priority: range * Math.sqrt(count) }
  }

  // Split the widest heavily used color ranges at their weighted median. Each axis has
  // just 32 coordinates, so the split needs a histogram and an in-place partition, no sort.
  const boxes = [box(0, used)]
  const weights = new Uint32Array(32)
  while (boxes.length < 256) {
    let best = 0
    for (let i = 1; i < boxes.length; i++) {
      if (boxes[i].priority > boxes[best].priority) best = i
    }
    const { start, end, count, shift, maximum, priority } = boxes[best]
    if (!priority) break
    weights.fill(0)
    for (let i = start; i < end; i++) weights[(keys[i] >> shift) & 31] += counts[keys[i]]
    let splitAt = 0, weight = weights[0]
    while (splitAt < maximum - 1 && weight < count / 2) weight += weights[++splitAt]
    let middle = start
    for (let i = start; i < end; i++) {
      const key = keys[i]
      if (((key >> shift) & 31) > splitAt) continue
      keys[i] = keys[middle]
      keys[middle++] = key
    }
    boxes[best] = box(start, middle)
    boxes.push(box(middle, end))
  }
  const lookup = new Uint8Array(32768)
  const palette: number[] = []
  for (const [index, {start, end, count}] of boxes.entries()) {
    let red = 0, green = 0, blue = 0
    for (let i = start; i < end; i++) {
      const key = keys[i]
      lookup[key] = index
      red += sums[key * 3]; green += sums[key * 3 + 1]; blue += sums[key * 3 + 2]
    }
    palette.push(Math.round(red / count), Math.round(green / count), Math.round(blue / count))
  }
  for (let i = 0; i < pixels.length; i++) pixels[i] = lookup[binKey(rgba, i * 4)]
  return palette
}

export function indexGifColors(rgba: Uint8ClampedArray, pixels: Uint8Array) {
  const exact = new Map<number, number>()
  const palette: number[] = []
  for (let i = 0; i < pixels.length; i++) {
    const offset = i * 4
    const color = (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2]
    let index = exact.get(color)
    if (index === undefined) {
      if (exact.size === 256) return { pixels, palette: quantize(rgba, pixels) }
      index = exact.size
      exact.set(color, index)
      palette.push(rgba[offset], rgba[offset + 1], rgba[offset + 2])
    }
    pixels[i] = index
  }
  return { pixels, palette }
}
