import { useEffect, useMemo, useState } from 'react'
import { LineChart, type ChartPoint } from './LineChart'
import { IconBook, IconChart, IconShield } from './Icons'
import { listBooks, progressPercent, type BookMeta } from '../lib/reader/bookStorage'
import { loadAttempts } from '../lib/schulte/storage'
import { summarize, formatDuration } from '../lib/schulte/stats'
import { loadPyramidAttempts } from '../lib/pyramid/storage'
import { summarizePyramid } from '../lib/pyramid/pyramid'
import { comprehensionPercent, loadMeasureAttempts, type MeasureAttempt } from '../lib/reading/measureStorage'
import type { SchulteAttempt } from '../lib/schulte/types'
import type { PyramidAttempt } from '../lib/pyramid/pyramid'

type Props = {
  ownerId: string
}

type Data = {
  books: BookMeta[]
  schulte: SchulteAttempt[]
  pyramid: PyramidAttempt[]
  measures: MeasureAttempt[]
}

const EMPTY: Data = { books: [], schulte: [], pyramid: [], measures: [] }

function shortDate(at: number): string {
  const date = new Date(at)
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}`
}

function average(values: number[]): number {
  if (values.length === 0) return 0
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
}

function series(values: number[], at: number[], unit: number): ChartPoint[] {
  return values.slice(-12).map((value, index) => ({
    label: shortDate(at[at.length - values.slice(-12).length + index] ?? Date.now()),
    value: Math.round(value * unit * 10) / 10,
  }))
}

export function ProfileStats({ ownerId }: Props) {
  const [data, setData] = useState<Data>(EMPTY)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setData({
      ...EMPTY,
      schulte: loadAttempts(ownerId),
      pyramid: loadPyramidAttempts(ownerId),
      measures: loadMeasureAttempts(ownerId),
    })
    listBooks(ownerId)
      .then((books) => {
        if (alive) setData((current) => ({ ...current, books }))
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [ownerId])

  const bookStats = useMemo(() => {
    const total = data.books.length
    const finished = data.books.filter((book) => book.progress >= 0.98)
    const inProgress = data.books.filter((book) => book.progress > 0 && book.progress < 0.98)
    const avg = total === 0
      ? 0
      : Math.round(data.books.reduce((sum, book) => sum + book.progress, 0) / total * 100)
    return { total, finished, inProgress, avg }
  }, [data.books])

  const schulteStats = useMemo(() => summarize(data.schulte), [data.schulte])
  const pyramidStats = useMemo(() => summarizePyramid(data.pyramid), [data.pyramid])

  const measureStats = useMemo(() => {
    const attempts = data.measures
    if (attempts.length === 0) {
      return { latest: null as MeasureAttempt | null, avgWpm: 0, avgUnderstanding: 0 }
    }
    return {
      latest: attempts[attempts.length - 1],
      avgWpm: average(attempts.map((attempt) => attempt.wpm)),
      avgUnderstanding: average(attempts.map(comprehensionPercent)),
    }
  }, [data.measures])

  const schultePoints = useMemo(
    () => series(data.schulte.map((attempt) => attempt.durationMs), data.schulte.map((attempt) => attempt.at), 1 / 1000),
    [data.schulte],
  )
  const pyramidPoints = useMemo(
    () => series(data.pyramid.map((attempt) => attempt.durationMs), data.pyramid.map((attempt) => attempt.at), 1 / 1000),
    [data.pyramid],
  )
  const wpmPoints = useMemo(
    () => series(data.measures.map((attempt) => attempt.wpm), data.measures.map((attempt) => attempt.at), 1),
    [data.measures],
  )
  const understandingPoints = useMemo(
    () => series(data.measures.map(comprehensionPercent), data.measures.map((attempt) => attempt.at), 1),
    [data.measures],
  )

  if (loading) return <p className="muted">Собираю статистику…</p>

  return (
    <div className="profile-stats">
      <section className="card stats-card">
        <div className="stats-card-head">
          <span className="stats-icon" aria-hidden="true"><IconBook /></span>
          <div>
            <h2>Книги</h2>
            <p className="muted">Прогресс по книгам, которые лежат на этом устройстве.</p>
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat">
            <span>Всего</span>
            <b>{bookStats.total}</b>
          </div>
          <div className="stat">
            <span>Дочитано</span>
            <b>{bookStats.finished.length}</b>
          </div>
          <div className="stat">
            <span>Средний прогресс</span>
            <b>{bookStats.avg}%</b>
          </div>
        </div>

        {bookStats.total === 0 ? (
          <p className="stats-empty">Добавьте книгу в читалке — здесь появится прогресс.</p>
        ) : (
          <ul className="profile-book-list">
            {[...data.books]
              .sort((a, b) => b.addedAt - a.addedAt)
              .slice(0, 5)
              .map((book) => (
                <li key={book.id}>
                  <div className="profile-book-title">
                    <strong>{book.title}</strong>
                    <span>{book.author || 'Без автора'}</span>
                  </div>
                  <div className="profile-book-progress" aria-label={`Прочитано ${progressPercent(book.progress)}%`}>
                    <span style={{ width: `${progressPercent(book.progress)}%` }} />
                  </div>
                  <span className="profile-book-percent">{progressPercent(book.progress)}%</span>
                </li>
              ))}
          </ul>
        )}
        {bookStats.inProgress.length > 0 && (
          <p className="stats-note">В процессе: {bookStats.inProgress.length}. Дочитанных: {bookStats.finished.length}.</p>
        )}
      </section>

      <section className="card stats-card">
        <div className="stats-card-head">
          <span className="stats-icon" aria-hidden="true"><IconChart /></span>
          <div>
            <h2>Таблицы Шульте</h2>
            <p className="muted">Время прохождения и ошибки за всё время.</p>
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat">
            <span>Лучшее</span>
            <b>{schulteStats.count ? formatDuration(schulteStats.bestMs) : '—'}</b>
          </div>
          <div className="stat">
            <span>Среднее</span>
            <b>{schulteStats.count ? formatDuration(schulteStats.avgMs) : '—'}</b>
          </div>
          <div className="stat">
            <span>Подходов</span>
            <b>{schulteStats.count}</b>
          </div>
        </div>

        <LineChart
          points={schultePoints}
          unit="с"
          ariaLabel="График времени прохождения таблиц Шульте"
          emptyText="Пройдите таблицу дважды — появится график."
        />
      </section>

      <section className="card stats-card">
        <div className="stats-card-head">
          <span className="stats-icon" aria-hidden="true"><IconChart /></span>
          <div>
            <h2>Пирамида слов</h2>
            <p className="muted">Скорость чтения боковым зрением.</p>
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat">
            <span>Лучшее</span>
            <b>{pyramidStats.count ? formatDuration(pyramidStats.bestMs) : '—'}</b>
          </div>
          <div className="stat">
            <span>Среднее</span>
            <b>{pyramidStats.count ? formatDuration(pyramidStats.avgMs) : '—'}</b>
          </div>
          <div className="stat">
            <span>Подходов</span>
            <b>{pyramidStats.count}</b>
          </div>
        </div>

        <LineChart
          points={pyramidPoints}
          unit="с"
          ariaLabel="График времени прохождения пирамиды слов"
          emptyText="Пройдите пирамиду дважды — появится график."
        />
      </section>

      <section className="card stats-card">
        <div className="stats-card-head">
          <span className="stats-icon" aria-hidden="true"><IconShield /></span>
          <div>
            <h2>Скорость и понимание</h2>
            <p className="muted">Результаты замеров чтения.</p>
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat">
            <span>Последняя скорость</span>
            <b>{measureStats.latest ? `${measureStats.latest.wpm} сл/мин` : '—'}</b>
          </div>
          <div className="stat">
            <span>Средняя скорость</span>
            <b>{measureStats.latest ? `${measureStats.avgWpm} сл/мин` : '—'}</b>
          </div>
          <div className="stat">
            <span>Понимание</span>
            <b>{measureStats.latest ? `${measureStats.avgUnderstanding}%` : '—'}</b>
          </div>
        </div>

        <div className="profile-charts">
          <div>
            <h3>Скорость</h3>
            <LineChart
              points={wpmPoints}
              unit="сл/мин"
              ariaLabel="График скорости чтения"
              emptyText="Пройдите замер — появится график скорости."
            />
          </div>
          <div>
            <h3>Понимание</h3>
            <LineChart
              points={understandingPoints}
              unit="%"
              ariaLabel="График понимания текста"
              emptyText="Пройдите замер — появится график понимания."
            />
          </div>
        </div>
      </section>
    </div>
  )
}
