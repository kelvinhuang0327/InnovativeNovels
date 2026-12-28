import { Capacitor, registerPlugin } from '@capacitor/core'
import type {
  TextFileExport,
  TextFileExportPort,
  TextFileExportResult,
} from '../../application/export/textFileExportPort'

interface NativeExportPlugin {
  exportFile(file: TextFileExport): Promise<TextFileExportResult>
}

const nativeExport = registerPlugin<NativeExportPlugin>('LocalFileExport')

export class PlatformTextFileExportAdapter implements TextFileExportPort {
  private readonly native: NativeExportPlugin
  private readonly platform: () => string

  constructor(
    native: NativeExportPlugin = nativeExport,
    platform: () => string = () => Capacitor.getPlatform(),
  ) {
    this.native = native
    this.platform = platform
  }

  async exportFile(file: TextFileExport): Promise<TextFileExportResult> {
    const platform = this.platform()
    if (platform === 'ios' || platform === 'android') return this.native.exportFile(file)
    // Never claim a WebView download succeeded on a platform without the native plugin.
    if (platform !== 'web') throw new Error('Native file export unavailable')
    const blob =
      file.mimeType === 'application/epub+zip'
        ? new Blob([Uint8Array.from(atob(file.content), (byte) => byte.charCodeAt(0))], {
            type: file.mimeType,
          })
        : new Blob([file.content], { type: `${file.mimeType};charset=utf-8` })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = file.filename
    anchor.rel = 'noopener'
    anchor.hidden = true
    try {
      document.body.appendChild(anchor)
      anchor.click()
      return { status: 'downloaded', filename: file.filename }
    } finally {
      anchor.remove()
      URL.revokeObjectURL(url)
    }
  }
}

export const defaultTextFileExportPort = new PlatformTextFileExportAdapter()
