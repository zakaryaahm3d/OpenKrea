import { expect, test } from '@playwright/test'

// WebKit drops the click if the pressed button's text is replaced under it.
test('leaving the instruction field keeps the redraw button label untouched', async ({ page }) => {
  await page.goto('./#edit')
  await page.locator('#photoAI summary').click()
  await page.locator('#editPrompt').click()
  await page.keyboard.type('A red kite')
  await page.evaluate(() => {
    window.labelRewrites = 0
    new MutationObserver((changes) => { window.labelRewrites += changes.length })
      .observe(document.querySelector('#redrawPhoto'), { childList: true })
  })
  await page.locator('#editStrength').focus()
  expect(await page.evaluate(() => window.labelRewrites)).toBe(0)
})

test('leaving the detail prompt keeps the enhancer AI button labels untouched', async ({ page }) => {
  await page.goto('./#enhancer')
  await page.locator('#uploadPhoto').click()
  await page.locator('#upload').setInputFiles({
    name: 'dot.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpXqQAAAABJRU5ErkJggg==', 'base64'),
  })
  await expect(page.locator('#result')).toBeVisible()
  await page.evaluate(() => document.querySelectorAll('#creativeDetail').forEach((panel) => { panel.open = true }))
  await page.locator('#detailPrompt').click()
  await page.keyboard.type('Soft light')
  await page.evaluate(() => {
    window.labelRewrites = 0
    const watch = new MutationObserver((changes) => { window.labelRewrites += changes.length })
    for (const id of ['enhanceDetail', 'superResolution'])
      watch.observe(document.getElementById(id), { childList: true })
  })
  await page.locator('#detailPrompt').evaluate((field) => field.blur())
  expect(await page.evaluate(() => window.labelRewrites)).toBe(0)
})
