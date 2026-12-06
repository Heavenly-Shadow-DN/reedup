/**
 * Каталог книг на главной.
 *
 * Подборка русскоязычной литературы в общественном достоянии. Тексты лежат
 * в библиотеке az.lib.ru (Lib.ru / «Библиотека Максима Мошкова») в формате
 * FB2 внутри ZIP. Приложение не хранит копию каталога на сервере — только
 * метаданные и пути к источнику, поэтому ссылка на него всегда видна.
 */
export type CatalogGenre =
  | 'classic'
  | 'adventure'
  | 'fantasy'
  | 'detective'
  | 'kids'
  | 'philosophy'

export type CatalogBook = {
  /** Стабильный id для прокси и React-ключей. */
  id: string
  title: string
  author: string
  year: number
  genre: CatalogGenre
  description: string
  /** Путь к странице произведения на az.lib.ru. */
  sourcePath: string
  /** Путь к ZIP с FB2 — его скачивает прокси. */
  filePath: string
  /** Тон обложки: цвет задаётся в CSS, без внешних картинок. */
  tone: 'sand' | 'slate' | 'moss' | 'wine' | 'ink' | 'sky'
}

/** Собирает пути по одному правилу az.lib.ru: автор/text_XXXX.shtml. */
function azSource(slug: string, textId: string) {
  return {
    sourcePath: `/${slug[0]}/${slug}/${textId}.shtml`,
    filePath: `/${slug[0]}/${slug}/${slug}-${textId}.fb2.zip`,
  }
}

export const SOURCE_LABEL = 'az.lib.ru'
export const SOURCE_HOME = 'http://az.lib.ru/'

export const GENRES: Array<{ id: CatalogGenre; title: string; note: string }> = [
  { id: 'classic', title: 'Классика', note: 'Романы, которые читают десятилетиями' },
  { id: 'adventure', title: 'Приключения', note: 'Дороги, сражения и погони' },
  { id: 'fantasy', title: 'Фантастика и мистика', note: 'Другие миры и двойники' },
  { id: 'detective', title: 'Детективы', note: 'Преступление, тайна и разгадка' },
  { id: 'kids', title: 'Детям', note: 'Сказки и повести для первого чтения' },
  { id: 'philosophy', title: 'Мысли и философия', note: 'Тексты, которые меняют взгляд' },
]

