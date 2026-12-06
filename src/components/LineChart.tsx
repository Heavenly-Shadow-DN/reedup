/** Простой линейный график без внешних библиотек: SVG, адаптивная ширина. */
export type ChartPoint = {
  label: string
  value: number
}

type Props = {
  points: ChartPoint[]
  unit?: string
  ariaLabel: string
  /** Начинать ось значений с нуля (для времени и процентов). */
  zeroBased?: boolean
  emptyText?: string
}

const WIDTH = 600
const HEIGHT = 200
const PADDING = { left: 42, right: 18, top: 18, bottom: 30 }

export function LineChart({ points, unit = '', ariaLabel, zeroBased = true, emptyText }: Props) {
  if (points.length === 0) {
    return <p className="chart-empty">{emptyText ?? 'Пока нет данных для графика.'}</p>
  }

  const values = points.map((point) => point.value)
  const rawMin = Math.min(...values)
  const rawMax = Math.max(...values)
  const spread = Math.max(rawMax - rawMin, 1)
  const yMin = zeroBased ? 0 : Math.max(0, rawMin - spread * 0.2)
  const yMax = rawMax + spread * 0.2
  const range = yMax - yMin || 1

  const x = (index: number) =>
    PADDING.left +
    (points.length === 1 ? 0.5 : index / (points.length - 1)) *
      (WIDTH - PADDING.left - PADDING.right)

  const y = (value: number) =>
    PADDING.top + (1 - (value - yMin) / range) * (HEIGHT - PADDING.top - PADDING.bottom)

  const polyline = points.map((point, index) => `${x(index)},${y(point.value)}`).join(' ')
  const ticks = Array.from({ length: 4 }, (_, index) => yMin + (range * index) / 3)
  const firstLabel = points[0]?.label ?? ''
  const lastLabel = points[points.length - 1]?.label ?? ''

  return (
    <svg
      className="chart"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={ariaLabel}
    >
      {ticks.map((tick, index) => (
        <g key={index}>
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

      {points.length > 1 && <polyline className="chart-line" points={polyline} />}

      {points.map((point, index) => (
        <circle
          key={`${point.label}-${index}`}
          className="chart-point"
          cx={x(index)}
          cy={y(point.value)}
          r={index === points.length - 1 ? 4.5 : 3}
        >
          <title>{`${point.label}: ${point.value}${unit ? ` ${unit}` : ''}`}</title>
        </circle>
      ))}

      <text className="chart-label" x={PADDING.left} y={HEIGHT - 8}>
        {firstLabel}
      </text>
      <text className="chart-label" x={WIDTH - PADDING.right} y={HEIGHT - 8} textAnchor="end">
        {lastLabel}
      </text>
      {unit && (
        <text className="chart-label" x={WIDTH - PADDING.right} y={PADDING.top - 5} textAnchor="end">
          {unit}
        </text>
      )}
    </svg>
  )
}
