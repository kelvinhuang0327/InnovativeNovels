import { useEffect, useState } from 'react'
import type { ClipboardPort } from '../../application/authoring/clipboardPort'
import type { AuthoringSpec } from '../../domain/authoring/authoringContracts'
import {
  applyAcceptedContinuityReview,
  completeContinuityReview,
  createContinuityReviewBatch,
  decideContinuityReviewProposal,
  DEFAULT_CONTINUITY_REVIEW_BATCH_SIZE,
  getContinuityReviewStatus,
  importContinuityReviewProposals,
  isContinuityReviewBatchStale,
  MAX_CONTINUITY_REVIEW_BATCH_SIZE,
  type ContinuityReviewBatchV1,
  type ContinuityReviewProposalDecision,
} from '../../domain/authoring/continuityReview'
import type { Draft } from '../../domain/authoring/authoringContracts'
import type { StoryBibleV1 } from '../../domain/authoring/storyBible'
import { evaluateBatchContinuity } from '../../domain/authoring/batchContinuityReview'
import * as t from './authoringText'

interface ContinuityReviewPanelProps {
  readonly draft?: Draft
  readonly spec: AuthoringSpec
  readonly storyBible: StoryBibleV1
  readonly projectId?: string
  readonly checkpoint: number
  readonly batch?: ContinuityReviewBatchV1
  readonly clipboardPort?: ClipboardPort
  readonly onBatchChange: (batch: ContinuityReviewBatchV1 | undefined) => void
  readonly onApply: (
    storyBible: StoryBibleV1,
    batch: ContinuityReviewBatchV1,
  ) => void
  readonly onComplete: (checkpoint: number) => void
}

type CopyState = 'copying' | 'copied' | 'failed' | undefined

