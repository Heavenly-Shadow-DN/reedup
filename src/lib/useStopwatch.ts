import { useEffect, useState } from 'react'

export function useStopwatch() {
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const [pausedTotal, setPausedTotal] = useState(0)
  const [elapsedMs, setElapsedMs] = useState(0)

  const running = startedAt !== null && pausedAt === null

  useEffect(() => {
    if (!running || startedAt === null) return

    const interval = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt - pausedTotal)
    }, 100)

    return () => window.clearInterval(interval)
  }, [running, startedAt, pausedTotal])

  function start() {
    setStartedAt(Date.now())
    setPausedAt(null)
    setPausedTotal(0)
    setElapsedMs(0)
  }

  function pause() {
    if (startedAt === null || pausedAt !== null) return
    const now = Date.now()
    setElapsedMs(now - startedAt - pausedTotal)
    setPausedAt(now)
  }

  function resume() {
    if (pausedAt === null) return
    setPausedTotal((value) => value + (Date.now() - pausedAt))
    setPausedAt(null)
  }

  function reset() {
    setStartedAt(null)
    setPausedAt(null)
    setPausedTotal(0)
    setElapsedMs(0)
  }

  function stop(): number {
    const duration =
      startedAt === null
        ? elapsedMs
        : pausedAt !== null
          ? elapsedMs
          : Date.now() - startedAt - pausedTotal

    setElapsedMs(duration)
    setStartedAt(null)
    setPausedAt(null)
    return duration
  }

  return { elapsedMs, pausedAt, running, start, pause, resume, reset, stop }
}
