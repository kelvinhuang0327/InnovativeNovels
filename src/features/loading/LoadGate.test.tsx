import { cleanup, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoadGate } from './LoadGate'

const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }

function Screen({ onEffect }: { readonly onEffect: () => void }) {
  useEffect(onEffect)
  return <h1>已載入</h1>
}

function Gated({
  load,
  onEffect,
}: {
  readonly load: () => Promise<void>
  readonly onEffect: () => void
}) {
  const [loaded, setLoaded] = useState(false)
  return loaded ? (
    <Screen onEffect={onEffect} />
  ) : (
    <LoadGate
      backLabel="返回"
      load={load}
      onBack={() => undefined}
      onLoaded={() => setLoaded(true)}
      subject="測試"
    />
  )
}

describe('LoadGate', () => {
  afterEach(() => {
    environment.IS_REACT_ACT_ENVIRONMENT = true
    cleanup()
  })

  it('runs the effects of the loaded screen before the browser can paint it', async () => {
    let arrive = () => undefined as void
    const onEffect = vi.fn()
    render(
      <Gated
        load={() => new Promise((resolve) => (arrive = resolve))}
        onEffect={onEffect}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('正在載入測試…')

    // Outside act React decides itself when to render, as it does in the app.
    environment.IS_REACT_ACT_ENVIRONMENT = false
    arrive()
    // Only promise callbacks run here; a paint needs a task of its own.
    for (let step = 0; step < 5; step += 1) await Promise.resolve()

    expect(screen.getByRole('heading', { name: '已載入' })).toBeInTheDocument()
    expect(onEffect).toHaveBeenCalledTimes(1)
  })
})
