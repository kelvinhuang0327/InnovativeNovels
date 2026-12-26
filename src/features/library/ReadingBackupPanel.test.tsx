import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TextFileExport, TextFileExportPort } from '../../application/export/textFileExportPort'
import { ReadingBackupService } from '../../application/reading/readingRestore'
import { StaticContentRepository } from '../../infrastructure/content/staticContentRepository'
import { LocalStorageBookShelfRepository } from '../../infrastructure/persistence/localStorageBookShelfRepository'
import { LocalStorageReaderPreferencesRepository } from '../../infrastructure/persistence/localStorageReaderPreferencesRepository'
import { LocalStorageReadingDataStore } from '../../infrastructure/persistence/localStorageReadingDataStore'
import { ResilientBrowserStorage } from '../../infrastructure/persistence/resilientBrowserStorage'
import { ReadingBackupPanel } from './ReadingBackupPanel'

const content = new StaticContentRepository()
const [first] = content.listBooks()
const shelf = new LocalStorageBookShelfRepository(window.localStorage)
const preferences = new LocalStorageReaderPreferencesRepository(window.localStorage)

function renderPanel(exportFile?: TextFileExportPort['exportFile']) {
  const exported: TextFileExport[] = []
  const onRestored = vi.fn()
  render(
    <ReadingBackupPanel
      onRestored={onRestored}
      readingBackup={
        new ReadingBackupService(
          new LocalStorageReadingDataStore(
            new ResilientBrowserStorage(() => window.localStorage),
          ),
          content,
        )
      }
      textFileExportPort={{
        exportFile:
          exportFile ??
          (async (file) => {
            exported.push(file)
            return { status: 'downloaded', filename: file.filename }
          }),
      }}
    />,
  )
  return { exported, onRestored }
}

const clickButton = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }))

function chooseFile(raw: string) {
  fireEvent.change(screen.getByLabelText('選擇閱讀資料備份檔'), {
    target: { files: [new File([raw], 'backup.json', { type: 'application/json' })] },
  })
}

async function backUpThenClear() {
  const { exported, onRestored } = renderPanel()
  clickButton('備份閱讀資料')
  await screen.findByText(/已開始下載 innovative-novels-reading-backup-/)
  window.localStorage.clear()
  return { raw: exported[0].content, onRestored }
}

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ReadingBackupPanel', () => {
  it('previews before writing, then restores only after confirmation', async () => {
    shelf.add(first.book.id)
    shelf.add('book-removed-from-library')
    const { raw, onRestored } = await backUpThenClear()

    chooseFile(raw)
    const preview = await screen.findByRole('region', { name: '還原預覽' })

    expect(within(preview).getByRole('row', { name: '書架 1 0 1 0' })).toBeInTheDocument()
    expect(
      within(preview).getByText('書架｜book-removed-from-library：書庫裡已沒有這本書'),
    ).toBeInTheDocument()
    expect(window.localStorage).toHaveLength(0)

    clickButton('確認還原')

    expect(screen.getByRole('status')).toHaveTextContent(
      '還原完成：新增 1 筆、更新 0 筆、略過 1 筆、已有 1 筆。',
    )
    expect(shelf.list()).toEqual([first.book.id])
    expect(onRestored).toHaveBeenCalledOnce()
    expect(screen.queryByRole('region', { name: '還原預覽' })).not.toBeInTheDocument()

    chooseFile(raw)
    await screen.findByText('沒有需要還原的資料。')
    expect(screen.getByRole('button', { name: '確認還原' })).toBeDisabled()
  })

  it('writes nothing when the preview is cancelled', async () => {
    shelf.add(first.book.id)
    const { raw, onRestored } = await backUpThenClear()

    chooseFile(raw)
    await screen.findByRole('region', { name: '還原預覽' })
    clickButton('取消還原')

    expect(window.localStorage).toHaveLength(0)
    expect(onRestored).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '還原閱讀資料' })).toHaveFocus()
  })

  it('overwrites preferences only when the reader ticks the box', async () => {
    const dark = { ...preferences.load(), theme: 'dark' as const }
    preferences.save(dark)
    const { raw } = await backUpThenClear()

    chooseFile(raw)
    const box = await screen.findByRole('checkbox', { name: '用備份的閱讀設定覆蓋目前設定' })
    expect(box).not.toBeChecked()
    expect(screen.getByRole('button', { name: '確認還原' })).toBeDisabled()

    fireEvent.click(box)
    clickButton('確認還原')

    expect(preferences.load()).toEqual(dark)
  })

  it.each([
    ['broken JSON', '{', /有效的 JSON/],
    ['an unknown version', '{"format":"innovative-novels.reading-backup","version":99}', /不支援/],
  ])('keeps existing data and explains a file with %s', async (_name, raw, message) => {
    shelf.add(first.book.id)
    renderPanel()

    chooseFile(raw)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(message)
    expect(alert).toHaveTextContent('原有資料保留')
    expect(shelf.list()).toEqual([first.book.id])
  })

  it('keeps existing data when storage is full', async () => {
    shelf.add(first.book.id)
    const { raw } = await backUpThenClear()
    chooseFile(raw)
    await screen.findByRole('region', { name: '還原預覽' })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })

    clickButton('確認還原')

    expect(screen.getByRole('alert')).toHaveTextContent('沒有還原任何資料')
    expect(window.localStorage).toHaveLength(0)
  })

  it('reports a failed export', async () => {
    renderPanel(() => Promise.reject(new Error('unavailable')))

    clickButton('備份閱讀資料')

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('無法匯出檔案'),
    )
  })
})
