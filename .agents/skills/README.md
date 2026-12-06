# Skills для Reedup

Установлено 28.10.2026 через `npx skills add ... -a pi --copy`.
Каталог: `.agents/skills/`. Скиллы запускаются с полными правами агента — перед использованием читать их инструкции.

## Стек проекта

- TypeScript 5.7, React 18, Vite 6
- Capacitor 8.5 (web + Android + iOS), без React Native
- Supabase: Postgres, Auth, Storage, Edge Functions
- Node.js 24

## Установленные скиллы

| Скилл | Источник | Зачем |
|---|---|---|
| supabase | supabase/agent-skills | Платформа Supabase: Auth, RLS, Storage, Edge Functions, CLI/MCP |
| supabase-postgres-best-practices | supabase/agent-skills | Схема, индексы, запросы, RLS, миграции |
| capacitor-best-practices | cap-go/capgo-skills | Общий аудит и настройка Capacitor 8.5 |
| capacitor-plugins | cap-go/capgo-skills | Выбор и подключение нативных плагинов |
| capacitor-security | cap-go/capgo-skills | Секреты, токены, WebView, manifest, CSP |
| capacitor-offline-first | cap-go/capgo-skills | Локальная БД, очередь синхронизации, конфликты |
| capacitor-app-store | cap-go/capgo-skills | App Store / Google Play: сборка, подпись, ревью |
| capgo-live-updates | cap-go/capgo-skills | OTA-обновления через `@capgo/capacitor-updater` |
| vitest | antfu/skills | Юнит-тесты |
| playwright-best-practices | currents-dev | E2E-тесты |
| typescript-advanced-types | wshobson/agents | Сложные типы, generics, type-safe API |
| accessibility | addyosmani/web-quality-skills | WCAG 2.2, клавиатура, скринридеры |
| design-taste-frontend | leonxlnx/taste-skill | Арт-дирекшн для UI: выбор направления, анти-шаблонность, проверка в браузере. Установлен 07.11.2026 |
| impeccable | pbakaus/impeccable | Словарь полировки UI: polish/critique/audit, анти-паттерны AI-slop. Установлен 07.11.2026 |
| playwright-cli | microsoft/playwright-cli | Автоматизация браузера через playwright-cli (40+ команд). Установлен 07.11.2026 |

## Что не установлено и почему

- `vercel-react-best-practices` — заточен под Next.js/RSC/server actions. У нас Vite SPA.
- `vercel-composition-patterns` — содержит правила React 19 (`use()`, отказ от `forwardRef`). У нас React 18.
- `antfu/vite` — описывает Vite 8 beta (Rolldown/Oxc). У нас Vite 6.
- `capawesome-team/capacitor-*` — дублирует общий набор Capgo; два генеральных скилла дали бы разные советы по конфигу.
- `anthropics/webapp-testing`, другие Playwright-скиллы — дублируют Vitest + Playwright.
- `prisma`, `neon`, `postgresql-table-design` — другой стек БД; официальный Supabase уже покрывает Postgres.
- `vercel/web-design-guidelines`, `jakubkrehel/accessibility` — дублируют чек-лист accessibility.

## Конфликты и решения

1. **Оффлайн-хранилище.** `capacitor-offline-first` требует SQLite как источник истины (`@capgo/capacitor-fast-sql`), а не IndexedDB/localStorage: в нативном WebView они вытесняются, а service worker ломает инъекцию плагинов. Решение: SQLite + outbox-очередь + delta pull. Прежний план на IndexedDB отменён.
2. **Токены авторизации.** `capacitor-security` запрещает хранить токены в `localStorage`, `Preferences`, IndexedDB и обычном SQLite. Решение: Keychain/Keystore через secure-storage плагин; Supabase-сессия подключается к нему адаптером.
3. **OTA.** `capgo-live-updates` ставит `@capgo/capacitor-updater`; используем self-hosted endpoint, без Capgo Cloud. Нативный код обновляется только через сторы.
4. **`server.url`.** `capacitor-security` считает `server.url` и `cleartext` риском. Решение: OTA меняет локальный бандл, а не грузит приложение с удалённого URL.
5. **Supabase vs Postgres.** Скиллы официальные и дополняют друг друга: `supabase` — платформа и Auth, `supabase-postgres-best-practices` — схема/запросы/RLS. Перед изменением схемы читать второй.
6. **Accessibility.** Один чек-лист (WCAG 2.2), без второго конкурирующего набора.

Порядок приоритетов: версии и решения проекта → официальные скиллы (Supabase, Capgo) → остальные. Если скилл противоречит стеку, действует стек.

7. **Дизайн-дирекшн.** `design-taste-frontend` задает направление оформления, `impeccable` — только словарь полировки/critique; их можно держать вместе (один — «что строить», второй — «как проверять»). `bergside/awesome-design-skills` — это реестр из 67 отдельных style-скиллов, каждый сам по себе задает арт-дирекшн: одновременно с Taste держать можно только один выбранный стиль, иначе два конкурирующих источника направления. `design-taste-frontend` местами советует Tailwind/Motion/GSAP — у нас ванильный CSS + один index.css, действует стек.

## Обновление

```powershell
npx skills check
npx skills update
```

После обновления проверить, что версии Capacitor/React/Vite не изменились в описаниях скиллов, и повторить аудит конфликтов.
