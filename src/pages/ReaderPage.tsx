import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { parseBookFile } from '../lib/reader/parse'
import type { BookParagraph } from '../lib/reader/parse'
import { DEFAULT_PARSE_LIMITS } from '../lib/reader/parse'
import { IconSearch } from '../components/Icons'
import {
  HIGHLIGHT_COLORS,
  splitIntoRuns,
  makeHighlight,
} from '../lib/reader/highlights'
import type { Highlight, HighlightColor } from '../lib/reader/highlights'
import type { StoredBook } from '../lib/reader/bookStorage'
import {
  listBooks,
  loadBook,
  saveBook,
  removeBook,
  releaseBook,
  progressPercent,
} from '../lib/reader/bookStorage'
import {
  loadReaderSettings,
  saveReaderSettings,
  FONT_SIZE_MIN,
  FONT_SIZE_MAX,
  PAD_MIN,
  PAD_MAX,
  LINE_HEIGHT_MIN,
  LINE_HEIGHT_MAX,
} from '../lib/reader/settings'
import type { ReaderSettings, ReaderFont, ReaderTheme, ReaderNav, ReaderOrientation } from '../lib/reader/settings'
import {
  columnPageCount,
  chapterProgress,
  charsInChapter,
  bookProgress,
} from '../lib/reader/paging'

type BookMeta = Awaited<ReturnType<typeof listBooks>>[number]

const MAX_BOOK_MB = Math.round(DEFAULT_PARSE_LIMITS.maxFileBytes / (1024 * 1024))

const FONT_STACKS: Record<ReaderFont, string> = {
  sans: "'Medeo Sans', system-ui, sans-serif",
  serif: "'Medeo Serif', Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'Cascadia Mono', Consolas, monospace",
}

const THEME_STYLES: Record<ReaderTheme, { bg: string; fg: string; muted: string }> = {
  white: { bg: '#ffffff', fg: '#171717', muted: '#737373' },
  cream: { bg: '#f7f2e7', fg: '#1c1a15', muted: '#6f6a5e' },
  gray: { bg: '#f2f2f2', fg: '#171717', muted: '#6b6b6b' },
  black: { bg: '#0a0a0a', fg: '#e5e5e5', muted: '#a3a3a3' },
}

