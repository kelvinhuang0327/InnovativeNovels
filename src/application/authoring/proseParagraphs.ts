/** Splits pasted or typed prose into paragraphs at blank lines. */
export function proseToParagraphs(prose: string): readonly string[] {
  return prose
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
}
