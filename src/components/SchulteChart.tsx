import { formatDuration } from '../lib/schulte/stats'
import type { SchulteAttempt } from '../lib/schulte/types'

type Props = {
  attempts: SchulteAttempt[]
}

const WIDTH = 600
const HEIGHT = 220
const PADDING = { left: 46, right: 16, top: 18, bottom: 34 }

export function SchulteChart({ attempts }: Props) {
  if (attempts.length < 2) {
    return (
      <div className="chart-empty">
        Пройдите таблицу дважды — здесь появится график времени.
      </div>
    )
  }

  const values = attempts.map((attempt) => attempt.durationMs / 1000)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const pad = Math.max((max - min) * 0.2, 0.5)
  const yMin = Math.max(0, min - pad)
  const yMax = max + pad

  const x = (index: number) =>
    PADDING.left +
    (index / (attempts.length - 1)) * (WIDTH - PADDING.left - PADDING.right)

  const y = (value: number) =>
    PADDING.top +
    (1 - (value - yMin) / (yMax - yMin)) * (HEIGHT - PADDING.top - PADDING.bottom)

  const points = attempts
    .map((attempt, index) => `${x(index)},${y(attempt.durationMs / 1000)}`)
    .join(' ')

  const ticks = Array.from({ length: 4 }, (_, index) => yMin + ((yMax - yMin) * index) / 3)
  const best = Math.min(...values)

  return (
    <svg
      className="chart"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label="График времени прохождения таблиц Шульте"
    >
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            className="chart-grid"
            x1={PADDING.left}
            x2={WIDTH - PADDING.right}
            y1={y(tick)}
            y2={y(tick)}
          />
          <text className="chart-label" x={PADDING.left - 8} y={y(tick) + 4} textAnchor="end">
            {Math.round(tick)}
          </text>
        </g>
      ))}

      <line
        className="chart-best"
        x1={PADDING.left}
        x2={WIDTH - PADDING.right}
        y1={y(best)}
        y2={y(best)}
      />
      <text
        className="chart-best-label"
        x={WIDTH - PADDING.right}
        y={y(best) - 6}
        textAnchor="end"
      >
        лучшее
      </text>

      <polyline className="chart-line" points={points} />

      {attempts.map((attempt, index) => (
        <circle
          key={attempt.id}
          className="chart-point"
          cx={x(index)}
          cy={y(attempt.durationMs / 1000)}
          r={index === attempts.length - 1 ? 4.5 : 3}
        >
          <title>{`Попытка ${index + 1}: ${formatDuration(attempt.durationMs)}`}</title>
        </circle>
      ))}

      <text className="chart-label" x={PADDING.left} y={HEIGHT - 8}>
        попытки
      </text>
      <text className="chart-label" x={WIDTH - PADDING.right} y={HEIGHT - 8} textAnchor="end">
        секунды
      </text>
    </svg>
  )
}
