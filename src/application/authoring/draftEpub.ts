import type { DraftChapter, GeneratedDraft } from '../../domain/authoring/authoringContracts'
import { evaluateDraftQuality } from '../../domain/authoring/qualityEvaluator'
import { createStoredZip } from '../export/storedZip'
import { proseToParagraphs } from './proseParagraphs'

export const UNNAMED_AUTHOR = '未署名'
const LANGUAGE = 'zh-Hant'

export interface DraftEpubOptions {
  readonly authorName: string
  /** Stays the same for one draft, so readers replace the book instead of adding another. */
  readonly draftId: string
  readonly modified: Date
}

export type DraftEpubResult =
  | { readonly ok: true; readonly bytes: Uint8Array<ArrayBuffer> }
  | { readonly ok: false; readonly message: string }

/** Escapes text for XML and drops characters that XML cannot hold at all. */
function xml(text: string): string {
  return text
    .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function chapterName({ sequence, title }: DraftChapter): string {
  const name = title.trim()
  return /^第.{1,8}[章回]/u.test(name) ? name : `第 ${sequence} 章：${name}`
}

function xhtml(title: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${LANGUAGE}" xml:lang="${LANGUAGE}">
<head><meta charset="UTF-8"/><title>${xml(title)}</title></head>
<body>
${body}
</body>
</html>
`
}

function chapterPage(chapter: DraftChapter): string {
  const name = chapterName(chapter)
  const paragraphs = proseToParagraphs(chapter.prose.join('\n\n')).map(
    (paragraph) => `<p>${xml(paragraph).replace(/\n/g, '<br/>')}</p>`,
  )
  return xhtml(
    name,
    `<section epub:type="chapter">\n<h1>${xml(name)}</h1>\n${paragraphs.join('\n')}\n</section>`,
  )
}

/** Turns a draft without hard failures into an EPUB 3 book. */
export function buildDraftEpub(
  draft: GeneratedDraft,
  { authorName, draftId, modified }: DraftEpubOptions,
): DraftEpubResult {
  const { hardFailures } = evaluateDraftQuality(draft)
  if (hardFailures.length > 0) {
    return { ok: false, message: hardFailures.map(({ message }) => message).join(' ') }
  }

  const title = draft.title.trim()
  const pages = draft.chapters.map((chapter) => {
    const id = `chapter-${String(chapter.sequence).padStart(3, '0')}`
    return { id, file: `${id}.xhtml`, name: chapterName(chapter), content: chapterPage(chapter) }
  })
  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`
  const packageDocument = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${LANGUAGE}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book-id">urn:innovative-novels:draft:${encodeURIComponent(draftId)}</dc:identifier>
<dc:title>${xml(title)}</dc:title>
<dc:creator>${xml(authorName.trim() || UNNAMED_AUTHOR)}</dc:creator>
<dc:language>${LANGUAGE}</dc:language>
<dc:subject>${xml(draft.categoryLabel.trim())}</dc:subject>
<meta property="dcterms:modified">${modified.toISOString().slice(0, 19)}Z</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${pages.map(({ id, file }) => `<item id="${id}" href="${file}" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest>
<spine>
${pages.map(({ id }) => `<itemref idref="${id}"/>`).join('\n')}
</spine>
</package>
`
  const navigation = xhtml(
    title,
    `<nav epub:type="toc" id="toc">
<h1>目錄</h1>
<ol>
${pages.map(({ file, name }) => `<li><a href="${file}">${xml(name)}</a></li>`).join('\n')}
</ol>
</nav>`,
  )

  const files: readonly (readonly [string, string])[] = [
    // Readers identify the format by this being first and uncompressed.
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', container],
    ['EPUB/package.opf', packageDocument],
    ['EPUB/nav.xhtml', navigation],
    ...pages.map(({ file, content }) => [`EPUB/${file}`, content] as const),
  ]
  const encoder = new TextEncoder()
  return {
    ok: true,
    bytes: createStoredZip(
      files.map(([name, content]) => ({ name, data: encoder.encode(content) })),
      modified,
    ),
  }
}
