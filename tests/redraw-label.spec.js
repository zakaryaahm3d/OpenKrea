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
