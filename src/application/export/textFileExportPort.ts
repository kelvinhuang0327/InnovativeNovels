export interface TextFileExport {
  readonly filename: string
  /** The text itself, or Base64 for an EPUB: the native bridge only carries strings. */
  readonly content: string
  readonly mimeType: 'text/plain' | 'application/json' | 'application/epub+zip'
}

export function encodeBase64(bytes: Uint8Array): string {
  const chunks: string[] = []
  // One call with every byte would exceed the argument limit.
  for (let start = 0; start < bytes.length; start += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + 0x8000)))
  }
  return btoa(chunks.join(''))
}

export type TextFileExportResult =
  | { readonly status: 'downloaded'; readonly filename: string }
  | {
      readonly status: 'saved'
      readonly filename: string
      /** Set when the user picked the location; otherwise the app's own export folder. */
      readonly location?: 'user-selected'
    }
  | { readonly status: 'cancelled' }

export interface TextFileExportPort {
  exportFile(file: TextFileExport): Promise<TextFileExportResult>
}

export function describeFileExport(result: TextFileExportResult): string {
  if (result.status === 'cancelled') return '已取消匯出，原有資料保留。'
  if (result.status === 'saved' && result.location === 'user-selected') {
    return `已將 ${result.filename} 存到你選擇的位置。`
  }
  if (result.status === 'saved') return `已儲存 ${result.filename}。可在「檔案」App 的匯出資料夾查看。`
  return `已開始下載 ${result.filename}。`
}

export const FILE_EXPORT_ERROR = '無法匯出檔案，原有資料保留。請重試。'
