import type { SchulteCell } from '../lib/schulte/types'

type Phase = 'idle' | 'running' | 'paused' | 'done'

type Props = {
  cells: SchulteCell[]
  size: number
  centerDot: boolean
  phase: Phase
  wrongIndex: number | null
  onCell: (index: number, value: string) => void
}

export function SchulteGrid({
  cells,
  size,
  centerDot,
  phase,
  wrongIndex,
  onCell,
}: Props) {
  return (
    <div className="grid-frame">
      <div
        className="schulte-grid"
        style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
      >
        {cells.map((cell, index) => (
          <button
            key={cell.id}
            type="button"
            className={`schulte-cell${wrongIndex === index ? ' wrong' : ''}`}
            onClick={() => onCell(index, cell.value)}
            disabled={phase !== 'running'}
            aria-label={`Клетка ${cell.value}`}
          >
            {cell.value}
          </button>
        ))}
      </div>
      {centerDot && <span className="center-dot" aria-hidden="true" />}
    </div>
  )
}
