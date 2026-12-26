import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeFileExport, encodeBase64 } from '../../application/export/textFileExportPort'
import { PlatformTextFileExportAdapter } from './platformTextFileExportAdapter'

const file = { filename: 'reading-data.txt', content: '合成筆記\n第二行', mimeType: 'text/plain' as const }

describe('Platform file export', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('passes exact UTF-8 content and filename to iOS and respects cancellation', async () => {
    const native = { exportFile: vi.fn(async () => ({ status: 'cancelled' as const })) }
    const createURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL: createURL })
    const adapter = new PlatformTextFileExportAdapter(native, () => 'ios')
    expect(await adapter.exportFile(file)).toEqual({ status: 'cancelled' })
    expect(native.exportFile).toHaveBeenCalledWith(file)
    expect(createURL).not.toHaveBeenCalled()
  })

  it('propagates native failure and allows a later successful export', async () => {
    const native = { exportFile: vi.fn()
      .mockRejectedValueOnce(new Error('disk failure'))
      .mockResolvedValueOnce({ status: 'saved', filename: file.filename }) }
    const adapter = new PlatformTextFileExportAdapter(native, () => 'ios')
    await expect(adapter.exportFile(file)).rejects.toThrow('disk failure')
    expect(await adapter.exportFile(file)).toEqual({ status: 'saved', filename: file.filename })
  })

  it.each([
    [
      { status: 'saved', filename: 'reading-data (1).txt', location: 'user-selected' },
      '已將 reading-data (1).txt 存到你選擇的位置。',
    ],
    [{ status: 'cancelled' }, '已取消匯出，原有資料保留。'],
  ] as const)('hands Android exports to the native plugin and reports %o', async (result, message) => {
    const native = { exportFile: vi.fn(async () => result) }
    const createURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL: createURL })
    const outcome = await new PlatformTextFileExportAdapter(native, () => 'android').exportFile(file)
    expect(outcome).toEqual(result)
    expect(describeFileExport(outcome)).toBe(message)
    expect(native.exportFile).toHaveBeenCalledWith(file)
    expect(createURL).not.toHaveBeenCalled()
  })

  it('carries every byte of an EPUB, as Base64 to native and as a file on the web', async () => {
    // Longer than one Base64 chunk, and never valid UTF-8.
    const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => index % 256)
    const epub = {
      filename: '潮汐.epub',
      content: encodeBase64(bytes),
      mimeType: 'application/epub+zip' as const,
    }
    const native = { exportFile: vi.fn(async () => ({ status: 'cancelled' as const })) }
    for (const platform of ['ios', 'android']) {
      await new PlatformTextFileExportAdapter(native, () => platform).exportFile(epub)
      expect(native.exportFile).toHaveBeenLastCalledWith(epub)
    }

    const blobs: Blob[] = []
    vi.stubGlobal('URL', {
      createObjectURL: (blob: Blob) => { blobs.push(blob); return 'blob:epub' },
      revokeObjectURL: vi.fn(),
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await new PlatformTextFileExportAdapter(undefined, () => 'web').exportFile(epub)
    expect(blobs[0].type).toBe('application/epub+zip')
    const written = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.readAsArrayBuffer(blobs[0])
    })
    expect(Buffer.from(written).equals(Buffer.from(bytes))).toBe(true)
  })

  it('propagates an Android failure and allows a later export', async () => {
    const native = { exportFile: vi.fn()
      .mockRejectedValueOnce(new Error('The file could not be saved.'))
      .mockResolvedValueOnce({ status: 'cancelled' }) }
    const adapter = new PlatformTextFileExportAdapter(native, () => 'android')
    await expect(adapter.exportFile(file)).rejects.toThrow('could not be saved')
    expect(await adapter.exportFile(file)).toEqual({ status: 'cancelled' })
  })

  it('cleans up the browser object URL even when download fails', async () => {
    const revoke = vi.fn()
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:export-test'), revokeObjectURL: revoke })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { throw new Error('blocked') })
    const adapter = new PlatformTextFileExportAdapter(undefined, () => 'web')
    await expect(adapter.exportFile(file)).rejects.toThrow('blocked')
    expect(revoke).toHaveBeenCalledWith('blob:export-test')
    expect(document.querySelector('a[download]')).toBeNull()
  })

  it('reports unsupported native platforms without claiming a download', async () => {
    const native = { exportFile: vi.fn() }
    const adapter = new PlatformTextFileExportAdapter(native, () => 'electron')
    await expect(adapter.exportFile(file)).rejects.toThrow('unavailable')
    expect(native.exportFile).not.toHaveBeenCalled()
  })
})
