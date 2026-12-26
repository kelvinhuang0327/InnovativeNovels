import type { ClipboardPort } from '../../application/authoring/clipboardPort'

export class BrowserClipboardAdapter implements ClipboardPort {
  private readonly clipboard: Pick<Clipboard, 'writeText'> | undefined

  constructor(clipboard: Pick<Clipboard, 'writeText'> | undefined) {
    this.clipboard = clipboard
  }

  async writeText(text: string): Promise<void> {
    if (!this.clipboard) {
      throw new Error('這個環境無法使用剪貼簿。')
    }

    await this.clipboard.writeText(text)
  }
}
