import { expect, test } from '@playwright/test'

// Take `filter` away, as in Safari, and use it the way the layered editor does.
test('the layered editor gets a canvas filter where the browser has none', async ({ page }) => {
  await page.addInitScript(() => delete CanvasRenderingContext2D.prototype.filter)
  await page.goto('/minipaint/index.html')
  await expect(page.locator('#canvas_minipaint')).toBeVisible()
  const result = await page.evaluate(() => {
    const source = document.createElement('canvas')
    source.width = source.height = 8
    const paint = source.getContext('2d')
    paint.fillStyle = '#f00'
    paint.fillRect(0, 0, 8, 8)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 8
    const context = canvas.getContext('2d')
    const pixel = () => [...context.getImageData(4, 4, 1, 1).data]
    const start = context.filter
    context.save()
    // Effects add to the current value.
    context.filter = context.filter == 'none' ? 'grayscale(1)' : context.filter
    context.filter = context.filter + ' invert(1)'
    context.drawImage(source, 0, 0)
    const filtered = pixel()
    context.restore()
    context.drawImage(source, 0, 0)
    return { start, filtered, after: context.filter, plain: pixel() }
  })
  expect(result).toEqual({
    start: 'none',
    filtered: [201, 201, 201, 255],
    after: 'none',
    plain: [255, 0, 0, 255],
  })
})
