import { expect, test } from '@playwright/test'

test('a timeline layer takes the first press after typing a pivot', async ({ page }) => {
  await page.goto('./#motion-studio')
  await expect(page.locator('.motionStudio [role=status]')).toContainText('24 fps')
  const layers = page.locator('.motionTrack > button')
  const other = layers.and(page.locator('[aria-pressed=false]')).first()
  const name = await other.textContent()
  await page.evaluate(() => document.querySelectorAll('.motionStudio details').forEach((panel) => { panel.open = true }))
  await page.getByLabel('Pivot X', { exact: true }).fill('7')
  await other.click()
  await expect(layers.filter({ hasText: name })).toHaveAttribute('aria-pressed', 'true')
})

// Chromium keeps the click for rewritten text, so also watch for the rewrite WebKit drops.
test('typing a pivot leaves the track tab and transport buttons in place', async ({ page }) => {
  await page.goto('./#motion-studio')
  await expect(page.locator('.motionStudio [role=status]')).toContainText('24 fps')
  await page.evaluate(() => document.querySelectorAll('.motionStudio details').forEach((panel) => { panel.open = true }))
  await page.getByLabel('Pivot X', { exact: true }).fill('7')
  await page.evaluate(() => {
    window.rewrites = 0
    const watch = new MutationObserver((changes) => { window.rewrites += changes.length })
    for (const button of [document.querySelector('.motionStudio [data-play]'),
      document.querySelector('[aria-label="Fit canvas"]')]) watch.observe(button, { childList: true })
    watch.observe(document.querySelector('.soundTabs'), { childList: true, subtree: true })
  })
  await page.locator('#description, .motionStudio').first().click({ position: { x: 2, y: 2 } })
  expect(await page.evaluate(() => window.rewrites)).toBe(0)
})
