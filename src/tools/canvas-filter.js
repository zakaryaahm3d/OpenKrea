// Safari's canvas has no `filter`: assigning it does nothing, and pictures save
// unfiltered. Draw through these helpers to get the same result there, using the
// formulas of the CSS Filter Effects specification.
import { surface } from './references.js'

const supported = (ctx) => 'filter' in Object.getPrototypeOf(ctx)

// Colour functions as rows of [r, g, b, offset].
const luma = (s, r, g, b) => [
  [r + (1 - r) * s, g - g * s, b - b * s, 0],
  [r - r * s, g + (1 - g) * s, b - b * s, 0],
  [r - r * s, g - g * s, b + (1 - b) * s, 0],
]
const linear = (slope, offset) => [
  [slope, 0, 0, offset],
  [0, slope, 0, offset],
  [0, 0, slope, offset],
]
const colors = {
  brightness: (a) => a !== 1 && linear(a, 0),
  contrast: (a) => a !== 1 && linear(a, 127.5 * (1 - a)),
  saturate: (a) => a !== 1 && luma(a, 0.213, 0.715, 0.072),
  grayscale: (a) => a > 0 && luma(1 - Math.min(a, 1), 0.2126, 0.7152, 0.0722),
  invert: (a) => a > 0 && linear(1 - 2 * Math.min(a, 1), 255 * Math.min(a, 1)),
  sepia: (a) => {
    if (!(a > 0)) return false
    const s = 1 - Math.min(a, 1)
    return [
      [0.393 + 0.607 * s, 0.769 - 0.769 * s, 0.189 - 0.189 * s, 0],
      [0.349 - 0.349 * s, 0.686 + 0.314 * s, 0.168 - 0.168 * s, 0],
      [0.272 - 0.272 * s, 0.534 - 0.534 * s, 0.131 + 0.869 * s, 0],
    ]
  },
  'hue-rotate': (degrees) => {
    if (!(degrees % 360)) return false
    const c = Math.cos((degrees * Math.PI) / 180)
    const s = Math.sin((degrees * Math.PI) / 180)
    return [
      [0.213 + 0.787 * c - 0.213 * s, 0.715 - 0.715 * c - 0.715 * s, 0.072 - 0.072 * c + 0.928 * s, 0],
      [0.213 - 0.213 * c + 0.143 * s, 0.715 + 0.285 * c + 0.14 * s, 0.072 - 0.072 * c - 0.283 * s, 0],
      [0.213 - 0.213 * c - 0.787 * s, 0.715 - 0.715 * c + 0.715 * s, 0.072 + 0.928 * c + 0.072 * s, 0],
    ]
  },
}