export const CATALOG: CatalogBook[] = [
  {
    id: 'anna-karenina',
    title: 'Анна Каренина',
    author: 'Лев Толстой',
    year: 1877,
    genre: 'classic',
    description:
      'История любви, семьи и выбора, за который приходится платить. Один из главных русских романов.',
    ...azSource('tolstoj_lew_nikolaewich', 'text_0080'),
    tone: 'wine',
  },
  {
    id: 'crime-and-punishment',
    title: 'Преступление и наказание',
    author: 'Фёдор Достоевский',
    year: 1866,
    genre: 'detective',
    description:
      'Петербург, теория «права сильного» и совесть, от которой невозможно убежать.',
    ...azSource('dostoewskij_f_m', 'text_0060'),
    tone: 'ink',
  },
  {
    id: 'the-idiot',
    title: 'Идиот',
    author: 'Фёдор Достоевский',
    year: 1869,
    genre: 'classic',
    description:
      'Князь Мышкин среди расчётливых людей: доброта как сила и как трагедия.',
    ...azSource('dostoewskij_f_m', 'text_0070'),
    tone: 'moss',
  },
  {
    id: 'brothers-karamazov',
    title: 'Братья Карамазовы',
    author: 'Фёдор Достоевский',
    year: 1880,
    genre: 'detective',
    description:
      'Убийство, суд и спор о Боге, свободе и ответственности каждого человека.',
    ...azSource('dostoewskij_f_m', 'text_1881_karamazovy'),
    tone: 'slate',
  },
  {
    id: 'eugene-onegin',
    title: 'Евгений Онегин',
    author: 'Александр Пушкин',
    year: 1833,
    genre: 'classic',
    description:
      'Роман в стихах о скуке, дружбе и письме, которое лучше было не отправлять.',
    ...azSource('pushkin_a_s', 'text_0170'),
    tone: 'sand',
  },
  {
    id: 'hero-of-our-time',
    title: 'Герой нашего времени',
    author: 'Михаил Лермонтов',
    year: 1840,
    genre: 'classic',
    description:
      'Печорин, Кавказ и портрет человека, который сам не понимает, чего хочет.',
    ...azSource('lermontow_m_j', 'text_0410'),
    tone: 'sky',
  },
  {
    id: 'fathers-and-sons',
    title: 'Отцы и дети',
    author: 'Иван Тургенев',
    year: 1862,
    genre: 'classic',
    description:
      'Базаров и старшее поколение: спор о науке, любви и смысле прогресса.',
    ...azSource('turgenew_i_s', 'text_0040'),
    tone: 'moss',
  },
  {
    id: 'dead-souls',
    title: 'Мёртвые души',
    author: 'Николай Гоголь',
    year: 1842,
    genre: 'classic',
    description:
      'Чичиков скупает души, которых уже нет, а перед читателем проходит вся Россия.',
    ...azSource('gogolx_n_w', 'text_0140'),
    tone: 'sand',
  },
  {
    id: 'the-overcoat',
    title: 'Шинель',
    author: 'Николай Гоголь',
    year: 1842,
    genre: 'classic',
    description:
      'Маленький человек, большая мечта и вещь, которая оказывается важнее жизни.',
    ...azSource('gogolx_n_w', 'text_0120'),
    tone: 'slate',
  },
  {
    id: 'government-inspector',
    title: 'Ревизор',
    author: 'Николай Гоголь',
    year: 1836,
    genre: 'classic',
    description:
      'Уездный город ждёт проверку, а принимает за неё случайного проезжего.',
    ...azSource('gogolx_n_w', 'text_0070'),
    tone: 'wine',
  },
  {
    id: 'captains-daughter',
    title: 'Капитанская дочка',
    author: 'Александр Пушкин',
    year: 1836,
    genre: 'adventure',
    description:
      'Пугачёвский бунт, честь офицера и любовь, которая не отступает перед опасностью.',
    ...azSource('pushkin_a_s', 'text_0430'),
    tone: 'sky',
  },
  {
    id: 'taras-bulba',
    title: 'Тарас Бульба',
    author: 'Николай Гоголь',
    year: 1835,
    genre: 'adventure',
    description:
      'Запорожская Сечь, походы и выбор между семьёй, верностью и собственной правдой.',
    ...azSource('gogolx_n_w', 'text_0040'),
    tone: 'wine',
  },
  {
    id: 'hadji-murat',
    title: 'Хаджи-Мурат',
    author: 'Лев Толстой',
    year: 1912,
    genre: 'adventure',
    description:
      'Кавказская война и человек, который не хочет быть ни чьим подданным.',
    ...azSource('tolstoj_lew_nikolaewich', 'text_0250'),
    tone: 'sand',
  },
  {
    id: 'we',
    title: 'Мы',
    author: 'Евгений Замятин',
    year: 1920,
    genre: 'fantasy',
    description:
      'Единое государство, прозрачные стены и человек, у которого появляется душа.',
    ...azSource('zamjatin_e_i', 'text_0050'),
    tone: 'ink',
  },
  {
    id: 'aelita',
    title: 'Аэлита',
    author: 'Алексей Толстой',
    year: 1923,
    genre: 'fantasy',
    description:
      'Полёт на Марс, исчезнувшая цивилизация и любовь на другой планете.',
    ...azSource('tolstoj_a_n', 'text_0160'),
    tone: 'sky',
  },
  {
    id: 'the-portrait',
    title: 'Портрет',
    author: 'Николай Гоголь',
    year: 1842,
    genre: 'fantasy',
    description:
      'Портрет, который меняется сам, и художник, который слишком дорого платит за славу.',
    ...azSource('gogolx_n_w', 'text_0110'),
    tone: 'moss',
  },
  {
    id: 'the-double',
    title: 'Двойник',
    author: 'Фёдор Достоевский',
    year: 1846,
    genre: 'fantasy',
    description:
      'Чиновник встречает собственного двойника — и город начинает сходить с ума.',
    ...azSource('dostoewskij_f_m', 'text_0140'),
    tone: 'slate',
  },
  {
    id: 'little-humpbacked-horse',
    title: 'Конёк-горбунок',
    author: 'Пётр Ершов',
    year: 1834,
    genre: 'kids',
    description:
      'Иван, волшебный конёк и царь, которому всё мало. Сказка в стихах.',
    ...azSource('ershow_p_p', 'text_0020'),
    tone: 'sand',
  },
  {
    id: 'scarlet-flower',
    title: 'Аленький цветочек',
    author: 'Сергей Аксаков',
    year: 1858,
    genre: 'kids',
    description:
      'Купец, заколдованный сад и обещание, которое сильнее страха.',
    ...azSource('aksakow_s_t', 'text_0040'),
    tone: 'wine',
  },
  {
    id: 'childhood',
    title: 'Детство',
    author: 'Лев Толстой',
    year: 1852,
    genre: 'kids',
    description:
      'Первая часть автобиографической трилогии: дом, уроки и открытие мира.',
    ...azSource('tolstoj_lew_nikolaewich', 'text_0010'),
    tone: 'moss',
  },
  {
    id: 'confession',
    title: 'Исповедь',
    author: 'Лев Толстой',
    year: 1882,
    genre: 'philosophy',
    description:
      'Честный рассказ о том, как писатель искал смысл жизни и едва не потерял его.',
    ...azSource('tolstoj_lew_nikolaewich', 'text_0440'),
    tone: 'ink',
  },
  {
    id: 'death-of-ivan-ilyich',
    title: 'Смерть Ивана Ильича',
    author: 'Лев Толстой',
    year: 1886,
    genre: 'philosophy',
    description:
      'Успешный чиновник внезапно понимает, что жил не так. Короткая и сильная повесть.',
    ...azSource('tolstoj_lew_nikolaewich', 'text_0136'),
    tone: 'slate',
  },
  {
    id: 'notes-from-underground',
    title: 'Записки из подполья',
    author: 'Фёдор Достоевский',
    year: 1864,
    genre: 'philosophy',
    description:
      'Исповедь человека, который спорит с миром, с собой и с самой идеей прогресса.',
    ...azSource('dostoewskij_f_m', 'text_0290'),
    tone: 'ink',
  },
]

/** Внешняя страница книги: пользователь видит, откуда берётся текст. */
export function sourcePageUrl(book: CatalogBook): string {
  return `http://az.lib.ru${book.sourcePath}`
}

/** Прямая ссылка на ZIP с FB2 — её же использует прокси. */
export function sourceFileUrl(book: CatalogBook): string {
  return `http://az.lib.ru${book.filePath}`
}

export function searchCatalog(query: string): CatalogBook[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return CATALOG
  return CATALOG.filter(
    (book) =>
      book.title.toLowerCase().includes(needle) ||
      book.author.toLowerCase().includes(needle),
  )
}

export function booksByGenre(genre: CatalogGenre): CatalogBook[] {
  return CATALOG.filter((book) => book.genre === genre)
}
