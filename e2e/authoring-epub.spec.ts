import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createEmptyAuthoringSession } from '../src/application/authoring/authoringSessionDefaults'
import { evaluateDraftQuality } from '../src/domain/authoring/qualityEvaluator'
import { serializeAuthoringSession } from '../src/infrastructure/persistence/localStorageAuthoringSessionRepository'

test('a draft downloads as an EPUB whose pages the browser can read', async ({ page }, testInfo) => {
  const generated = {
    title: '合成電子書',
    categoryLabel: '測試',
    chapters: [1, 2].map((sequence) => ({
      sequence,
      title: `合成標題 ${sequence} <&>`,
      prose: [`第 ${sequence} 章第一段 <b>&amp;</b>。`, `第 ${sequence} 章第二段。`],
    })),
  }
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
  await page.addInitScript((store) => {
    localStorage.setItem('innovative-novels:authoring-projects:v1', JSON.stringify(store))
  }, store)
  await page.goto('/')
  await page.getByRole('button', { name: '開啟創作預覽' }).click()

  const group = page.getByRole('group', { name: '電子書檔案匯出' })
  const button = group.getByRole('button', { name: '匯出 EPUB 電子書' })
  await button.scrollIntoViewIfNeeded()
  const downloadEvent = page.waitForEvent('download', { timeout: 8_000 })
  await button.click()
  const download = await downloadEvent
  expect(download.suggestedFilename()).toBe('合成電子書.epub')
  await expect(group.getByRole('status')).toHaveText('已開始下載 合成電子書.epub。')
  const path = testInfo.outputPath('synthetic.epub')
  await download.saveAs(path)

  const file = await readFile(path)
  expect(file.subarray(30, 58).toString()).toBe('mimetypeapplication/epub+zip')
  // Nothing is compressed, so every page can be read straight from the file.
  const pages = file.toString('utf8').match(/<\?xml[\s\S]*?<\/html>/g) ?? []
  expect(pages.filter((text) => text.includes('epub:type="chapter"'))).toHaveLength(2)
  const headings = await page.evaluate(
    (texts) =>
      texts.map((text) => {
        const document = new DOMParser().parseFromString(text, 'application/xhtml+xml')
        return document.querySelector('parsererror') ? 'invalid' : document.querySelector('h1')?.textContent
      }),
    pages.map((text) => text.slice(text.lastIndexOf('<?xml'))),
  )
  expect(headings).toEqual(['目錄', '第 1 章：合成標題 1 <&>', '第 2 章：合成標題 2 <&>'])
})
