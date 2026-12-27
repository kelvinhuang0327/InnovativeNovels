import { expect, test } from '@playwright/test'

test('the authoring screen can be retried after its code failed to load', async ({ page }) => {
  await page.goto('/')
  const code = /\/AuthoringPreviewScreen[^/]*$/
  await page.route(code, (route) => route.abort())
  await page.getByRole('button', { name: '開啟創作預覽' }).click()
  await expect(page.getByRole('alert')).toContainText('無法載入創作預覽')

  await page.unroute(code)
  await page.getByRole('button', { name: '重試' }).click()
  await expect(page.getByLabel('故事前提')).toBeVisible()
  await page.getByRole('button', { name: '返回閱讀目錄' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '探索故事' })).toBeVisible()
})
