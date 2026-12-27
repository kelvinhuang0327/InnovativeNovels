import { useEffect, useEffectEvent, useState } from 'react'
import { flushSync } from 'react-dom'

interface LoadGateProps {
  /** What is being loaded, such as 「《潮汐之城》第一章」. */
  readonly subject: string
  readonly load: () => Promise<void>
  readonly onLoaded: () => void
  readonly backLabel: string
  readonly onBack: () => void
}

/**
 * Stands in for a screen until what it needs has arrived. Unmounting it drops
 * the pending result, so a book the reader left can never open by itself.
 */
export function LoadGate({
  subject,
  load,
  onLoaded,
  backLabel,
  onBack,
}: LoadGateProps) {
  const [attempt, setAttempt] = useState(1)
  const [failedAttempt, setFailedAttempt] = useState(0)
  const startLoad = useEffectEvent(load)
  const handleLoaded = useEffectEvent(onLoaded)

  useEffect(() => {
    let current = true
    startLoad().then(
      () => {
        // Effects of a synchronous render run before the next paint, so the
        // reader is back at the saved position in the first frame it shows.
        if (current) flushSync(() => handleLoaded())
      },
      () => {
        if (current) setFailedAttempt(attempt)
      },
    )
    return () => {
      current = false
    }
  }, [attempt])

  if (failedAttempt !== attempt) {
    return (
      <section aria-label="載入中" className="load-gate load-gate--pending">
        <p role="status">正在載入{subject}…</p>
        <div className="actions">
          <button className="button-secondary" onClick={onBack} type="button">
            {backLabel}
          </button>
        </div>
      </section>
    )
  }

  return (
    <section aria-labelledby="load-gate-heading" className="load-gate">
      <h1 className="screen-heading" id="load-gate-heading">
        載入失敗
      </h1>
      <p role="alert">
        無法載入{subject}。已儲存的資料沒有改變，請確認網路連線後再試一次。
        {attempt > 1 && '如果仍然失敗，請重新整理 App。'}
      </p>
      <div className="actions">
        <button onClick={() => setAttempt(attempt + 1)} type="button">
          重試
        </button>
        {attempt > 1 && (
          <button
            className="button-secondary"
            onClick={() => window.location.reload()}
            type="button"
          >
            重新整理 App
          </button>
        )}
        <button className="button-secondary" onClick={onBack} type="button">
          {backLabel}
        </button>
      </div>
    </section>
  )
}
