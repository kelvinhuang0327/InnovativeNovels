import { expect, test, type Page } from '@playwright/test'
import { createEmptyAuthoringSession } from '../src/application/authoring/authoringSessionDefaults'
import { evaluateDraftQuality } from '../src/domain/authoring/qualityEvaluator'
import { serializeAuthoringSession } from '../src/infrastructure/persistence/localStorageAuthoringSessionRepository'

const storageKey = 'innovative-novels:authoring-projects:v1'
const generated = {
  title: '合成重寫草稿',
  categoryLabel: '測試',
  chapters: [1, 2, 3].map((sequence) => ({
    sequence,
    title: `合成標題 ${sequence}`,
    prose: Array.from({ length: 5 }, (_, index) => `第 ${sequence} 章第 ${index + 1} 段。`.repeat(12)),
  })),
}

async function openAuthoring(page: Page) {
  await page.getByRole('button', { name: '開啟創作預覽' }).click()
  await expect(page.getByLabel('草稿標題')).toHaveValue(generated.title)
}

const savedChapters = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? '{}').projects[0].session.draft.chapters,
    storageKey,
  )

test('one chapter is compared, replaced, kept over a reload and restored', async ({ page }, testInfo) => {
  const session = {
    ...createEmptyAuthoringSession(),
    draft: { ...generated, status: 'DRAFT' as const, quality: evaluateDraftQuality(generated) },
  }
  const store = {
    schemaVersion: 1,
    activeProjectId: 'synthetic',
    projects: [
      { projectId: 'synthetic', name: '合成專案', session: JSON.parse(serializeAuthoringSession(session)) },
    ],
  }
  await page.addInitScript(({ store, storageKey }) => {
    if (!localStorage.getItem(storageKey)) localStorage.setItem(storageKey, JSON.stringify(store))
  }, { store, storageKey })
  await page.goto('/')
  await openAuthoring(page)

  await page.getByLabel('要重寫的章節').selectOption('2')
  await page.getByRole('button', { name: '產生重寫提示' }).click()
  await expect(page.getByLabel('產生的重寫提示')).toHaveValue(/Rewrite only chapter 2/)

  const paste = page.getByLabel('重寫結果的 JSON')
  const rewrite = (sequence: number) =>
    JSON.stringify({
      chapters: [{ sequence, title: '合成標題 2', prose: `${generated.chapters[1].prose[0]}\n\n${'新的段落。'.repeat(30)}` }],
    })
  await paste.fill(rewrite(3))
  await page.getByRole('button', { name: '檢查並對照' }).click()
  await expect(page.getByRole('alert')).toContainText('章號不對')
  expect(await savedChapters(page)).toEqual(generated.chapters)

  await paste.fill(rewrite(2))
  await page.getByRole('button', { name: '檢查並對照' }).click()
  const comparison = page.getByRole('region', { name: '第 2 章新舊對照' })
  await expect(comparison.locator('del')).toHaveCount(4)
  await expect(comparison.locator('ins')).toHaveCount(1)
  const width = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }))
  expect(width.page).toBeLessThanOrEqual(width.viewport + 1)
  await comparison.scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('chapter-rewrite-comparison.png') })
  await comparison.getByRole('button', { name: '確認取代第 2 章' }).click()
  await expect(page.getByText('已取代第 2 章，其他章節沒有變更。')).toBeVisible()

  await page.reload()
  await openAuthoring(page)
  const replaced = await savedChapters(page)
  expect(replaced[1].prose[1]).toBe('新的段落。'.repeat(30))
  expect([replaced[0], replaced[2]]).toEqual([generated.chapters[0], generated.chapters[2]])

  await page.getByLabel('要重寫的章節').selectOption('2')
  await page.getByRole('button', { name: '還原第 2 章的上一版' }).click()
  await expect(page.getByText('已還原第 2 章的上一版。')).toBeVisible()
  expect((await savedChapters(page))[1].prose).toEqual(generated.chapters[1].prose)
})
