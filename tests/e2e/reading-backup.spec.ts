import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const NOTE = '備份驗收筆記：第一行\n第二行 😀'

async function openLibrary(page: Page) {
  await page
    .getByRole('navigation', { name: '主要導覽' })
    .getByRole('button', { name: '我的書架' })
    .click()
  await expect(page.getByRole('heading', { level: 1, name: '我的書架' })).toBeVisible()
}

/** Everything saved for the reader, without the open-chapter pointer a backup leaves out. */
function savedReadingData(page: Page) {
  return page.evaluate(() =>
    Object.fromEntries(
      Object.entries({ ...localStorage })
        .filter(([key]) => !key.includes(':active-reader-session:'))
        .sort(([left], [right]) => left.localeCompare(right)),
    ),
  )
}

test('reading data survives backup, a cleared browser, restore and reload', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByLabel('搜尋小說').fill('潮汐之城')
  await page.getByRole('button', { name: '查看書籍', exact: true }).click()
  await page.getByRole('button', { name: '加入書架' }).click()
  await page.getByRole('button', { name: '開始閱讀' }).click()
  await expect(page.getByRole('region', { name: '閱讀器' })).toBeVisible()
  await page.getByRole('button', { name: '加入章節書籤' }).click()
  await page.getByRole('button', { name: '本章筆記' }).click()
  await page.getByLabel('筆記內容').fill(NOTE)
  await page.getByRole('button', { name: '儲存筆記' }).click()
  await page.getByRole('button', { name: '閱讀設定', exact: true }).click()
  await page.getByRole('radio', { name: '護眼' }).click()
  await page.getByRole('button', { name: '關閉閱讀設定' }).click()
  await page.getByRole('button', { name: '返回作品' }).first().click()
  await page.getByRole('button', { name: '返回書庫' }).click()

  await openLibrary(page)
  const before = await savedReadingData(page)
  expect(Object.keys(before)).toHaveLength(6)
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '備份閱讀資料' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^innovative-novels-reading-backup-\d{4}-\d\d-\d\d\.json$/)
  const path = testInfo.outputPath('reading-backup.json')
  await download.saveAs(path)
  expect(JSON.parse(await readFile(path, 'utf8')).data.notes[0].content).toBe(NOTE)

  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await openLibrary(page)
  await expect(page.getByText('還沒有章節書籤。')).toBeVisible()

  const choosing = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '還原閱讀資料' }).click()
  await (await choosing).setFiles(path)
  const preview = page.getByRole('region', { name: '還原預覽' })
  await expect(preview.getByText(/新增 5 筆、更新 0 筆、略過 1 筆/)).toBeVisible()
  expect(await savedReadingData(page)).toEqual({})
  await preview.getByRole('checkbox', { name: '用備份的閱讀設定覆蓋目前設定' }).check()
  await preview.getByRole('button', { name: '確認還原' }).click()
  await expect(page.getByText(/還原完成：新增 5 筆、更新 1 筆、略過 0 筆/)).toBeVisible()
  expect(await savedReadingData(page)).toEqual(before)

  await page.reload()
  expect(await savedReadingData(page)).toEqual(before)
  await openLibrary(page)
  await expect(page.getByText('備份驗收筆記：第一行')).toBeVisible()
  await expect(page.getByRole('button', { name: '移出書架' })).toBeVisible()

  await page.getByLabel('選擇閱讀資料備份檔').setInputFiles(path)
  await expect(page.getByText('沒有需要還原的資料。')).toBeVisible()
  await page.getByRole('button', { name: '取消還原' }).click()

  await page.getByRole('button', { name: '繼續閱讀' }).first().click()
  await expect(page.getByRole('region', { name: '閱讀器' })).toHaveAttribute('data-theme', 'sepia')
  await expect(page.getByRole('button', { name: '移除章節書籤' })).toBeVisible()
})
