import { useEffect, useMemo, useRef, useState } from 'react'
import { formatDuration } from '../lib/schulte/stats'
import { buildPyramidRows, MAX_ROWS, MIN_ROWS, summarizePyramid } from '../lib/pyramid/pyramid'
import { loadPyramidAttempts, savePyramidAttempt } from '../lib/pyramid/storage'
import type { PyramidAttempt } from '../lib/pyramid/pyramid'
import { useStopwatch } from '../lib/useStopwatch'

type Phase = 'idle' | 'running' | 'paused' | 'done'

export default function PyramidPage({ ownerId }: { ownerId: string }) {
  const [rows, setRows] = useState(5)
  const [phase, setPhase] = useState<Phase>('idle')
  const [attempts, setAttempts] = useState<PyramidAttempt[]>(() => loadPyramidAttempts(ownerId))
  const [needsLandscape, setNeedsLandscape] = useState(false)
  const [pausedByRotation, setPausedByRotation] = useState(false)
  const timer = useStopwatch()
  const pyramidRef = useRef<HTMLDivElement>(null)

  // Смена пользователя — своя история тренировок.
  useEffect(() => {
    setAttempts(loadPyramidAttempts(ownerId))
  }, [ownerId])

  const [pyramidRows, setPyramidRows] = useState(() => buildPyramidRows(rows))
  const lastWordLength = pyramidRows[pyramidRows.length - 1]?.word.length ?? 0
  const summary = useMemo(() => summarizePyramid(attempts), [attempts])

  useEffect(() => {
    const check = () => {
      const element = pyramidRef.current
      if (!element) return
      const portrait = window.matchMedia('(orientation: portrait)').matches
      const overflow = element.scrollWidth > window.innerWidth - 48
      setNeedsLandscape(overflow && portrait)
    }

    check()
    const observer = new ResizeObserver(check)
    if (pyramidRef.current) observer.observe(pyramidRef.current)
    window.addEventListener('resize', check)
    window.addEventListener('orientationchange', check)

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', check)
      window.removeEventListener('orientationchange', check)
    }
  }, [rows])

  useEffect(() => {
    if (needsLandscape && phase === 'running') {
      timer.pause()
      setPhase('paused')
      setPausedByRotation(true)
      return
    }

    if (!needsLandscape && pausedByRotation) {
      setPausedByRotation(false)
      timer.resume()
      setPhase('running')
    }
  }, [needsLandscape, phase, pausedByRotation])

  function start() {
    setPyramidRows(buildPyramidRows(rows))
    timer.start()
    setPhase('running')
  }

  function finish() {
    const duration = timer.stop()
    const attempt: PyramidAttempt = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      at: Date.now(),
      rows,
      durationMs: duration,
    }
    setAttempts(savePyramidAttempt(attempt, ownerId))
    setPhase('done')
  }

  function reset() {
    timer.reset()
    setPhase('idle')
  }

  function changeRows(delta: number) {
    const next = Math.min(MAX_ROWS, Math.max(MIN_ROWS, rows + delta))
    if (next === rows) return
    setRows(next)
    setPyramidRows(buildPyramidRows(next))
    if (phase === 'done') {
      timer.reset()
      setPhase('idle')
    }
  }

  return (
    <main className="app pyramid-page">
      <header className="page-head">
        <h1>Пирамида слов</h1>
        <p>Смотрите в точку между частями слов и читайте их боковым зрением.</p>
      </header>

      <div className="schulte-layout">
        <section className="card schulte-main">
          <div className="hud">
            <div className="timer">{formatDuration(timer.elapsedMs)}</div>
            <div className="chip">
              Рядов: <strong>{rows}</strong>
            </div>
            <div className="chip">
              Букв: <strong>{lastWordLength}</strong>
            </div>
            <div className="hud-actions">
              {phase === 'running' && (
                <button type="button" onClick={timer.pause}>
                  Пауза
                </button>
              )}
              {phase === 'paused' && !needsLandscape && (
                <button
                  type="button"
                  onClick={() => {
                    timer.resume()
                    setPhase('running')
                  }}
                >
                  Продолжить
                </button>
              )}
              {(phase === 'idle' || phase === 'done') && (
                <button type="button" onClick={start}>
                  {phase === 'done' ? 'Ещё раз' : 'Старт'}
                </button>
              )}
              {(phase === 'running' || phase === 'paused') && (
                <button type="button" className="ghost" onClick={finish}>
                  Готово
                </button>
              )}
              {(phase === 'running' || phase === 'paused' || phase === 'done') && (
                <button type="button" className="ghost" onClick={reset}>
                  Сброс
                </button>
              )}
              <button
                type="button"
                className="ghost"
                onClick={() => changeRows(1)}
                disabled={rows >= MAX_ROWS}
              >
                + ряд
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => changeRows(-1)}
                disabled={rows <= MIN_ROWS}
              >
                − ряд
              </button>
            </div>
          </div>

          <div className="pyramid-stage">
            <div className="pyramid-scroll">
              <div className="pyramid" ref={pyramidRef}>
                {pyramidRows.map((row) => (
                  <div
                    className="pyramid-row"
                    key={row.word}
                    style={{ columnGap: `${row.gap}px` }}
                  >
                    <span className="pyramid-part left">{row.left}</span>
                    <span className="pyramid-mark" aria-hidden="true">
                      *
                    </span>
                    <span className="pyramid-part right">{row.right}</span>
                  </div>
                ))}
              </div>
            </div>

            {phase === 'idle' && (
              <div className="grid-overlay">
                <p>Держите взгляд в центре</p>
                <button type="button" onClick={start}>
                  Старт
                </button>
              </div>
            )}

            {phase === 'done' && (
              <div className="grid-overlay">
                <p className="done-title">{formatDuration(timer.elapsedMs)}</p>
                <p className="muted">Рядов: {rows}</p>
                <button type="button" onClick={start}>
                  Ещё раз
                </button>
              </div>
            )}
          </div>

          <p className="muted">Одна строка — одно слово. Части расходятся шире с каждым рядом.</p>
        </section>

        <aside className="schulte-side">
          <section className="card">
            <h2>Статистика</h2>

            <div className="stat-grid">
              <div className="stat">
                <span>Лучшее</span>
                <b>{summary.count ? formatDuration(summary.bestMs) : '—'}</b>
              </div>
              <div className="stat">
                <span>Среднее</span>
                <b>{summary.count ? formatDuration(summary.avgMs) : '—'}</b>
              </div>
              <div className="stat">
                <span>Подходов</span>
                <b>{summary.count}</b>
              </div>
            </div>

            <p className="muted">История хранится на устройстве.</p>
          </section>

          <section className="card">
            <h2>Как это работает</h2>
            <p className="muted">
              Каждый следующий ряд — слово длиннее, а его части стоят дальше друг от друга.
              Если в портретном режиме пирамида не помещается, приложение попросит повернуть
              устройство — тренировка продолжится автоматически.
            </p>
          </section>
        </aside>
      </div>

      {needsLandscape && (
        <div className="rotate-modal" role="dialog" aria-modal="true" aria-labelledby="rotate-title">
          <div className="rotate-card">
            <div className="rotate-phone" aria-hidden="true" />
            <h2 id="rotate-title">Переверните устройство</h2>
            <p>
              Пирамида шире экрана. Поверните телефон горизонтально — тренировка продолжится
              автоматически.
            </p>
            <p className="muted">Сейчас: портретная ориентация</p>
          </div>
        </div>
      )}
    </main>
  )
}
