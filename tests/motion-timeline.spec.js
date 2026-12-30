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
