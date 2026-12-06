import { useEffect, useMemo, useState } from 'react'
import {
  GENRES,
  SOURCE_HOME,
  SOURCE_LABEL,
  booksByGenre,
  searchCatalog,
  sourcePageUrl,
  type CatalogBook,
} from '../lib/catalog/books'
import { importCatalogBook, importErrorText } from '../lib/catalog/import'
import { listBooks } from '../lib/reader/bookStorage'
import { IconBook, IconExternal, IconPlay, IconSearch } from '../components/Icons'

type Props = {
  ownerId: string
  onOpenBook: (bookId: string) => void
}

function libraryKey(title: string, author: string): string {
  return `${title.trim().toLowerCase()}::${author.trim().toLowerCase()}`
}

function pluralBooks(count: number): string {
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 === 1 && mod100 !== 11) return `${count} книга`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} книги`
  return `${count} книг`
}

function CatalogCard({
  book,
  imported,
  busy,
  onRead,
}: {
  book: CatalogBook
  imported: boolean
  busy: boolean
  onRead: (book: CatalogBook) => void
}) {
  return (
    <article className="catalog-card">
      <div className={`catalog-cover tone-${book.tone}`} aria-hidden="true">
        <span className="catalog-cover-author">{book.author}</span>
        <strong className="catalog-cover-title">{book.title}</strong>
        <span className="catalog-cover-year">{book.year}</span>
      </div>

      <div className="catalog-body">
        <h3>{book.title}</h3>
        <p className="catalog-author">
          {book.author} · {book.year}
        </p>
        <p className="catalog-desc">{book.description}</p>

        <div className="catalog-actions">
          <button
            type="button"
            className="btn-solid btn-small"
            disabled={busy}
            onClick={() => onRead(book)}
          >
            {imported ? <IconBook size={15} /> : <IconPlay size={15} />}
            {busy ? 'Скачиваю…' : imported ? 'Открыть' : 'Читать'}
          </button>
          <a
            className="catalog-source"
            href={sourcePageUrl(book)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <IconExternal size={14} />
            {SOURCE_LABEL}
          </a>
        </div>
      </div>
    </article>
  )
}

export default function HomePage({ ownerId, onOpenBook }: Props) {
  const [query, setQuery] = useState('')
  const [library, setLibrary] = useState<Set<string>>(new Set())
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    listBooks(ownerId)
      .then((books) => {
        if (!alive) return
        setLibrary(new Set(books.map((book) => libraryKey(book.title, book.author))))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [ownerId])

  const results = useMemo(() => searchCatalog(query), [query])
  const searching = query.trim().length > 0

  async function handleRead(book: CatalogBook) {
    if (busyId !== null) return
    setError('')
    setBusyId(book.id)
    try {
      const { id } = await importCatalogBook(book, ownerId)
      setLibrary((current) => new Set(current).add(libraryKey(book.title, book.author)))
      onOpenBook(id)
    } catch (err) {
      const code = err instanceof Error ? err.message : 'unknown'
      if (import.meta.env.DEV) console.warn('Каталог: не удалось загрузить книгу:', code)
      setError(importErrorText(code))
    } finally {
      setBusyId(null)
    }
  }

  function renderCard(book: CatalogBook) {
    return (
      <CatalogCard
        key={book.id}
        book={book}
        imported={library.has(libraryKey(book.title, book.author))}
        busy={busyId === book.id}
        onRead={(item) => void handleRead(item)}
      />
    )
  }

  return (
    <main className="app home-page">
      <section className="home-hero">
        <div className="home-hero-text">
          <p className="home-eyebrow">Русская классика · {SOURCE_LABEL}</p>
          <h1>Что почитать?</h1>
          <p>
            Подборка русскоязычных книг, которые можно читать законно и бесплатно.
            Текст скачивается один раз и остаётся на устройстве, ссылка на источник —
            рядом с каждой книгой.
          </p>
        </div>

        <div className="home-search">
          <IconSearch size={18} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Название или автор"
            aria-label="Поиск книги по названию или автору"
            maxLength={200}
          />
        </div>
      </section>

      {error && <p className="reader-error" role="alert">{error}</p>}

      {searching ? (
        <section className="home-section">
          <div className="home-section-head">
            <h2>Результаты</h2>
            <span className="home-section-note">{pluralBooks(results.length)}</span>
          </div>
          {results.length === 0 ? (
            <p className="muted">Ничего не найдено. Попробуйте другое название или автора.</p>
          ) : (
            <div className="catalog-grid">{results.map(renderCard)}</div>
          )}
        </section>
      ) : (
        GENRES.map((genre) => {
          const books = booksByGenre(genre.id)
          if (books.length === 0) return null
          return (
            <section className="home-section" key={genre.id}>
              <div className="home-section-head">
                <h2>{genre.title}</h2>
                <span className="home-section-note">{genre.note}</span>
              </div>
              <div className="catalog-row">{books.map(renderCard)}</div>
            </section>
          )
        })
      )}

      <section className="home-note">
        <h2>Откуда книги</h2>
        <p>
          Все тексты взяты из{' '}
          <a href={SOURCE_HOME} target="_blank" rel="noopener noreferrer">
            {SOURCE_LABEL}
          </a>{' '}
          — библиотеки русской литературы в открытом доступе. Приложение не
          перепродаёт книги и не скрывает источник. Если книга не скачивается,
          откройте её страницу и загрузите FB2 вручную через кнопку в читалке.
        </p>
      </section>
    </main>
  )
}
