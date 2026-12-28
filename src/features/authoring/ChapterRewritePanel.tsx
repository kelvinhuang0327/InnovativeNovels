import { useState, type FormEvent } from 'react'
import { importChapterRewrite } from '../../application/authoring/chapterRewriteImport'
import { buildChapterRewritePrompt } from '../../application/authoring/chapterRewritePromptBuilder'
import type { ClipboardPort } from '../../application/authoring/clipboardPort'
import type {
  AuthoringSpec,
  Draft,
  DraftChapterVersion,
} from '../../domain/authoring/authoringContracts'
import { proseLength } from '../../domain/authoring/chapterRewriteExchange'
import type { StoryBibleV1 } from '../../domain/authoring/storyBible'
import * as t from './authoringText'

interface ChapterRewritePanelProps {
  readonly draft: Draft
  readonly spec: AuthoringSpec
  readonly storyBible: StoryBibleV1
  readonly clipboardPort?: ClipboardPort
  /** Chapters of the published book this Draft continues, if any. */
  readonly publishedChapterCount: number
  readonly onReplace: (sequence: number, version: DraftChapterVersion) => void
  readonly onRestore: (sequence: number) => void
}

export function ChapterRewritePanel({
  draft,
  spec,
  storyBible,
  clipboardPort,
  publishedChapterCount,
  onReplace,
  onRestore,
}: ChapterRewritePanelProps) {
  const [selectedSequence, setSelectedSequence] = useState(1)
  const [request, setRequest] = useState('')
  const [isPromptShown, setIsPromptShown] = useState(false)
  const [copyState, setCopyState] = useState<'copying' | 'copied' | 'failed'>()
  const [rawRewrite, setRawRewrite] = useState('')
  const [isReviewing, setIsReviewing] = useState(false)
  const [notice, setNotice] = useState<string>()

  const chapter =
    draft.chapters.find(({ sequence }) => sequence === selectedSequence) ??
    draft.chapters[0]
  if (!chapter) return null
  const { sequence, previousVersion } = chapter

  // Both follow the current Draft, so an edit made meanwhile can never be
  // overwritten by a comparison against older text.
  const prompt = isPromptShown
    ? buildChapterRewritePrompt(draft, spec, sequence, storyBible, request)
    : undefined
  const review = isReviewing
    ? importChapterRewrite(draft, rawRewrite, sequence)
    : undefined

  const handleSelect = (nextSequence: number) => {
    setSelectedSequence(nextSequence)
    setIsPromptShown(false)
    setCopyState(undefined)
    setIsReviewing(false)
    setNotice(undefined)
  }

  const handleCopy = async (text: string) => {
    setCopyState('copying')
    try {
      if (!clipboardPort) throw new Error(t.clipboardUnavailable)
      await clipboardPort.writeText(text)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  const handleReview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setNotice(undefined)
    setIsReviewing(true)
  }

  const handleReplace = (version: DraftChapterVersion) => {
    onReplace(sequence, version)
    setRawRewrite('')
    setIsReviewing(false)
    setIsPromptShown(false)
    setNotice(t.chapterReplaced(sequence))
  }

  const handleRestore = () => {
    onRestore(sequence)
    setIsReviewing(false)
    setNotice(t.chapterRestored(sequence))
  }

  return (
    <section aria-labelledby="chapter-rewrite-heading" className="agent-exchange-panel">
      <h3 id="chapter-rewrite-heading">{t.rewriteHeading}</h3>
      <p>{t.rewriteHint}</p>
      <label className="authoring-field" htmlFor="chapter-rewrite-sequence">
        {t.rewriteChapter}
        <select
          aria-label={t.rewriteChapter}
          id="chapter-rewrite-sequence"
          onChange={(event) => handleSelect(Number(event.target.value))}
          value={sequence}
        >
          {draft.chapters.map((option) => (
            <option key={option.sequence} value={option.sequence}>
              {t.rewriteChapterOption(
                option.sequence,
                option.title,
                option.previousVersion !== undefined,
              )}
            </option>
          ))}
        </select>
      </label>
      {sequence <= publishedChapterCount && <p>{t.rewritePublishedChapter}</p>}
      {previousVersion && (
        <div className="actions">
          <button onClick={handleRestore} type="button">
            {t.restoreChapter(sequence)}
          </button>
          <p>{t.restoreHint(proseLength(previousVersion.prose.join('')))}</p>
        </div>
      )}
      {notice && (
        <p className="authoring-copy-status" role="status">
          {notice}
        </p>
      )}

      <label className="authoring-field" htmlFor="chapter-rewrite-request">
        {t.rewriteRequest}
        <textarea
          id="chapter-rewrite-request"
          onChange={(event) => {
            setRequest(event.target.value)
            setCopyState(undefined)
          }}
          placeholder={t.rewriteRequestPlaceholder}
          value={request}
        />
      </label>
      <div className="actions">
        <button onClick={() => setIsPromptShown(true)} type="button">
          {t.generateRewritePrompt}
        </button>
      </div>
      {prompt && !prompt.ok && (
        <p className="authoring-error" role="alert">
          {prompt.message}
        </p>
      )}
      {prompt?.ok && (
        <>
          <label className="authoring-field" htmlFor="chapter-rewrite-prompt">
            {t.rewritePromptOutput}
            <textarea id="chapter-rewrite-prompt" readOnly value={prompt.prompt} />
          </label>
          <div className="actions">
            <button
              disabled={copyState === 'copying'}
              onClick={() => void handleCopy(prompt.prompt)}
              type="button"
            >
              {t.copyRewritePrompt}
            </button>
            {copyState === 'copied' && (
              <p className="authoring-copy-status" role="status">
                {t.rewritePromptCopied}
              </p>
            )}
            {copyState === 'failed' && (
              <p className="authoring-error" role="alert">
                {t.rewritePromptCopyFailed}
              </p>
            )}
          </div>
        </>
      )}

      <form onSubmit={handleReview}>
        <label className="authoring-field" htmlFor="chapter-rewrite-json">
          {t.rewriteJson}
          <textarea
            id="chapter-rewrite-json"
            onChange={(event) => {
              setRawRewrite(event.target.value)
              setIsReviewing(false)
              setNotice(undefined)
            }}
            placeholder={t.rewriteJsonPlaceholder(sequence, chapter.title)}
            value={rawRewrite}
          />
        </label>
        <button type="submit">{t.compareRewrite}</button>
      </form>
      {review && !review.ok && (
        <div className="authoring-error" role="alert">
          <p>{t.rewriteRejected(sequence)}</p>
          <ul>
            {review.errors.map((error, index) => (
              <li key={`${error.code}-${index}`}>{error.message}</li>
            ))}
          </ul>
        </div>
      )}
      {review?.ok && (
        <section aria-labelledby="chapter-rewrite-comparison-heading">
          <h4 id="chapter-rewrite-comparison-heading">{t.comparisonHeading(sequence)}</h4>
          <p role="status">{t.comparisonHint}</p>
          <div className="chapter-rewrite-comparison">
            <ChapterVersionText
              label={t.currentVersion}
              other={review.version}
              version={chapter}
            />
            <ChapterVersionText
              isNew
              label={t.newVersion}
              other={chapter}
              version={review.version}
            />
          </div>
          <div className="actions">
            <button onClick={() => handleReplace(review.version)} type="button">
              {t.confirmRewrite(sequence)}
            </button>
            <button
              className="button-secondary"
              onClick={() => setIsReviewing(false)}
              type="button"
            >
              {t.cancelRewrite}
            </button>
          </div>
        </section>
      )}
    </section>
  )
}

function ChapterVersionText({
  label,
  version,
  other,
  isNew = false,
}: {
  readonly label: string
  readonly version: DraftChapterVersion
  readonly other: DraftChapterVersion
  readonly isNew?: boolean
}) {
  const Changed = isNew ? 'ins' : 'del'
  const unchanged = new Set(other.prose)
  const heading = t.versionHeading(label, proseLength(version.prose.join('')))

  return (
    // Scrolls on its own, so it must be reachable from the keyboard.
    <div aria-label={heading} role="group" tabIndex={0}>
      <h5>{heading}</h5>
      {version.prose.map((paragraph, index) => (
        <p key={index}>
          {unchanged.has(paragraph) ? paragraph : <Changed>{paragraph}</Changed>}
        </p>
      ))}
    </div>
  )
}
