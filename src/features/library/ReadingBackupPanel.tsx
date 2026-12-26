import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import {
  describeFileExport,
  FILE_EXPORT_ERROR,
  type TextFileExportPort,
} from '../../application/export/textFileExportPort'
import type { ReadingBackup } from '../../application/reading/readingBackup'
import type {
  ReadingBackupService,
  RestoreCounts,
  RestorePlan,
} from '../../application/reading/readingRestore'
import { JSON_FILE_ACCEPT } from '../../infrastructure/export/jsonFileAccept'

interface ReadingBackupPanelProps {
  readonly readingBackup: ReadingBackupService
  readonly textFileExportPort: TextFileExportPort
  readonly onRestored?: () => void
}

interface Preview {
  readonly backup: ReadingBackup
  readonly overwritePreferences: boolean
  readonly plan: RestorePlan
}

type Feedback = { readonly role: 'status' | 'alert'; readonly text: string }

function describeCounts({ added, updated, skipped, same }: RestoreCounts) {
  return `新增 ${added} 筆、更新 ${updated} 筆、略過 ${skipped} 筆、已有 ${same} 筆`
}

export function ReadingBackupPanel({
  readingBackup,
  textFileExportPort,
  onRestored,
}: ReadingBackupPanelProps) {
  const [isBusy, setIsBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()
  const [preview, setPreview] = useState<Preview>()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const restoreButtonRef = useRef<HTMLButtonElement>(null)
  const previewHeadingRef = useRef<HTMLHeadingElement>(null)
  const isPreviewOpen = preview !== undefined

  useEffect(() => {
    if (isPreviewOpen) previewHeadingRef.current?.focus()
  }, [isPreviewOpen])

  function showPreview(backup: ReadingBackup, overwritePreferences: boolean) {
    setPreview({
      backup,
      overwritePreferences,
      plan: readingBackup.preview(backup, { overwritePreferences }),
    })
  }

  function closePreview() {
    setPreview(undefined)
    restoreButtonRef.current?.focus()
  }

  async function handleBackup() {
    setIsBusy(true)
    setFeedback(undefined)
    try {
      const outcome = await textFileExportPort.exportFile(
        readingBackup.createFile(),
      )
      setFeedback({ role: 'status', text: describeFileExport(outcome) })
    } catch {
      setFeedback({ role: 'alert', text: FILE_EXPORT_ERROR })
    } finally {
      setIsBusy(false)
    }
  }

  async function handleFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return

    setIsBusy(true)
    setFeedback(undefined)
    setPreview(undefined)
    const opened = await readingBackup.open(file)
    // Choosing the same file again must trigger another change event.
    input.value = ''
    setIsBusy(false)

    if (opened.ok) {
      showPreview(opened.backup, false)
    } else {
      setFeedback({
        role: 'alert',
        text: `${opened.message}沒有還原任何資料，原有資料保留。`,
      })
    }
  }

  function handleConfirm({ backup, overwritePreferences }: Preview) {
    const result = readingBackup.restore(backup, { overwritePreferences })
    closePreview()

    if (result.ok) {
      setFeedback({
        role: 'status',
        text: `還原完成：${describeCounts(result.plan.totals)}。`,
      })
    } else {
      setFeedback({ role: 'alert', text: result.message })
    }
    onRestored?.()
  }

  const totals = preview?.plan.totals
  const hasChanges =
    totals !== undefined && totals.added + totals.updated > 0
  const preferencesPlan = preview?.plan.sections.find(
    ({ section }) => section === 'preferences',
  )
  const canOverwritePreferences =
    preview?.backup.data.preferences !== undefined &&
    preferencesPlan?.same === 0

  return (
    <section
      aria-labelledby="reading-backup-heading"
      className="library-section"
    >
      <p className="section-kicker">換裝置也能接著讀</p>
      <h2 className="section-heading" id="reading-backup-heading">
        備份與還原
      </h2>
      <p>
        閱讀資料只存在這台裝置。備份檔包含書架、閱讀進度、最近閱讀、書籤、章節筆記和閱讀設定；檔案沒有加密，請自行妥善保管。
      </p>
      <div className="library-book-actions">
        <button
          disabled={isBusy}
          type="button"
          onClick={() => void handleBackup()}
        >
          備份閱讀資料
        </button>
        <button
          ref={restoreButtonRef}
          className="button-secondary"
          disabled={isBusy}
          type="button"
          onClick={() => fileInputRef.current?.click()}
        >
          還原閱讀資料
        </button>
        <input
          ref={fileInputRef}
          accept={JSON_FILE_ACCEPT}
          aria-label="選擇閱讀資料備份檔"
          hidden
          type="file"
          onChange={(event) => void handleFileChosen(event)}
        />
      </div>

      {feedback && <p role={feedback.role}>{feedback.text}</p>}

      {preview && (
        <section
          aria-labelledby="reading-backup-preview-heading"
          className="reading-backup-preview"
        >
          <h3
            ref={previewHeadingRef}
            id="reading-backup-preview-heading"
            tabIndex={-1}
          >
            還原預覽
          </h3>
          {preview.backup.exportedAt && (
            <p>
              備份時間：
              {new Date(preview.backup.exportedAt).toLocaleString('zh-TW')}
            </p>
          )}
          <p>{describeCounts(preview.plan.totals)}。確認後才會寫入。</p>
          <table>
            <thead>
              <tr>
                <th scope="col">項目</th>
                <th scope="col">新增</th>
                <th scope="col">更新</th>
                <th scope="col">略過</th>
                <th scope="col">已有</th>
              </tr>
            </thead>
            <tbody>
              {preview.plan.sections.map((section) => (
                <tr key={section.section}>
                  <th scope="row">{section.label}</th>
                  <td>{section.added}</td>
                  <td>{section.updated}</td>
                  <td>{section.skipped}</td>
                  <td>{section.same}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {preview.plan.skipped.length > 0 && (
            <>
              <h4 id="reading-backup-skipped-heading">略過的項目</h4>
              <ul
                aria-labelledby="reading-backup-skipped-heading"
                className="reading-backup-skipped"
                tabIndex={0}
              >
                {preview.plan.skipped.map((record, index) => (
                  <li key={index}>
                    {record.section}｜{record.title}：{record.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
          {canOverwritePreferences && (
            <label>
              <input
                checked={preview.overwritePreferences}
                type="checkbox"
                onChange={(event) =>
                  showPreview(preview.backup, event.target.checked)
                }
              />{' '}
              用備份的閱讀設定覆蓋目前設定
            </label>
          )}
          {!hasChanges && <p>沒有需要還原的資料。</p>}
          <div className="library-book-actions">
            <button
              disabled={!hasChanges}
              type="button"
              onClick={() => handleConfirm(preview)}
            >
              確認還原
            </button>
            <button
              className="button-secondary"
              type="button"
              onClick={closePreview}
            >
              取消還原
            </button>
          </div>
        </section>
      )}
    </section>
  )
}
