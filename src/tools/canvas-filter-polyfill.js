// The layered editor sets `filter` on its canvases in many places, and builds on
// the value it reads back. Where Safari has no such property, provide it for
// pictures drawn with drawImage, which is how image layers and effects draw.
// Text and shapes drawn with an effect stay unfiltered there.
import { filterLayer, filterSteps } from './canvas-filter.js'

export function installCanvasFilter(prototype = globalThis.CanvasRenderingContext2D?.prototype) {
  if (!prototype || 'filter' in prototype) return false
  const states = new WeakMap()
  const state = (context) => {
    let found = states.get(context)
    // Resizing a canvas resets its context, filter included.
    const size = context.canvas.width + 'x' + context.canvas.height
    if (!found || found.size !== size) states.set(context, (found = { value: 'none', stack: [], size }))
    return found
  }
  const { save, restore, drawImage } = prototype
  Object.defineProperty(prototype, 'filter', {
    configurable: true,
    get() {
      return state(this).value
    },
    set(value) {
      state(this).value = String(value)
    },
  })
  prototype.save = function () {
    const found = state(this)
    found.stack.push(found.value)
    save.call(this)
  }
  prototype.restore = function () {
    const found = state(this)
    if (found.stack.length) found.value = found.stack.pop()
    restore.call(this)
  }
  prototype.drawImage = function (...image) {
    const steps = filterSteps(state(this).value)
    if (!steps.length) return drawImage.apply(this, image)
    const own = state(this)
    const value = own.value
    // The layer is added unfiltered.
    filterLayer(
      this,
      steps,
      (draft) => drawImage.apply(draft, image),
      (context, layer) => drawImage.call(context, layer, 0, 0),
    )
    own.value = value
  }
  return true
}