// The steps of a filter that change anything. Like the browser, ignore the whole
// filter when any part of it cannot be read.
export function filterSteps(filter) {
  const steps = []
  const pattern = /\s*([a-z-]+)\(\s*(-?[\d.]+)(%|px|deg)?\s*\)\s*/y
  const shadow =
    /\s*drop-shadow\(\s*(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+(#[\da-f]{3,8}|rgba?\([\d\s.,%]+\))\s*\)\s*/iy
  const text = String(filter || 'none').trim()
  if (text === 'none') return steps
  for (let at = 0; at < text.length; ) {
    shadow.lastIndex = pattern.lastIndex = at
    const drop = shadow.exec(text)
    if (drop) {
      const [, x, y, deviation, color] = drop
      steps.push({ shadow: { x: Number(x), y: Number(y), deviation: Number(deviation), color } })
      at = shadow.lastIndex
      continue
    }
    const match = pattern.exec(text)
    if (!match) return []
    at = pattern.lastIndex
    const [, name, number, unit] = match
    const value = Number(number) / (unit === '%' ? 100 : 1)
    if (!Number.isFinite(value) || (name !== 'hue-rotate' && value < 0)) return []
    if (name === 'blur') {
      if (value > 0) steps.push({ blur: value })
    } else if (Object.hasOwn(colors, name)) {
      const matrix = colors[name](value)
      if (matrix) steps.push({ matrix })
    } else return []
  }
  return steps
}

function recolor(data, [r, g, b]) {
  for (let i = 0; i < data.length; i += 4) {
    const x = data[i]
    const y = data[i + 1]
    const z = data[i + 2]
    data[i] = r[0] * x + r[1] * y + r[2] * z + r[3]
    data[i + 1] = g[0] * x + g[1] * y + g[2] * z + g[3]
    data[i + 2] = b[0] * x + b[1] * y + b[2] * z + b[3]
  }
}

// One box pass along rows or down columns. Outside the picture is transparent.
// Columns are summed a row at a time, which keeps the memory reads in order.
function boxRows(from, to, width, height, left, right) {
  const size = left + right + 1
  const row = width * 4
  for (let y = 0; y < height; y++)
    for (let channel = 0; channel < 4; channel++) {
      const start = y * row + channel
      let sum = 0
      for (let x = 0; x <= right && x < width; x++) sum += from[start + x * 4]
      for (let x = 0; x < width; x++) {
        to[start + x * 4] = sum / size
        if (x + right + 1 < width) sum += from[start + (x + right + 1) * 4]
        if (x >= left) sum -= from[start + (x - left) * 4]
      }
    }
}

function boxColumns(from, to, width, height, left, right) {
  const size = left + right + 1
  const row = width * 4
  const sum = new Float64Array(row)
  const add = (y, sign) => {
    for (let i = 0; i < row; i++) sum[i] += sign * from[y * row + i]
  }
  for (let y = 0; y <= right && y < height; y++) add(y, 1)
  for (let y = 0; y < height; y++) {
    for (let i = 0; i < row; i++) to[y * row + i] = sum[i] / size
    if (y + right + 1 < height) add(y + right + 1, 1)
    if (y >= left) add(y - left, -1)
  }
}

// The three box blurs that the specification gives for a Gaussian blur.
function blur(data, width, height, deviation) {
  const d = Math.floor((deviation * 3 * Math.sqrt(2 * Math.PI)) / 4 + 0.5)
  if (d < 2) return
  const half = d >> 1
  const boxes =
    d % 2
      ? [[half, half], [half, half], [half, half]]
      : [[half, half - 1], [half - 1, half], [half, half]]
  // Blur premultiplied colour, so transparent pixels do not darken the edges.
  let from = new Float32Array(data.length)
  let to = new Float32Array(data.length)
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255
    from[i] = data[i] * alpha
    from[i + 1] = data[i + 1] * alpha
    from[i + 2] = data[i + 2] * alpha
    from[i + 3] = data[i + 3]
  }
  for (const pass of [boxRows, boxColumns])
    for (const [left, right] of boxes) {
      pass(from, to, width, height, left, right)
      ;[from, to] = [to, from]
    }
  for (let i = 0; i < data.length; i += 4) {
    const alpha = from[i + 3]
    const scale = alpha ? 255 / alpha : 0
    data[i] = from[i] * scale
    data[i + 1] = from[i + 1] * scale
    data[i + 2] = from[i + 2] * scale
    data[i + 3] = alpha
  }
}

export function filterPixels({ data, width, height }, steps) {
  for (const step of steps)
    if (step.matrix) recolor(data, step.matrix)
    else blur(data, width, height, step.blur)
}

const drawImage = (context, image) => context.drawImage(image, 0, 0)

// Paint onto a clear layer, filter that, then add it to `ctx` with its own
// opacity and blend mode. `add` draws the layer without filtering it again.
export function filterLayer(ctx, steps, paint, add = drawImage) {
  let layer = surface(ctx.canvas.width, ctx.canvas.height)
  let draft = layer.getContext('2d', { willReadFrequently: true })
  draft.setTransform(ctx.getTransform())
  draft.imageSmoothingEnabled = ctx.imageSmoothingEnabled
  draft.imageSmoothingQuality = ctx.imageSmoothingQuality
  paint(draft)
  for (let i = 0; i < steps.length; ) {
    const { shadow } = steps[i]
    if (shadow) {
      const next = surface(layer.width, layer.height)
      draft = next.getContext('2d', { willReadFrequently: true })
      draft.shadowColor = shadow.color
      draft.shadowOffsetX = shadow.x
      draft.shadowOffsetY = shadow.y
      // A canvas shadow blurs with half of shadowBlur as its deviation.
      draft.shadowBlur = 2 * shadow.deviation
      add(draft, layer)
      layer = next
      i++
      continue
    }
    let end = i
    while (end < steps.length && !steps[end].shadow) end++
    const pixels = draft.getImageData(0, 0, layer.width, layer.height)
    filterPixels(pixels, steps.slice(i, end))
    draft.putImageData(pixels, 0, 0)
    i = end
  }
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  add(ctx, layer)
  ctx.restore()
}

// Run `paint(context)` with a filter. Its opacity and blend mode still apply.
export function paintFiltered(ctx, filter, paint) {
  if (supported(ctx)) {
    const before = ctx.filter
    ctx.filter = filter
    paint(ctx)
    ctx.filter = before
    return
  }
  const steps = filterSteps(filter)
  if (!steps.length) return paint(ctx)
  filterLayer(ctx, steps, paint)
}

export const drawFiltered = (ctx, filter, ...image) =>
  paintFiltered(ctx, filter, (target) => target.drawImage(...image))
