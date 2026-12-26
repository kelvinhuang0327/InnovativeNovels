import { describe, expect, it } from 'vitest'
import type { GeneratedDraft } from '../../domain/authoring/authoringContracts'
import { buildDraftEpub } from './draftEpub'

const options = {
  authorName: ' 林澄 & 友 ',
  draftId: 'project 甲/1',
  modified: new Date('2026-12-26T13:14:15.678Z'),
}
const draft: GeneratedDraft = {
  title: '潮汐 <檔案> & "鐘"',
  categoryLabel: '懸疑',
  chapters: [
    { sequence: 1, title: '第一章：鐘', prose: ['第一段。', '第二段\n同段換行。'] },
    { sequence: 2, title: 'A < B & C', prose: ['一段\n\n編輯後的 <b>另一段</b> &amp; 𠮷🌊'] },
    {
      sequence: 3,
      title: '壞\u0000字\ud800元\u000b',
      prose: ['控\u0008制\ufffe字元\udc00 ]]> <!-- \'"'],
      previousVersion: { title: '舊標題', prose: ['上一版的正文。'] },
    },
  ],
}

interface ZipFile {
  readonly name: string
  readonly method: number
  readonly text: string
  readonly crc: number
}

/** Reads the zip from its directory, as a reader app does. */
function readZip(bytes: Uint8Array): ZipFile[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  let entry = view.getUint32(end + 16, true)
  expect(entry + view.getUint32(end + 12, true)).toBe(end)

  return Array.from({ length: count }, () => {
    expect(view.getUint32(entry, true)).toBe(0x02014b50)
    const nameLength = view.getUint16(entry + 28, true)
    const size = view.getUint32(entry + 24, true)
    expect(view.getUint32(entry + 20, true)).toBe(size)
    const header = view.getUint32(entry + 42, true)
    expect(view.getUint32(header, true)).toBe(0x04034b50)
    const headerName = header + 30
    const name = new TextDecoder().decode(bytes.subarray(entry + 46, entry + 46 + nameLength))
    expect(new TextDecoder().decode(bytes.subarray(headerName, headerName + nameLength))).toBe(name)
    const start = headerName + nameLength + view.getUint16(header + 28, true)
    const file = {
      name,
      method: view.getUint16(entry + 10, true),
      crc: view.getUint32(entry + 16, true),
      text: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start, start + size)),
    }
    entry += 46 + nameLength
    return file
  })
}

function build(source: GeneratedDraft = draft) {
  const epub = buildDraftEpub(source, options)
  if (!epub.ok) throw new Error(epub.message)
  const files = readZip(epub.bytes)
  const parse = (name: string) => {
    const document = new DOMParser().parseFromString(
      files.find((file) => file.name === name)!.text,
      'application/xml',
    )
    expect(document.querySelector('parsererror'), name).toBeNull()
    return document
  }
  return { bytes: epub.bytes, files, parse }
}

describe('draft EPUB', () => {
  it('starts with an uncompressed mimetype that readers can see at a fixed place', () => {
    const { bytes, files } = build()

    expect(files[0]).toMatchObject({ name: 'mimetype', method: 0, text: 'application/epub+zip' })
    expect(new TextDecoder().decode(bytes.subarray(30, 58))).toBe('mimetypeapplication/epub+zip')
    // The published CRC-32 of this exact text.
    expect(files[0].crc).toBe(0x2cab616f)
    expect(files.map(({ name }) => name)).toEqual([
      'mimetype',
      'META-INF/container.xml',
      'EPUB/package.opf',
      'EPUB/nav.xhtml',
      'EPUB/chapter-001.xhtml',
      'EPUB/chapter-002.xhtml',
      'EPUB/chapter-003.xhtml',
    ])
  })

  it('describes the book and lists every file it needs', () => {
    const { files, parse } = build()
    const rootfile = parse('META-INF/container.xml').querySelector('rootfile')
    expect(rootfile?.getAttribute('full-path')).toBe('EPUB/package.opf')

    const opf = parse('EPUB/package.opf')
    const text = (selector: string) => opf.getElementsByTagName(selector)[0]?.textContent
    expect(opf.documentElement.getAttribute('version')).toBe('3.0')
    expect(text('dc:title')).toBe('潮汐 <檔案> & "鐘"')
    expect(text('dc:creator')).toBe('林澄 & 友')
    expect(text('dc:language')).toBe('zh-Hant')
    expect(text('dc:identifier')).toBe('urn:innovative-novels:draft:project%20%E7%94%B2%2F1')
    expect(opf.querySelector('meta[property="dcterms:modified"]')?.textContent).toBe(
      '2026-12-26T13:14:15Z',
    )

    const items = [...opf.querySelectorAll('item')]
    expect(items.map((item) => `EPUB/${item.getAttribute('href')}`)).toEqual(
      files.slice(3).map(({ name }) => name),
    )
    expect(items[0].getAttribute('properties')).toBe('nav')
    expect([...opf.querySelectorAll('itemref')].map((ref) => ref.getAttribute('idref'))).toEqual(
      items.slice(1).map((item) => item.id),
    )
  })

  it('gives every chapter one page and one entry in the table of contents', () => {
    const { parse } = build()
    const links = [...parse('EPUB/nav.xhtml').querySelectorAll('nav li a')]

    expect(links.map((link) => link.textContent)).toEqual([
      '第一章：鐘',
      '第 2 章：A < B & C',
      '第 3 章：壞字元',
    ])
    for (const link of links) {
      const page = parse(`EPUB/${link.getAttribute('href')}`)
      expect(page.querySelector('h1')?.textContent).toBe(link.textContent)
    }
  })

  it('keeps paragraphs and escapes special characters', () => {
    const { files, parse } = build()
    const paragraphs = (chapter: number) =>
      [...parse(`EPUB/chapter-00${chapter}.xhtml`).querySelectorAll('p')]

    expect(paragraphs(1).map((p) => p.textContent)).toEqual(['第一段。', '第二段同段換行。'])
    expect(paragraphs(1)[1].querySelectorAll('br')).toHaveLength(1)
    expect(paragraphs(2).map((p) => p.textContent)).toEqual([
      '一段',
      '編輯後的 <b>另一段</b> &amp; 𠮷🌊',
    ])
    expect(paragraphs(2)[1].children).toHaveLength(0)
    expect(paragraphs(3).map((p) => p.textContent)).toEqual(['控制字元 ]]> <!-- \'"'])
    expect(files.map(({ text }) => text).join()).not.toContain('上一版的正文')
  })

  it('names an unnamed author instead of leaving the field out', () => {
    const epub = buildDraftEpub(draft, { ...options, authorName: '  ' })
    expect(epub.ok && readZip(epub.bytes)[2].text).toContain('<dc:creator>未署名</dc:creator>')
  })

  it.each([
    ['no chapters', { chapters: [] }, '至少需要一個章節'],
    ['no title', { title: ' ' }, '必須有標題'],
    ['an empty chapter', { chapters: [{ sequence: 1, title: '一', prose: [' '] }] }, '必須有內容'],
  ])('refuses a draft with %s', (_, change, reason) => {
    expect(buildDraftEpub({ ...draft, ...change }, options)).toEqual({
      ok: false,
      message: expect.stringContaining(reason),
    })
  })
})
