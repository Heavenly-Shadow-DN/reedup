import { useRef, useState } from 'react'
import { countWords, readingSpeedWpm, scoreAnswers } from '../lib/reading/metrics'
import { pickPassage } from '../lib/reading/sample'
import type { Passage } from '../lib/reading/sample'
import { saveMeasureAttempt } from '../lib/reading/measureStorage'

type Phase = 'idle' | 'reading' | 'quiz' | 'result'

function passageId(passage: Passage): string {
  // Короткий стабильный id без хранения всего текста.
  let hash = 0
  for (let i = 0; i < passage.text.length; i++) {
    hash = (hash * 31 + passage.text.charCodeAt(i)) | 0
  }
  return `p${(hash >>> 0).toString(36)}`
}

export default function MeasurePage({ ownerId = 'guest' }: { ownerId?: string }) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [passage, setPassage] = useState<Passage>(() => pickPassage())
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const savedRef = useRef(false)

  const wordCount = countWords(passage.text)
  const wpm = readingSpeedWpm(wordCount, elapsedMs)
  const correct = passage.questions.map((question) => question.correctIndex)
  const answerList = passage.questions.map((_, index) => answers[index] ?? -1)
  const score = scoreAnswers(answerList, correct)
  const answeredAll = Object.keys(answers).length === passage.questions.length

  function start() {
    setPassage(pickPassage())
    setAnswers({})
    setElapsedMs(0)
    savedRef.current = false
    setStartedAt(Date.now())
    setPhase('reading')
  }

  function finish() {
    if (startedAt === null) return
    setElapsedMs(Date.now() - startedAt)
    setPhase('quiz')
  }

  function showResult() {
    if (!savedRef.current) {
      savedRef.current = true
      const elapsed = startedAt === null ? 0 : Date.now() - startedAt
      // Время фиксируем по фактическому нажатию, а не по последнему рендеру.
      setElapsedMs(elapsed)
      saveMeasureAttempt(
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          at: Date.now(),
          wpm: readingSpeedWpm(wordCount, elapsed),
          score,
          total: passage.questions.length,
          elapsedMs: elapsed,
          wordCount,
          passageId: passageId(passage),
        },
        ownerId,
      )
    }
    setPhase('result')
  }

  function reset() {
    setPhase('idle')
    setStartedAt(null)
    setElapsedMs(0)
    setAnswers({})
    savedRef.current = false
  }

  return (
    <main className="app">
      <header className="header">
        <h1>Замер</h1>
        <p>Скорость и понимание</p>
      </header>

      {phase === 'idle' && (
        <section className="card">
          <p>Прочитайте текст в своём обычном темпе. Затем ответьте на вопросы.</p>
          <p className="muted">Слов в тексте: {wordCount}</p>
          <button onClick={start}>Начать</button>
        </section>
      )}

      {phase === 'reading' && (
        <section className="card">
          <p className="passage">{passage.text}</p>
          <button onClick={finish}>Закончил читать</button>
        </section>
      )}

      {phase === 'quiz' && (
        <section className="card">
          <h2>Вопросы</h2>
          {passage.questions.map((question, questionIndex) => (
            <fieldset key={question.id}>
              <legend>{question.text}</legend>
              {question.options.map((option, optionIndex) => (
                <label key={option}>
                  <input
                    type="radio"
                    name={question.id}
                    checked={answers[questionIndex] === optionIndex}
                    onChange={() =>
                      setAnswers({ ...answers, [questionIndex]: optionIndex })
                    }
                  />
                  {option}
                </label>
              ))}
            </fieldset>
          ))}
          <button onClick={showResult} disabled={!answeredAll}>
            Показать результат
          </button>
        </section>
      )}

      {phase === 'result' && (
        <section className="card">
          <h2>Результат</h2>
          <p className="metric">
            {wpm} <span>слов/мин</span>
          </p>
          <p>
            Понимание: {score} из {passage.questions.length}
          </p>
          <p className="muted">Время: {(elapsedMs / 1000).toFixed(1)} с</p>
          <button onClick={reset}>Ещё раз</button>
        </section>
      )}
    </main>
  )
}
