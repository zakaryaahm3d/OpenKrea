import { expect, test } from '@playwright/test'

// WebKit drops the click if the pressed button's text is replaced under it.
test('leaving the words field keeps the Open in Image label untouched', async ({ page }) => {
  await page.goto('./#3d')
  await expect(page.locator('#meshInfo')).toContainText('triangles')
  await page.locator('#toMesh').fill('A folded map')
  await page.evaluate(() => {
    window.labelRewrites = 0
    new MutationObserver((changes) => { window.labelRewrites += changes.length })
      .observe(document.querySelector('#meshSubmit'), { childList: true })
  })
  await page.getByRole('button', { name: 'Open in Image', exact: true }).click()
  await expect(page.locator('#description')).toHaveValue('A folded map')
  expect(await page.evaluate(() => window.labelRewrites)).toBe(0)
})