export function ContinuityReviewPanel({
  draft,
  spec,
  storyBible,
  projectId,
  checkpoint,
  batch,
  clipboardPort,
  onBatchChange,
  onApply,
  onComplete,
}: ContinuityReviewPanelProps) {
  const [batchSize, setBatchSize] = useState(DEFAULT_CONTINUITY_REVIEW_BATCH_SIZE)
  const [rawProposals, setRawProposals] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | undefined>()
  const [parseErrors, setParseErrors] = useState<readonly string[]>([])
  const [copyState, setCopyState] = useState<CopyState>()

  const status = getContinuityReviewStatus(draft, checkpoint, batchSize)
  const batchAdvisory = draft ? evaluateBatchContinuity(draft.chapters, storyBible) : undefined

  useEffect(() => {
    if (!batch || !draft || batch.status === 'STALE' || batch.status === 'COMPLETED') {
      return
    }
    let cancelled = false
    void isContinuityReviewBatchStale(batch, draft, storyBible, projectId).then(
      (stale) => {
        if (!cancelled && stale && batch.status !== 'STALE') {
          onBatchChange({ ...batch, status: 'STALE' })
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [batch, draft, onBatchChange, projectId, storyBible])

  const handleGenerate = async () => {
    if (!draft || !status.nextEligibleRange) {
      setErrorMessage(t.reviewNothingLeft)
      return
    }
    setErrorMessage(undefined)
    setParseErrors([])
    const nextRange = {
      reviewedFromSequence: status.nextEligibleRange.reviewedFromSequence,
      reviewedToSequence:
        status.nextEligibleRange.reviewedFromSequence +
        Math.min(batchSize, status.unreviewedChapterSequences.length) -
        1,
    }
    const created = await createContinuityReviewBatch({
      draft,
      specGenre: spec.genre,
      storyBible,
      projectId,
      ...nextRange,
    })
    if (!created.ok) {
      setErrorMessage(created.message)
      return
    }
    setRawProposals('')
    setCopyState(undefined)
    onBatchChange(created.batch)
  }

  const handleCopy = async () => {
    if (!batch) return
    setCopyState('copying')
    try {
      if (!clipboardPort) throw new Error(t.clipboardUnavailable)
      await clipboardPort.writeText(batch.generatedPrompt)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  const handleParse = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!batch) return
    setErrorMessage(undefined)
    const imported = importContinuityReviewProposals(batch, storyBible, rawProposals)
    if (!imported.ok) {
      setParseErrors(imported.errors.map((error) => error.message))
      return
    }
    setParseErrors([])
    onBatchChange(imported.batch)
  }

  const handleDecision = (
    index: number,
    decision: Exclude<ContinuityReviewProposalDecision, 'PENDING'>,
  ) => {
    if (!batch) return
    const next = decideContinuityReviewProposal(batch, index, decision)
    if (!next.ok) {
      setErrorMessage(next.message)
      return
    }
    setErrorMessage(undefined)
    onBatchChange(next.batch)
  }

  const handleApply = async () => {
    if (!batch || !draft) return
    setErrorMessage(undefined)
    const applied = await applyAcceptedContinuityReview({
      batch,
      draft,
      storyBible,
      activeProjectId: projectId,
    })
    if (!applied.ok) {
      setErrorMessage(applied.message)
      if (applied.stale) onBatchChange({ ...batch, status: 'STALE' })
      return
    }
    onApply(applied.storyBible, applied.batch)
  }

  const handleComplete = async () => {
    if (!batch || !draft) return
    setErrorMessage(undefined)
    const completed = await completeContinuityReview({
      batch,
      draft,
      storyBible,
      activeProjectId: projectId,
      currentCheckpoint: checkpoint,
    })
    if (!completed.ok) {
      setErrorMessage(completed.message)
      if (completed.stale) onBatchChange({ ...batch, status: 'STALE' })
      return
    }
    setRawProposals('')
    setParseErrors([])
    onComplete(completed.checkpoint)
  }

  const canGenerate = !batch || batch.status === 'STALE'
  const canApply =
    batch !== undefined &&
    (batch.status === 'READY_TO_APPLY' || batch.status === 'PROPOSALS_IMPORTED') &&
    batch.proposals.length > 0
  const canComplete =
    batch !== undefined &&
    batch.status !== 'STALE' &&
    batch.status !== 'DRAFT'

  return (
    <section aria-labelledby="continuity-review-heading" className="agent-exchange-panel">
      <h2 id="continuity-review-heading">{t.reviewHeading}</h2>
      <p>
        {t.reviewHint}
      </p>
      {batchAdvisory && (
        <section aria-labelledby="batch-continuity-heading">
          <h3 id="batch-continuity-heading">{t.batchHeading}</h3>
          <p>{t.batchHint}</p>
          <p role="status">
            {batchAdvisory.status === 'INSUFFICIENT_DATA'
              ? t.batchInsufficient
              : t.batchChecked(batchAdvisory.checkedTransitions, batchAdvisory.warnings.length)}
          </p>
          <ul>
            {batchAdvisory.warnings.map((warning) => (
              <li key={`${warning.code}-${warning.chapterSequence}`}>
                <p>{warning.message}</p>
                <p>{t.batchWarningChapters(warning.sourceChapterSequences, warning.chapterSequence)}</p>
                <ul>{warning.evidence.map((entry, index) => <li key={`${entry.field}-${index}`}>{t.batchEvidence(entry.field, entry.text)}</li>)}</ul>
              </li>
            ))}
          </ul>
          {batchAdvisory.bibleThreadReferences.length > 0 && (
            <details>
              <summary>{t.threadReferences}</summary>
              <ul>{batchAdvisory.bibleThreadReferences.map((thread, index) => (
                <li key={index}>{t.threadReference(thread.text, thread.chapterSequences)}</li>
              ))}</ul>
            </details>
          )}
        </section>
      )}
      <p className="authoring-quality-status" role="status">
        {t.reviewProgress(checkpoint, status.unreviewedChapterSequences.length)}
      </p>
      {status.unreviewedChapterSequences.length === 0 && (
        <p role="status">{t.reviewUpToDate}</p>
      )}
      {status.nextEligibleRange && (
        <p>
          {t.reviewNextRange(
            status.nextEligibleRange.reviewedFromSequence,
            status.nextEligibleRange.reviewedToSequence,
          )}
        </p>
      )}
      <label className="authoring-field" htmlFor="continuity-review-batch-size">
        {t.reviewBatchSize}
        <select
          id="continuity-review-batch-size"
          onChange={(event) => setBatchSize(Number(event.target.value))}
          value={batchSize}
        >
          {Array.from({ length: MAX_CONTINUITY_REVIEW_BATCH_SIZE }, (_, index) => index + 1).map((size) => (
            <option key={size} value={size}>{size}</option>
          ))}
        </select>
      </label>
      <button disabled={!draft || !status.nextEligibleRange || !canGenerate} onClick={() => void handleGenerate()} type="button">
        {batch?.status === 'STALE' ? t.reviewRegenerate : t.reviewNext}
      </button>

      {batch && (
        <>
          <p className="authoring-quality-status" role="status">
            {t.reviewBatchState(batch.reviewedFromSequence, batch.reviewedToSequence, batch.status)}
          </p>
          {batch.status === 'STALE' && (
            <p className="authoring-error" role="alert">
              {t.reviewStale}
            </p>
          )}
          <label className="authoring-field" htmlFor="continuity-review-prompt">
            {t.reviewPrompt}
            <textarea id="continuity-review-prompt" readOnly value={batch.generatedPrompt} />
          </label>
          <div className="actions">
            <button disabled={copyState === 'copying'} onClick={() => void handleCopy()} type="button">
              {t.copyReviewPrompt}
            </button>
            {copyState === 'copied' && <p className="authoring-copy-status" role="status">{t.reviewPromptCopied}</p>}
            {copyState === 'failed' && <p className="authoring-error" role="alert">{t.reviewPromptCopyFailed}</p>}
          </div>

          <form onSubmit={handleParse}>
            <label className="authoring-field" htmlFor="continuity-review-proposals-json">
              {t.proposalJson}
              <textarea
                id="continuity-review-proposals-json"
                onChange={(event) => setRawProposals(event.target.value)}
                placeholder={t.proposalJsonPlaceholder}
                value={rawProposals}
              />
            </label>
            <button disabled={batch.status === 'STALE'} type="submit">{t.parseProposals}</button>
          </form>
          {parseErrors.length > 0 && (
            <div className="authoring-error" role="alert">
              <p>{t.proposalsInvalid}</p>
              <ul>{parseErrors.map((error, index) => <li key={`${error}-${index}`}>{error}</li>)}</ul>
            </div>
          )}

          {batch.proposals.length > 0 && (
            <section aria-labelledby="continuity-review-proposals-heading">
              <h3 id="continuity-review-proposals-heading">{t.proposalsHeading}</h3>
              <ol>
                {batch.proposals.map((record, index) => (
                  <li key={`${record.proposal.type}-${index}`}>
                    <p><strong>{t.PROPOSAL_TYPE_LABELS[record.proposal.type]}</strong>{t.proposalState(record.validity, record.decision)}</p>
                    <p>{'name' in record.proposal ? t.characterProposal(record.proposal.name, record.proposal.notes) : record.proposal.text}</p>
                    <p>{t.proposalReason(record.proposal.reason)}</p>
                    {record.conflictReason && <p className="authoring-error" role="alert">{t.proposalConflict(record.conflictReason)}</p>}
                    <div className="actions">
                      <button
                        disabled={record.validity === 'CONFLICT' || batch.status === 'APPLIED' || batch.status === 'STALE'}
                        onClick={() => handleDecision(index, 'ACCEPT')}
                        type="button"
                      >{t.acceptProposal(index + 1)}</button>
                      <button
                        disabled={batch.status === 'APPLIED' || batch.status === 'STALE'}
                        onClick={() => handleDecision(index, 'REJECT')}
                        type="button"
                      >{t.rejectProposal(index + 1)}</button>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {errorMessage && <p className="authoring-error" role="alert">{errorMessage}</p>}
          <div className="actions">
            <button disabled={!canApply} onClick={() => void handleApply()} type="button">{t.applyAccepted}</button>
            <button disabled={!canComplete} onClick={() => void handleComplete()} type="button">{t.completeReview}</button>
          </div>
        </>
      )}
    </section>
  )
}
