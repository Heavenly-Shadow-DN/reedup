import { useEffect, useMemo, useRef, useState } from 'react'
import { SchulteChart } from '../components/SchulteChart'
import { SchulteGrid } from '../components/SchulteGrid'
import { buildSequence, buildTable, shuffle, targetValue } from '../lib/schulte/generate'
import { formatDuration, summarize } from '../lib/schulte/stats'
import { loadAttempts, saveAttempt } from '../lib/schulte/storage'
import type {
  SchulteAttempt,
  SchulteConfig,
  SchulteContent,
  SchulteOrder,
  SchulteSize,
} from '../lib/schulte/types'

type Phase = 'idle' | 'running' | 'paused' | 'done'

const SIZES: SchulteSize[] = [3, 4, 5, 6, 7, 8, 9, 10]
const LETTERS_LIMIT = 5

export default function SchultePage({ ownerId }: { ownerId: string }) {
  const [config, setConfig] = useState<SchulteConfig>({
    size: 5,
    content: 'numbers',
    order: 'asc',
    centerDot: true,
    shuffleOnClick: false,
  })
  const [table, setTable] = useState(() => buildTable(config))
  const [sequence, setSequence] = useState(() => buildSequence(config))
  const [phase, setPhase] = useState<Phase>('idle')
  const [foundCount, setFoundCount] = useState(0)
  const [mistakes, setMistakes] = useState(0)
  const [wrongIndex, setWrongIndex] = useState<number | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const [pausedTotal, setPausedTotal] = useState(0)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [attempts, setAttempts] = useState<SchulteAttempt[]>(() => loadAttempts(ownerId))

  const mistakesRef = useRef(0)
  const total = config.size * config.size
  const target = targetValue(sequence, foundCount)

  // Смена пользователя — своя история и статистика.
  useEffect(() => {
    setAttempts(loadAttempts(ownerId))
  }, [ownerId])

  const filteredAttempts = useMemo(
    () =>
      attempts.filter(
        (attempt) =>
          attempt.size === config.size &&
          attempt.content === config.content &&
          attempt.order === config.order,
      ),
    [attempts, config],
  )
  const recentAttempts = filteredAttempts.slice(-12)
  const summary = useMemo(() => summarize(filteredAttempts), [filteredAttempts])

  useEffect(() => {
    if (phase !== 'running' || startedAt === null) return

    const interval = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt - pausedTotal)
    }, 100)

    return () => window.clearInterval(interval)
  }, [phase, startedAt, pausedTotal])

  function flashWrong(index: number) {
    setWrongIndex(index)
    window.setTimeout(() => {
      setWrongIndex((current) => (current === index ? null : current))
    }, 240)
  }

  function finish(durationMs: number) {
    const attempt: SchulteAttempt = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      at: Date.now(),
      size: config.size,
      content: config.content,
      order: config.order,
      durationMs,
      mistakes: mistakesRef.current,
    }

    setAttempts(saveAttempt(attempt, ownerId))
    setElapsedMs(durationMs)
    setPhase('done')
  }

  function handleCell(index: number, value: string) {
    if (phase !== 'running') return

    if (value !== target) {
      mistakesRef.current += 1
      setMistakes(mistakesRef.current)
      flashWrong(index)
      return
    }

    const nextCount = foundCount + 1
    setFoundCount(nextCount)

    if (config.shuffleOnClick) {
      setTable((current) => shuffle(current))
    }

    if (nextCount === total && startedAt !== null) {
      finish(Date.now() - startedAt - pausedTotal)
    }
  }

  function start() {
    setSequence(buildSequence(config))
    setTable(buildTable(config))
    setFoundCount(0)
    setMistakes(0)
    mistakesRef.current = 0
    setWrongIndex(null)
    setStartedAt(Date.now())
    setPausedAt(null)
    setPausedTotal(0)
    setElapsedMs(0)
    setPhase('running')
  }

  function pause() {
    if (phase !== 'running' || startedAt === null) return
    const now = Date.now()
    setElapsedMs(now - startedAt - pausedTotal)
    setPausedAt(now)
    setPhase('paused')
  }

  function resume() {
    if (phase !== 'paused' || pausedAt === null) return
    setPausedTotal((value) => value + (Date.now() - pausedAt))
    setPausedAt(null)
    setPhase('running')
  }

  function resetToIdle(nextConfig: SchulteConfig) {
    setSequence(buildSequence(nextConfig))
    setTable(buildTable(nextConfig))
    setFoundCount(0)
    setMistakes(0)
    mistakesRef.current = 0
    setWrongIndex(null)
    setStartedAt(null)
    setPausedAt(null)
    setPausedTotal(0)
    setElapsedMs(0)
    setPhase('idle')
  }

  function applyConfig(patch: Partial<SchulteConfig>) {
    const next: SchulteConfig = { ...config, ...patch }
    if (next.content === 'letters' && next.size > LETTERS_LIMIT) {
      next.size = LETTERS_LIMIT
    }
    setConfig(next)
    resetToIdle(next)
  }

  function reset() {
    resetToIdle(config)
  }

  return (
    <main className="app schulte-page">
      <header className="page-head">
        <h1>Таблица Шульте</h1>
        <p>Держите взгляд в центре. Находите числа или буквы по порядку.</p>
      </header>

      <div className="schulte-layout">
        <section className="card schulte-main">
          <div className="hud">
            <div className="timer">{formatDuration(elapsedMs)}</div>
            <div className="chip">
              Цель: <strong>{target}</strong>
            </div>
            <div className="chip">
              Ошибки: <strong>{mistakes}</strong>
            </div>
            <div className="hud-actions">
              {phase === 'running' && (
                <button type="button" onClick={pause}>
                  Пауза
                </button>
              )}
              {phase === 'paused' && (
                <button type="button" onClick={resume}>
                  Продолжить
                </button>
              )}
              {(phase === 'idle' || phase === 'done') && (
                <button type="button" onClick={start}>
                  {phase === 'done' ? 'Ещё раз' : 'Старт'}
                </button>
              )}
              {(phase === 'running' || phase === 'paused' || phase === 'done') && (
                <button type="button" className="ghost" onClick={reset}>
                  Сброс
                </button>
              )}
            </div>
          </div>

          <div className="grid-wrap">
            <SchulteGrid
              cells={table}
              size={config.size}
              centerDot={config.centerDot}
              phase={phase}
              wrongIndex={wrongIndex}
              onCell={handleCell}
            />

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
                <p className="done-title">{formatDuration(elapsedMs)}</p>
                <p className="muted">Ошибок: {mistakes}</p>
                <button type="button" onClick={start}>
                  Ещё раз
                </button>
              </div>
            )}
          </div>

          <p className="muted">
            Найдено {foundCount} из {total}
          </p>
        </section>

        <aside className="schulte-side">
          <section className="card">
            <h2>Настройки</h2>

            <label className="field">
              <span>Размер</span>
              <select
                value={config.size}
                onChange={(event) =>
                  applyConfig({ size: Number(event.target.value) as SchulteSize })
                }
              >
                {SIZES.map((size) => (
                  <option
                    key={size}
                    value={size}
                    disabled={config.content === 'letters' && size > LETTERS_LIMIT}
                  >
                    {size}×{size}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Содержимое</span>
              <select
                value={config.content}
                onChange={(event) =>
                  applyConfig({ content: event.target.value as SchulteContent })
                }
              >
                <option value="numbers">Числа</option>
                <option value="letters">Буквы</option>
              </select>
            </label>

            <label className="field">
              <span>Порядок</span>
              <select
                value={config.order}
                onChange={(event) =>
                  applyConfig({ order: event.target.value as SchulteOrder })
                }
              >
                <option value="asc">По возрастанию</option>
                <option value="desc">По убыванию</option>
                <option value="random">Случайный</option>
              </select>
            </label>

            <label className="switch">
              <input
                type="checkbox"
                checked={config.shuffleOnClick}
                onChange={(event) => applyConfig({ shuffleOnClick: event.target.checked })}
              />
              <span>Перемешивать при клике</span>
            </label>

            <label className="switch">
              <input
                type="checkbox"
                checked={config.centerDot}
                onChange={(event) => applyConfig({ centerDot: event.target.checked })}
              />
              <span>Точка в центре</span>
            </label>

            {config.content === 'letters' && (
              <p className="muted">Для букв доступны размеры до 5×5.</p>
            )}
          </section>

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

            <SchulteChart attempts={recentAttempts} />

            <p className="muted">История для текущих настроек. Хранится на устройстве.</p>
          </section>
        </aside>
      </div>
    </main>
  )
}