/** «1 главу / 2 главы / 5 глав» */
function pluralChapters(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return `${n} главу`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} главы`
  return `${n} глав`
}

type ReaderProps = {
  ownerId: string
  /** Книга из каталога на главной: открыть сразу после загрузки списка. */
  initialBookId?: string | null
  onTargetConsumed?: () => void
}

export default function ReaderPage({ ownerId, initialBookId, onTargetConsumed }: ReaderProps) {
  const [books, setBooks] = useState<BookMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const [activeBook, setActiveBook] = useState<StoredBook | null>(null)
  const [deleteCandidate, setDeleteCandidate] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const pressTimer = useRef<number | null>(null)

  useEffect(() => {
    setLoading(true)
    listBooks(ownerId)
      .then(setBooks)
      .catch(() => setError('Не удалось открыть библиотеку.'))
      .finally(() => setLoading(false))
    return () => cancelPressTimer()
  }, [ownerId])

  function startPressTimer(id: string) {
    cancelPressTimer()
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null
      setDeleteCandidate(id)
    }, 600)
  }

  function cancelPressTimer() {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current)
      pressTimer.current = null
    }
  }

  const refreshList = useCallback(() => {
    listBooks(ownerId).then(setBooks).catch(() => undefined)
  }, [ownerId])

  async function handleFile(file: File) {
    setError('')
    setImporting(true)
    let parsed: Awaited<ReturnType<typeof parseBookFile>> | null = null
    try {
      parsed = await parseBookFile(file)
      const book: StoredBook = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        ownerId,
        title: parsed.title,
        author: parsed.author,
        addedAt: Date.now(),
        chapters: parsed.chapters,
        location: { chapter: 0, paragraph: 0, page: 0 },
        progress: 0,
      }
      await saveBook(book)
      refreshList()
      setUploadOpen(false)
    } catch (err) {
      const code = err instanceof Error ? err.message : 'unknown'
      if (import.meta.env.DEV) console.warn('Не удалось разобрать книгу:', code)
      setError(readerErrorText(code))
    } finally {
      // Blob-URL, созданные парсером, больше не нужны: в базе лежат зашифрованные байты.
      if (parsed) {
        for (const chapter of parsed.chapters) {
          for (const paragraph of chapter.paragraphs) {
            if (paragraph.image?.startsWith('blob:')) URL.revokeObjectURL(paragraph.image)
          }
        }
      }
      setImporting(false)
    }
  }

  async function openBook(id: string) {
    setError('')
    try {
      const book = await loadBook(id, ownerId)
      if (!book) {
        setError('Книга не найдена.')
        return
      }
      setActiveBook(book)
    } catch {
      setError('Не удалось открыть книгу.')
    }
  }

  function closeBook() {
    if (activeBook) releaseBook(activeBook.id)
    setActiveBook(null)
    refreshList()
  }

  // Открываем книгу, выбранную в каталоге на главной, когда список уже готов.
  useEffect(() => {
    if (!initialBookId || loading) return
    onTargetConsumed?.()
    if (!books.some((book) => book.id === initialBookId)) {
      setError('Книга из каталога не найдена. Возможно, её удалили с устройства.')
      return
    }
    void openBook(initialBookId)
    // openBook пересоздаётся каждый рендер: зависим только от цели и списка.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBookId, loading])

  const visibleBooks = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return books
    return books.filter((book) =>
      book.title.toLowerCase().includes(needle) ||
      book.author.toLowerCase().includes(needle),
    )
  }, [books, query])

  // Освобождаем картинки при уходе со страницы, но не на двойном монтировании
  // StrictMode: там activeBook ещё null и освобождать нечего.
  useEffect(() => {
    return () => {
      if (activeBook) releaseBook(activeBook.id)
    }
  }, [activeBook])

  if (activeBook) {
    return <ReadingView book={activeBook} onClose={closeBook} />
  }

  return (
    <main className="app reader-page">
      <header className="page-head">
        <h1>Читалка</h1>
        <p>Загрузите электронную книгу и читайте в спокойном оформлении.</p>
      </header>

      {books.length > 0 && (
        <div className="reader-search">
          <IconSearch size={17} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по названию или автору"
            aria-label="Поиск книги по названию или автору"
            spellCheck={false}
            maxLength={200}
          />
          {query && (
            <button
              type="button"
              className="reader-search-clear"
              aria-label="Очистить поиск"
              onClick={() => setQuery('')}
            >
              <IconClose />
            </button>
          )}
        </div>
      )}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : books.length === 0 ? (
        <p className="muted">Библиотека пуста. Нажмите кнопку загрузки, чтобы добавить книгу.</p>
      ) : visibleBooks.length === 0 ? (
        <p className="muted">По запросу «{query.trim()}» ничего не найдено.</p>
      ) : (
        <ul className="reader-list">
          {visibleBooks.map((book) => (
            <li
              key={book.id}
              className="reader-item"
              // Долгое зажатие (телефон) или правый клик (компьютер) → подтверждение удаления.
              onContextMenu={(e) => {
                e.preventDefault()
                setDeleteCandidate(book.id)
              }}
              onTouchStart={() => startPressTimer(book.id)}
              onTouchEnd={cancelPressTimer}
              onTouchMove={cancelPressTimer}
            >
              <button type="button" className="reader-item-main" onClick={() => void openBook(book.id)}>
                <strong>{book.title}</strong>
                <span className="reader-item-meta">
                  {book.author ? `${book.author} · ` : ''}
                  {book.chapterCount > 1 ? `${pluralChapters(book.chapterCount)} · ` : ''}
                  {progressPercent(book.progress)}%
                </span>
                <span className="reader-progress" aria-hidden="true">
                  <span style={{ width: `${progressPercent(book.progress)}%` }} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && <p className="reader-error">{error}</p>}

      <button type="button" className="reader-fab" aria-label="Загрузить книгу" onClick={() => { setError(''); setUploadOpen(true) }}>
        <IconUpload />
      </button>

      {deleteCandidate && (
        <div className="reader-modal-backdrop" onClick={() => setDeleteCandidate(null)}>
          <div
            className="reader-modal"
            role="dialog"
            aria-label="Удаление книги"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="reader-modal-head">
              <h2 id="delete-title">Удалить книгу?</h2>
              <button type="button" className="reader-icon-btn" aria-label="Отмена" onClick={() => setDeleteCandidate(null)}>
                <IconClose />
              </button>
            </div>
            <p className="reader-modal-warning">
              «{books.find((b) => b.id === deleteCandidate)?.title}» и её заметки будут удалены с устройства.
              Действие необратимо.
            </p>
            <div className="delete-actions">
              <button type="button" className="btn-ghost" onClick={() => setDeleteCandidate(null)}>
                Отмена
              </button>
              <button
                type="button"
                className="btn-solid"
                onClick={() => {
                  void removeBook(deleteCandidate, ownerId).then(refreshList)
                  setDeleteCandidate(null)
                }}
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}

      {uploadOpen && (
        <UploadModal
          importing={importing}
          error={error}
          onFile={(file) => void handleFile(file)}
          onClose={() => { setUploadOpen(false); setError('') }}
        />
      )}
    </main>
  )
}

/** Один абзац книги: заголовок/цитата, картинки, инлайн-форматирование и выделения. */
function Paragraph({
  paragraph,
  first,
  idx,
  highlights,
}: {
  paragraph: BookParagraph
  first: boolean
  idx: number
  highlights: Highlight[]
}) {
  // Картинка — отдельный блок без отступа.
  if (paragraph.image) {
    return (
      <p className="reader-image-wrap" data-idx={idx}>
        <img className="reader-image" src={paragraph.image} alt={paragraph.alt ?? ''} loading="lazy" />
      </p>
    )
  }
  const classNames = [
    paragraph.heading ? `reader-h${paragraph.heading}` : '',
    paragraph.blockquote ? 'reader-blockquote' : '',
    first ? 'reader-first' : '',
  ].filter(Boolean).join(' ')
  const runs = splitIntoRuns(paragraph, highlights)
  return (
    <p className={classNames || undefined} data-idx={idx}>
      {runs.map((run, i) => {
        let node: React.ReactNode = run.text
        if (run.bold) node = <strong>{node}</strong>
        if (run.italic) node = <em>{node}</em>
        if (run.strike) node = <s>{node}</s>
        if (run.note) {
          // Сноска: надстрочная цифра-кнопка; текст пояснения — в data-note.
          node = (
            <sup className="reader-note" data-note={run.note} role="button" tabIndex={-1}>
              {node}
            </sup>
          )
        } else if (run.sub) {
          node = <sub>{node}</sub>
        } else if (run.sup) {
          node = <sup>{node}</sup>
        }
        return run.color ? (
          <mark key={i} className={`hl hl-${run.color}`}>{node}</mark>
        ) : (
          <Fragment key={i}>{node}</Fragment>
        )
      })}
    </p>
  )
}

/** Символьное смещение границы (узел + offset) внутри абзаца — по сумме текстовых узлов. */
function offsetInParagraph(pEl: HTMLElement, node: Node, offset: number): number {
  if (node === pEl) {
    // Контейнер — сам абзац: offset = индекс ребёнка.
    let before = 0
    for (let i = 0; i < offset; i++) {
      before += (pEl.childNodes[i]?.textContent ?? '').length
    }
    return before
  }
  const walker = document.createTreeWalker(pEl, NodeFilter.SHOW_TEXT)
  let acc = 0
  let current = walker.nextNode()
  while (current) {
    if (current === node) return acc + offset
    acc += (current.textContent ?? '').length
    current = walker.nextNode()
  }
  return acc
}

function IconToc() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
  )
}

function IconUpload() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4" />
      <path d="m6 10 6-6 6 6" />
      <path d="M4 20h16" />
    </svg>
  )
}

function IconClose() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  )
}

function IconArrowLeft() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 12H5" />
      <path d="m12 19-7-7 7-7" />
    </svg>
  )
}

function IconGear() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

function UploadModal({
  importing,
  error,
  onFile,
  onClose,
}: {
  importing: boolean
  error: string
  onFile: (file: File) => void
  onClose: () => void
}) {
  return (
    <div className="reader-modal-overlay" onClick={onClose}>
      <div
        className="reader-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="reader-modal-head">
          <h2 id="upload-title">Загрузка книги</h2>
          <button type="button" className="reader-icon-btn" aria-label="Закрыть" onClick={onClose}>
            <IconClose />
          </button>
        </div>
        <input
          type="file"
          id="reader-file"
          accept=".txt,.fb2,.epub,text/plain,application/epub+zip"
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) onFile(file)
          }}
        />
        <label className="btn-solid" htmlFor="reader-file">
          {importing ? 'Разбираю файл…' : 'Выбрать файл'}
        </label>
        <p className="reader-modal-warning">
          Поддерживаются форматы <strong>TXT, FB2 и EPUB</strong> до {MAX_BOOK_MB} МБ. Файл разбирается
          на устройстве и не отправляется на сервер. Большие книги с картинками разбираются дольше.
        </p>
        {error && <p className="reader-error">{error}</p>}
      </div>
    </div>
  )
}

/** Человеческие сообщения вместо внутренних кодов парсера. */
function readerErrorText(code: string): string {
  if (code === 'file-too-large') {
    return `Файл больше ${MAX_BOOK_MB} МБ. Для очень больших изданий разбейте книгу на части.`
  }
  if (code === 'epub-too-large' || code === 'epub-entry-too-large' || code === 'epub-compression-ratio') {
    return 'Книга слишком большая после распаковки. Похоже на повреждённый архив или защиту от копирования.'
  }
  if (code.startsWith('unsupported-format')) return 'Такой формат не поддерживается.'
  if (/quota|storage/i.test(code)) {
    return 'Файл разобран, но не хватило места на устройстве. Освободите память и попробуйте снова.'
  }
  return 'Не удалось разобрать файл. Возможно, он повреждён или имеет нестандартную структуру.'
}

function ReadingView({ book, onClose }: { book: StoredBook; onClose: () => void }) {
  const [settings, setSettings] = useState(loadReaderSettings)
  const [chapterIndex, setChapterIndex] = useState(() => Math.min(book.location.chapter, book.chapters.length - 1))
  const [page, setPage] = useState(book.location.page ?? 0)
  const [totalPages, setTotalPages] = useState(1)
  const [uiVisible, setUiVisible] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tocOpen, setTocOpen] = useState(false)
  const [highlights, setHighlights] = useState<Highlight[]>(book.highlights ?? [])
  const [selection, setSelection] = useState<{
    paragraph: number
    start: number
    end: number
    text: string
    x: number
    y: number
  } | null>(null)
  /** Текст открытой сноски (шторка снизу). */
  const [noteText, setNoteText] = useState<string | null>(null)
  const columnsRef = useRef<HTMLDivElement>(null)
  const touchStartX = useRef<number | null>(null)
  const restoredRef = useRef(false)

  const chapter = book.chapters[chapterIndex] ?? book.chapters[0]
  const theme = THEME_STYLES[settings.theme]
  const navTap = settings.navMode === 'tap'
  const navSwipe = settings.navMode === 'swipe'
  const chapterHighlights = highlights.filter((h) => h.chapter === chapterIndex)

  const update = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      saveReaderSettings(next)
      return next
    })
  }, [])

  // Ориентация экрана — где браузер умеет блокировать (телефон, нативная оболочка).
  useEffect(() => {
    const orientation = window.screen?.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined
    if (settings.orientation !== 'auto' && orientation?.lock) {
      orientation.lock(settings.orientation).catch(() => {
        // На десктопе блокировка не поддерживается — оставляем как есть.
      })
    }
  }, [settings.orientation])

  // Что делать после смены главы: начать с первой страницы или прийти на последнюю.
  const pendingChapterEdge = useRef<'start' | 'end' | null>(null)

  const turnPage = useCallback((delta: number) => {
    const lastChapter = book.chapters.length - 1
    if (delta > 0 && page >= totalPages - 1) {
      if (chapterIndex >= lastChapter) return
      pendingChapterEdge.current = 'start'
      setChapterIndex(chapterIndex + 1)
      setPage(0)
      return
    }
    if (delta < 0 && page <= 0) {
      if (chapterIndex <= 0) return
      pendingChapterEdge.current = 'end'
      setChapterIndex(chapterIndex - 1)
      setPage(0)
      return
    }
    setPage(page + delta)
  }, [chapterIndex, page, totalPages, book.chapters.length])

  // Пересчёт страниц после рендера текста и смены настроек.
  const measure = useCallback(() => {
    const el = columnsRef.current
    if (!el) return 1
    const pad = settings.pad
    // Ширина колонки = экран минус боковые поля; зазор = 2*pad ⇒ шаг скролла = ширина экрана.
    const columnWidth = Math.max(120, el.clientWidth - pad * 2)
    el.style.columnWidth = `${columnWidth}px`
    const total = columnPageCount(el.scrollWidth, el.clientWidth)
    const offset = el.clientWidth
    let target = page
    if (pendingChapterEdge.current === 'end') target = total - 1
    if (pendingChapterEdge.current === 'start') target = 0
    pendingChapterEdge.current = null
    target = Math.min(Math.max(0, target), total - 1)
    el.scrollLeft = target * offset
    setTotalPages((prev) => (prev === total ? prev : total))
    if (target !== page) setPage(target)
    // Восстановление сохранённой позиции — только при первом открытии.
    if (!restoredRef.current) {
      restoredRef.current = true
      const saved = book.location
      if (saved.chapter === chapterIndex && (saved.page ?? 0) > 0) {
        const savedPage = Math.min(saved.page, total - 1)
        el.scrollLeft = savedPage * offset
        setPage(savedPage)
      }
    }
    return total
  }, [settings.pad, page, chapterIndex, book.location])

  useEffect(() => {
    measure()
  }, [chapter, settings, measure])

  // Пересчёт при изменении размеров окна (поворот, resize).
  useEffect(() => {
    const onResize = () => measure()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [measure])

  // Сохранение позиции и выделений (с debounce, чтобы не писать на каждое листание).
  useEffect(() => {
    const inside = chapterProgress(page, totalPages) * charsInChapter(chapter)
    const progress = bookProgress(book.chapters, chapterIndex, inside)
    const current: StoredBook = {
      ...book,
      location: { chapter: chapterIndex, paragraph: 0, page },
      progress,
      highlights,
    }
    const timer = window.setTimeout(() => void saveBook(current), 500)
    return () => window.clearTimeout(timer)
  }, [book, chapterIndex, page, totalPages, chapter, highlights])

  // Клавиатура: стрелки листают всегда (компьютер).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'ArrowRight' || event.key === 'PageDown') turnPage(1)
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') turnPage(-1)
      if (event.key === 'Escape') setUiVisible((v) => !v)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [turnPage])

  // Кнопки громкости — только в нативной оболочке (плагин @jofr/capacitor-volume-buttons).
  useEffect(() => {
    const capacitor = (window as unknown as { Capacitor?: { Plugins?: Record<string, { addListener?: (e: string, cb: (d: { direction: string }) => void) => unknown }> } }).Capacitor
    const volume = capacitor?.Plugins?.VolumeButtons
    if (!volume?.addListener) return
    const handle = volume.addListener('volumePressed', ({ direction }) => {
      turnPage(direction === 'up' ? -1 : 1)
    }) as { remove?: () => void } | null
    return () => {
      handle?.remove?.()
    }
  }, [turnPage])

  // Клик: боковые зоны листают (в режиме «тап»), центр показывает/прячет интерфейс.
  function handleClick(event: React.MouseEvent<HTMLDivElement>) {
    // Клик после выделения текста — не листаем и не прячем интерфейс.
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed) return
    const x = event.clientX / window.innerWidth
    if (x > 0.3 && x < 0.7) {
      setUiVisible((v) => !v)
      setSettingsOpen(false)
      setTocOpen(false)
      setSelection(null)
      return
    }
    if (navTap) turnPage(x <= 0.3 ? -1 : 1)
  }

  // Завершение выделения текста → предлагаем окрасить фрагмент.
  function handleSelectEnd(event: React.MouseEvent | React.TouchEvent) {
    const sel = window.getSelection()
    const clientX = 'clientX' in event ? event.clientX : event.changedTouches[0]?.clientX
    const clientY = 'clientY' in event ? event.clientY : event.changedTouches[0]?.clientY
    if (!sel || sel.isCollapsed || !columnsRef.current) {
      setSelection(null)
      return
    }
    const range = sel.getRangeAt(0)
    const pEl = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)
      ?.closest('p[data-idx]')
    if (!pEl) {
      setSelection(null)
      return
    }
    const idx = Number((pEl as HTMLElement).dataset.idx)
    const paragraph = book.chapters[chapterIndex]?.paragraphs[idx]
    if (!paragraph) {
      setSelection(null)
      return
    }
    const start = offsetInParagraph(pEl as HTMLElement, range.startContainer, range.startOffset)
    // Конец считаем только если он в том же абзаце, иначе берём абзац целиком.
    const endEl = (range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement)?.closest('p[data-idx]')
    const end = endEl === pEl
      ? offsetInParagraph(pEl as HTMLElement, range.endContainer, range.endOffset)
      : paragraph.text.length
    if (end <= start) {
      setSelection(null)
      return
    }
    setSelection({
      paragraph: idx,
      start,
      end,
      text: paragraph.text.slice(start, end),
      x: clientX ?? 0,
      y: clientY ?? 0,
    })
  }

  function addHighlight(color: HighlightColor) {
    if (!selection) return
    const mark = makeHighlight(chapterIndex, selection.paragraph, selection.start, selection.end, color, selection.text)
    setHighlights((prev) => [...prev, mark])
    window.getSelection()?.removeAllRanges()
    setSelection(null)
  }

  function removeHighlight(id: string) {
    setHighlights((prev) => prev.filter((h) => h.id !== id))
  }

  function jumpToChapter(next: number) {
    setSelection(null)
    setTocOpen(false)
    setSettingsOpen(false)
    setUiVisible(false)
    pendingChapterEdge.current = 'start'
    setChapterIndex(next)
    setPage(0)
  }

  function handleTouchStart(event: React.TouchEvent) {
    touchStartX.current = event.touches[0]?.clientX ?? null
  }

  function handleTouchEnd(event: React.TouchEvent) {
    // Завершение выделения текста пальцем — не листаем.
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed) {
      handleSelectEnd(event)
      return
    }
    const start = touchStartX.current
    touchStartX.current = null
    if (!navSwipe || start === null) return
    const delta = (event.changedTouches[0]?.clientX ?? start) - start
    if (Math.abs(delta) < 48) return
    turnPage(delta < 0 ? 1 : -1)
  }

  // Колесо мыши — листание на компьютере.
  useEffect(() => {
    const el = columnsRef.current
    if (!el) return
    function onWheel(event: WheelEvent) {
      if (Math.abs(event.deltaY) < 10) return
      event.preventDefault()
      turnPage(event.deltaY > 0 ? 1 : -1)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [turnPage])

  const percent = Math.round(bookProgress(book.chapters, chapterIndex, chapterProgress(page, totalPages) * charsInChapter(chapter)) * 100)

  return (
    <div
      className={`reader-screen theme-${settings.theme} ${uiVisible ? 'chrome-visible' : 'chrome-hidden'}`}
      style={{
        background: theme.bg,
        color: theme.fg,
        ['--reader-bg' as string]: theme.bg,
        ['--reader-fg' as string]: theme.fg,
        ['--reader-muted' as string]: theme.muted,
      }}
    >
      <div
        className="reader-paged"
        onClick={handleClick}
        onMouseUp={handleSelectEnd}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div
          ref={columnsRef}
          className="reader-columns"
          onClick={(event) => {
            // Тап по сноске — открываем шторку, не листаем и не прячем интерфейс.
            const target = (event.target as HTMLElement).closest('sup.reader-note') as HTMLElement | null
            if (target?.dataset.note) {
              event.stopPropagation()
              setNoteText(target.dataset.note)
            }
          }}
          style={{
            fontFamily: FONT_STACKS[settings.font],
            fontSize: settings.fontSize,
            lineHeight: settings.lineHeight / 10,
            padding: `0 ${settings.pad}px`,
            columnGap: settings.pad * 2,
            hyphens: settings.hyphenation ? 'auto' : 'manual',
          }}
        >
          {chapter.title ? (
            <p className="reader-h1 reader-chapter-title">{chapter.title}</p>
          ) : null}
          {chapter.paragraphs.map((paragraph, index) => (
            <Paragraph
              key={index}
              paragraph={paragraph}
              first={index === 0 && !chapter.title}
              idx={index}
              highlights={chapterHighlights.filter((h) => h.paragraph === index)}
            />
          ))}
        </div>
      </div>

      <div className={`reader-chrome ${uiVisible ? '' : 'chrome-hidden'}`}>
        <button type="button" className="reader-chrome-btn" aria-label="Вернуться к списку книг" onClick={onClose}>
          <IconArrowLeft />
        </button>
        <div className="reader-chrome-right">
          <button
            type="button"
            className={`reader-chrome-btn ${tocOpen ? 'active' : ''}`}
            aria-label="Содержание"
            onClick={() => {
              setTocOpen((v) => !v)
              setSettingsOpen(false)
              setSelection(null)
            }}
          >
            <IconToc />
          </button>
          <button
            type="button"
            className={`reader-chrome-btn ${settingsOpen ? 'active' : ''}`}
            aria-label="Настройки оформления"
            onClick={() => {
              setSettingsOpen((v) => !v)
              setTocOpen(false)
              setSelection(null)
            }}
          >
            <IconGear />
          </button>
        </div>
      </div>

      {uiVisible && (
        <>
          <div className="reader-hint">
            {chapter.title ? `${chapter.title} · ` : ''}Глава {chapterIndex + 1} из {book.chapters.length}
            {' · '}стр. {page + 1} / {totalPages}
            {' · '}{percent}%
          </div>
          {settingsOpen && <SettingsPanel settings={settings} onChange={update} onClose={() => setSettingsOpen(false)} />}
          {tocOpen && (
            <TocPanel
              book={book}
              chapterIndex={chapterIndex}
              highlights={highlights}
              onJump={jumpToChapter}
              onRemoveHighlight={removeHighlight}
              onClose={() => setTocOpen(false)}
            />
          )}
        </>
      )}

      {selection && (
        <div
          className="selection-popup"
          style={{ left: Math.min(selection.x, window.innerWidth - 170), top: Math.max(8, selection.y - 52) }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {HIGHLIGHT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={`selection-swatch swatch-hl-${color}`}
              aria-label={`Выделить цветом ${color}`}
              onClick={() => addHighlight(color)}
            />
          ))}
        </div>
      )}

      {noteText !== null && (
        <>
          <div className="note-sheet-backdrop" onClick={() => setNoteText(null)} />
          <aside className="note-sheet" role="dialog" aria-label="Пояснение">
            <div className="note-sheet-grab" aria-hidden="true" />
            <p className="note-sheet-body">{noteText}</p>
          </aside>
        </>
      )}
    </div>
  )
}

function TocPanel({
  book,
  chapterIndex,
  highlights,
  onJump,
  onRemoveHighlight,
  onClose,
}: {
  book: StoredBook
  chapterIndex: number
  highlights: Highlight[]
  onJump: (chapter: number) => void
  onRemoveHighlight: (id: string) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'chapters' | 'quotes'>('chapters')
  const [colorFilter, setColorFilter] = useState<'all' | HighlightColor>('all')
  const quotes = [...highlights]
    .filter((h) => colorFilter === 'all' || h.color === colorFilter)
    .sort((a, b) => a.chapter - b.chapter || a.paragraph - b.paragraph || a.start - b.start)

  return (
    <aside className="reader-settings reader-toc" role="dialog" aria-label="Содержание">
      <div className="reader-settings-head">
        <h2>{tab === 'chapters' ? 'Содержание' : 'Цитаты'}</h2>
        <button type="button" className="reader-icon-btn" aria-label="Закрыть содержание" onClick={onClose}>
          <IconClose />
        </button>
      </div>

      <div className="toc-tabs">
        <button type="button" className={tab === 'chapters' ? 'active' : ''} onClick={() => setTab('chapters')}>
          Главы
        </button>
        <button
          type="button"
          className={tab === 'quotes' ? 'active' : ''}
          onClick={() => {
            setTab('quotes')
            setColorFilter('all')
          }}
        >
          Цитаты{highlights.length > 0 ? ` · ${highlights.length}` : ''}
        </button>
      </div>

      {tab === 'quotes' && (
        <div className="quote-filters">
          <button
            type="button"
            className={`quote-filter ${colorFilter === 'all' ? 'active' : ''}`}
            aria-label="Все цитаты"
            onClick={() => setColorFilter('all')}
          >
            Все
          </button>
          {HIGHLIGHT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={`quote-filter quote-dot dot-${color} ${colorFilter === color ? 'active' : ''}`}
              aria-label={`Только цвет ${color}`}
              onClick={() => setColorFilter(color)}
            />
          ))}
        </div>
      )}

      {tab === 'chapters' ? (
        <ul className="toc-list">
          {book.chapters.map((c, i) => (
            <li key={i}>
              <button
                type="button"
                className={`toc-item ${i === chapterIndex ? 'current' : ''}`}
                onClick={() => onJump(i)}
              >
                <span className="toc-item-title">{c.title || `Глава ${i + 1}`}</span>
                <span className="toc-item-num">{i + 1}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="toc-list">
          {quotes.length === 0 ? (
            <li className="toc-empty">Выделите текст в книге — цитата сохранится здесь.</li>
          ) : (
            quotes.map((h) => (
              <li key={h.id} className="quote-item">
                <button type="button" className="quote-main" onClick={() => onJump(h.chapter)}>
                  <span className={`quote-dot dot-${h.color}`} aria-hidden="true" />
                  <span className="quote-text">{h.text}</span>
                  <span className="quote-meta">{book.chapters[h.chapter]?.title || `Глава ${h.chapter + 1}`}</span>
                </button>
                <button
                  type="button"
                  className="reader-remove"
                  aria-label="Удалить цитату"
                  onClick={() => onRemoveHighlight(h.id)}
                >
                  <IconClose />
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </aside>
  )
}

function SettingsPanel({
  settings,
  onChange,
  onClose,
}: {
  settings: ReaderSettings
  onChange: (patch: Partial<ReaderSettings>) => void
  onClose: () => void
}) {
  return (
    <aside className="reader-settings" role="dialog" aria-label="Настройки оформления">
      <div className="reader-settings-head">
        <h2>Оформление</h2>
        <button type="button" className="reader-icon-btn" aria-label="Закрыть настройки" onClick={onClose}>
          <IconClose />
        </button>
      </div>

      <div className="settings-pill" aria-label="Ползунки оформления">
        <PillSlider
          label="Размер"
          icon={<span className="pill-icon-aa">Aa</span>}
          min={FONT_SIZE_MIN}
          max={FONT_SIZE_MAX}
          value={settings.fontSize}
          onChange={(v) => onChange({ fontSize: v })}
        />
        <PillSlider
          label="Поля"
          icon={<IconMargins />}
          min={PAD_MIN}
          max={PAD_MAX}
          value={settings.pad}
          onChange={(v) => onChange({ pad: v })}
        />
        <PillSlider
          label="Строки"
          icon={<IconLineSpacing />}
          min={LINE_HEIGHT_MIN}
          max={LINE_HEIGHT_MAX}
          value={settings.lineHeight}
          onChange={(v) => onChange({ lineHeight: v })}
        />
      </div>

      <div className="settings-row">
        <span className="settings-label">Шрифт</span>
        <Segmented
          value={settings.font}
          options={[
            { value: 'sans', label: 'Sans' },
            { value: 'serif', label: 'Serif' },
            { value: 'mono', label: 'Mono' },
          ]}
          onChange={(v) => onChange({ font: v as ReaderFont })}
        />
      </div>

      <div className="settings-row">
        <span className="settings-label">Фон</span>
        <div className="theme-swatches">
          {(['white', 'cream', 'gray', 'black'] as ReaderTheme[]).map((t) => (
            <button
              key={t}
              type="button"
              className={`theme-swatch swatch-${t} ${settings.theme === t ? 'active' : ''}`}
              aria-label={`Фон ${t}`}
              onClick={() => onChange({ theme: t })}
            />
          ))}
        </div>
      </div>

      <div className="settings-row">
        <span className="settings-label">Ориентация</span>
        <Segmented
          value={settings.orientation}
          options={[
            { value: 'auto', label: 'Авто' },
            { value: 'portrait', label: 'Книга' },
            { value: 'landscape', label: 'Альбом' },
          ]}
          onChange={(v) => onChange({ orientation: v as ReaderOrientation })}
        />
      </div>

      <div className="settings-row">
        <span className="settings-label">Листание</span>
        <Segmented
          value={settings.navMode}
          options={[
            { value: 'tap', label: 'Тап' },
            { value: 'swipe', label: 'Смах' },
          ]}
          onChange={(v) => onChange({ navMode: v as ReaderNav })}
        />
      </div>

      <div className="settings-row">
        <span className="settings-label">Перенос слов</span>
        <button
          type="button"
          className={`settings-toggle ${settings.hyphenation ? 'on' : ''}`}
          role="switch"
          aria-checked={settings.hyphenation}
          onClick={() => onChange({ hyphenation: !settings.hyphenation })}
        >
          <span className="settings-toggle-knob" />
        </button>
      </div>

      <p className="settings-note">
        Стрелки и колесо мыши работают всегда. Кнопки громкости — на телефоне после сборки нативной
        оболочки.
      </p>
    </aside>
  )
}

function PillSlider({
  label,
  icon,
  min,
  max,
  value,
  onChange,
}: {
  label: string
  icon: React.ReactNode
  min: number
  max: number
  value: number
  onChange: (value: number) => void
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const fraction = Math.min(1, Math.max(0, (value - min) / (max - min)))

  const setFromPointer = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.height === 0) return
    const f = 1 - (clientY - rect.top) / rect.height
    const next = Math.round(min + Math.min(1, Math.max(0, f)) * (max - min))
    if (next !== value) onChange(next)
  }

  return (
    <div className="pill-slider">
      <div
        ref={trackRef}
        className={`pill-track ${fraction > 0.14 ? 'fill-under-icon' : ''}`}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(max, value + 1))
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(min, value - 1))
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setFromPointer(e.clientY)
        }}
        onPointerMove={(e) => {
          if (e.buttons & 1) setFromPointer(e.clientY)
        }}
      >
        <div className="pill-fill" style={{ height: `${fraction * 100}%` }} />
        <span className="pill-icon">{icon}</span>
      </div>
      <span className="pill-slider-label">{label}</span>
    </div>
  )
}

function IconMargins() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M9 7h11M9 12h11M9 17h11" strokeWidth="1.6" />
      <path d="M4 3v18" />
    </svg>
  )
}

function IconLineSpacing() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  )
}

function Segmented({
  value,
  options,
  onChange,
}: {
  value: string
  options: Array<{ value: string; label: string }>
  onChange: (value: string) => void
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className={value === option.value ? 'active' : ''}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
