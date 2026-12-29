import assert from 'node:assert/strict'
import { test } from 'node:test'
import { filterPixels, filterSteps } from '../src/tools/canvas-filter.js'

const run = (filter, pixel, width = 1, height = 1) => {
  const data = new Uint8ClampedArray(pixel)
  filterPixels({ data, width, height }, filterSteps(filter))
  return [...data]
}

test('colour functions follow the specification and keep transparency', () => {
  assert.deepEqual(run('grayscale(100%)', [255, 0, 0, 90]), [54, 54, 54, 90])
  assert.deepEqual(run('brightness(50%)', [200, 100, 50, 255]), [100, 50, 25, 255])
  assert.deepEqual(run('contrast(0%)', [255, 0, 10, 255]), [128, 128, 128, 255])
  assert.deepEqual(run('invert(100%)', [255, 0, 10, 255]), [0, 255, 245, 255])
  assert.deepEqual(run('saturate(0%)', [0, 255, 0, 255]), [182, 182, 182, 255])
  // Each step is clamped before the next one.
  assert.deepEqual(run('brightness(200%) brightness(50%)', [200, 10, 0, 255]), [128, 10, 0, 255])
})

test('filters that change nothing, or cannot be read, leave the picture alone', () => {
  for (const filter of [
    'none',
    '',
    'brightness(100%) contrast(100%) saturate(100%) hue-rotate(0deg)',
    'blur(0px)',
    'brightness(NaN%)',
    'brightness(-10%)',
    'grayscale(50%) unknown(1)',
    'url(#x)',
  ])
    assert.deepEqual(filterSteps(filter), [], filter)
})

test('blur spreads colour into transparent pixels without darkening it', () => {
  const size = 9
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 3; y < 6; y++)
    for (let x = 3; x < 6; x++) data.set([200, 40, 0, 255], (y * size + x) * 4)
  filterPixels({ data, width: size, height: size }, filterSteps('blur(1px)'))
  const at = (x, y) => [...data.slice((y * size + x) * 4, (y * size + x) * 4 + 4)]
  const [red, green, , alpha] = at(2, 4)
  assert.ok(alpha > 0 && alpha < 255)
  assert.ok(Math.abs(red - 200) <= 3 && Math.abs(green - 40) <= 3, at(2, 4).join())
  assert.deepEqual(at(2, 4), at(6, 4))
  assert.deepEqual(at(4, 2), at(4, 6))
})

test('sepia and drop shadows are read as the layered editor writes them', () => {
  assert.deepEqual(run('sepia(1)', [100, 100, 100, 255]), [135, 120, 94, 255])
  assert.deepEqual(filterSteps('drop-shadow(10px -4px 5px #000000) brightness(1.2)')[0], {
    shadow: { x: 10, y: -4, deviation: 5, color: '#000000' },
  })
  assert.equal(filterSteps('drop-shadow(1px 1px 0px rgba(0, 0, 0, 0.5))').length, 1)
})
