import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadProductionCatalogContent } from '../../infrastructure/content/catalogContentLoader'
import { AuthoringPreviewScreen } from './AuthoringPreviewScreen'
import * as authoringText from './authoringText'
import authoringTextSource from './authoringText.ts?raw'

const CHINESE = /\p{Script=Han}/u
/** Names people meet on this screen in no other form. */
const ALLOWED_WORDS = new Set(['AI', 'App', 'EPUB', 'JSON', 'MB', 'Markdown'])

const englishWords = (text: string) =>
  (text.match(/[A-Za-z][A-Za-z'-]+/g) ?? []).filter((word) => !ALLOWED_WORDS.has(word))

function parse(path: string, source: string) {
  return ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
}

function walk(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node)
  ts.forEachChild(node, (child) => walk(child, visit))
}

/** The fixed text of a string or template, or undefined for any other node. */
function textOf(node: ts.Node): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text
  if (!ts.isTemplateExpression(node)) return undefined
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(' ')
}

const isScreenFile = ([path]: [string, unknown]) => !path.includes('.test.')

const screenSources = Object.entries(
  import.meta.glob<string>('./*.tsx', { query: '?raw', import: 'default', eager: true }),
).filter(isScreenFile)

const ruleSources = Object.entries(
  import.meta.glob<string>(
    [
      '../../domain/authoring/*.ts',
      '../../application/authoring/*.ts',
      '../../infrastructure/authoring/browser*.ts',
      '../../infrastructure/persistence/*Authoring*.ts',
    ],
    { query: '?raw', import: 'default', eager: true },
  ),
).filter(isScreenFile)

/** Text written into a component instead of the text file. */
function textInComponent(path: string, source: string): string[] {
  const found: string[] = []
  const file = parse(path, source)
  walk(file, (node) => {
    if (ts.isJsxText(node)) {
      if (/\p{L}/u.test(node.text)) found.push(node.text.trim())
      return
    }
    const text = textOf(node)
    if (text === undefined || ts.isImportDeclaration(node.parent)) return
    const attribute =
      ts.isJsxAttribute(node.parent) || ts.isJsxExpression(node.parent)
        ? /^[\w-]+/.exec(
            (ts.isJsxAttribute(node.parent) ? node.parent : node.parent.parent).getText(file),
          )?.[0]
        : undefined
    if (attribute === 'className') return
    const isShown = ['alt', 'aria-label', 'placeholder', 'title'].includes(attribute ?? '')
    const readsAsText = /^[A-Z][a-z]|[A-Za-z]{2,} [A-Za-z]{2,}/.test(text)
    if (isShown || readsAsText || CHINESE.test(text)) found.push(text)
  })
  return found
}

describe('authoring screen text', () => {
  it('catches text written straight into a component', () => {
    const source = `const A = () => <p title="Close" aria-label={\`Move \${1}\`} className="big red">
      Add Chapter {busy ? 'Saving' : ok && '完成'} {'STALE' === s}</p>`
    expect(textInComponent('a.tsx', source)).toEqual([
      'Close',
      'Move  ',
      'Add Chapter',
      'Saving',
      '完成',
    ])
  })

  it.each(screenSources)('%s takes every word from authoringText.ts', (path, source) => {
    expect(textInComponent(path, source)).toEqual([])
  })

  it('writes every entry of authoringText.ts in Chinese', () => {
    const isExample = (text: string) => text.startsWith('{')
    for (const [name, value] of Object.entries(authoringText)) {
      if (typeof value !== 'string' || isExample(value)) continue
      expect(value, name).toMatch(CHINESE)
    }
    walk(parse('authoringText.ts', authoringTextSource), (node) => {
      const text = textOf(node)
      if (text === undefined || isExample(text)) return
      if (CHINESE.test(text) || text.trim().includes(' ')) {
        expect(englishWords(text), text).toEqual([])
      }
    })
  })

  it.each(ruleSources)('%s explains problems in Chinese', (path, source) => {
    const reporters = ['Error', 'fail', 'failure', 'issue', 'parseError', 'requiredError']
    const untranslated: string[] = []
    walk(parse(path, source), (node) => {
      const text = textOf(node)
      if (text === undefined || CHINESE.test(text)) return
      const { parent } = node
      const isMessage =
        ts.isPropertyAssignment(parent) &&
        ['conflictReason', 'message', 'requiredMessage'].includes(parent.name.getText())
      const isReported =
        (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
        reporters.includes(parent.expression.getText()) &&
        text.includes(' ')
      if (isMessage || isReported) untranslated.push(text)
    })
    expect(untranslated).toEqual([])
  })
})

describe('rendered authoring screen', () => {
  afterEach(cleanup)

  it('shows no English beyond names while a draft with problems is open', async () => {
    const production = loadProductionCatalogContent()
    const { container } = render(
      <AuthoringPreviewScreen
        gatewayClient={{ generateDraft: vi.fn() }}
        onBack={vi.fn()}
        productionBooks={production.books}
        productionChapterProse={(chapterId) => production.proseByChapterId.get(chapterId)}
      />,
    )
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    const expectNoEnglish = () => {
      const shown: string[] = []
      const texts = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
      while (texts.nextNode()) {
        // Prompts for external AIs and typed values are content, not interface text.
        if (!texts.currentNode.parentElement?.closest('textarea')) {
          shown.push(texts.currentNode.textContent ?? '')
        }
      }
      for (const element of container.querySelectorAll('[aria-label]')) {
        shown.push(element.getAttribute('aria-label') ?? '')
      }
      expect(shown.length).toBeGreaterThan(50)
      expect(
        shown.flatMap((text) => englishWords(text.replace(/book-[\w-]+/g, ''))),
      ).toEqual([])
    }
    expectNoEnglish()

    type(
      'AI 回傳的 JSON',
      JSON.stringify({
        title: '合成草稿',
        genre: '測試',
        chapters: [
          {
            sequence: 1,
            title: '一',
            prose: '甲',
            metadata: { keyEvents: ['鐘停止'], characterStates: { 林澄: '受傷' } },
          },
          {
            sequence: 2,
            title: '二',
            prose: '乙',
            metadata: { characterStates: { 林澄: '受傷' } },
          },
        ],
      }),
    )
    press('匯入草稿')
    press('審閱接下來的章節')
    await screen.findByLabelText('產生的審閱提示')
    type(
      '提案 JSON（只接受純 JSON）',
      JSON.stringify({
        proposals: [
          { type: 'ADD_WORLD_RULE', text: '鐘不能倒轉。', reason: '第一章提到。' },
          { type: 'RESOLVE_OPEN_THREAD', text: '不存在', reason: '測試衝突。' },
        ],
      }),
    )
    press('讀取提案')
    press('接受第 1 項提案')
    press('套用已接受的提案')
    await screen.findByText('套用前，每一項提案都必須先接受或拒絕。')
    type('發布代稱（小寫英文、數字與連字號）', '不合格')
    type('要附加的已發布書籍', 'book-tide-archive')
    press('準備附加新章節')
    await screen.findByText('附加候選：還不能使用')
    type('重寫結果的 JSON', '{"chapters":[{"sequence":2,"title":"一","prose":"丙丙"}]}')
    press('檢查並對照')
    type('草稿標題', '')
    press('產生重寫提示')
    expectNoEnglish()
  })
})
