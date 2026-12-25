export type FontScale = 'small' | 'medium' | 'large' | 'extra-large'
export type LineSpacing = 'compact' | 'comfortable' | 'spacious'
export type ReaderTheme = 'light' | 'sepia' | 'dark'
export const READER_FONT_FAMILIES = ['serif', 'sans-serif'] as const
export type ReaderFontFamily = (typeof READER_FONT_FAMILIES)[number]
export const READER_LETTER_SPACINGS = [
  'compact',
  'normal',
  'relaxed',
] as const
export type ReaderLetterSpacing = (typeof READER_LETTER_SPACINGS)[number]
export const READER_READING_MODES = ['continuous', 'paged'] as const
export type ReadingMode = (typeof READER_READING_MODES)[number]

export interface ReaderPreferences {
  readonly fontFamily: ReaderFontFamily
  readonly fontScale: FontScale
  readonly letterSpacing: ReaderLetterSpacing
  readonly lineSpacing: LineSpacing
  readonly readingMode: ReadingMode
  readonly theme: ReaderTheme
}

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
  fontFamily: 'sans-serif',
  fontScale: 'medium',
  letterSpacing: 'normal',
  lineSpacing: 'comfortable',
  readingMode: 'continuous',
  theme: 'light',
}

const FONT_SCALES = [
  'small',
  'medium',
  'large',
  'extra-large',
] as const satisfies readonly FontScale[]
const LINE_SPACINGS = [
  'compact',
  'comfortable',
  'spacious',
] as const satisfies readonly LineSpacing[]
const THEMES = [
  'light',
  'sepia',
  'dark',
] as const satisfies readonly ReaderTheme[]

function oneOf<Value extends string>(
  allowed: readonly Value[],
  value: unknown,
  fallback: Value,
): Value {
  return allowed.find((candidate) => candidate === value) ?? fallback
}

/**
 * Reads stored preferences. An unknown choice falls back to its own default;
 * a record without the three original fields is not a preferences record.
 */
export function normalizeReaderPreferences(
  value: Readonly<Record<string, unknown>>,
): ReaderPreferences | undefined {
  if (
    typeof value.fontScale !== 'string' ||
    typeof value.lineSpacing !== 'string' ||
    typeof value.theme !== 'string'
  ) {
    return undefined
  }

  const defaults = DEFAULT_READER_PREFERENCES

  return {
    fontFamily: oneOf(READER_FONT_FAMILIES, value.fontFamily, defaults.fontFamily),
    fontScale: oneOf(FONT_SCALES, value.fontScale, defaults.fontScale),
    letterSpacing: oneOf(
      READER_LETTER_SPACINGS,
      value.letterSpacing,
      defaults.letterSpacing,
    ),
    lineSpacing: oneOf(LINE_SPACINGS, value.lineSpacing, defaults.lineSpacing),
    readingMode: oneOf(
      READER_READING_MODES,
      value.readingMode,
      defaults.readingMode,
    ),
    theme: oneOf(THEMES, value.theme, defaults.theme),
  }
}
