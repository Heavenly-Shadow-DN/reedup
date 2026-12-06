# Reedup — правила проекта

## Стек

- TypeScript 5.7, React 18, Vite 6. UI — TSX + один `index.css`. Без Next.js, без Tailwind.
- Capacitor 8.5: web, Android, iOS. Нативная оболочка тонкая (WebView, уведомления, TTS, виджет).
- Supabase: Postgres, Auth, Storage, Edge Functions. Схема и RLS — по официальным скиллам Supabase.
- Node.js 24. Тесты: Vitest (юнит), Playwright (E2E).

## Обновления

- Контент (тексты, упражнения, переводы, флаги) — в таблицах Supabase, публикация из админ-режима.
- Веб-код — OTA через `@capgo/capacitor-updater`, self-hosted endpoint. Подпись бандла, `minShellVersion`, откат, поэтапная раскатка.
- Нативный код — только через App Store / Google Play.

## Данные

- Оффлайн-источник истины — SQLite (`@capgo/capacitor-fast-sql`), не IndexedDB/localStorage.
- Токены авторизации — Keychain/Keystore, не localStorage/Preferences.
- Синхронизация — outbox + delta pull, разрешение конфликтов по серверному времени.

## Скиллы

Установлены в `.agents/skills/` (список и конфликты — в `.agents/skills/README.md`).
Приоритет: решения проекта → официальные Supabase/Capgo → остальные. Версии стека выше приоритетнее советов скилла.

Не использовать правила Next.js/React 19/Vite 8 из внешних скиллов: проект на React 18 + Vite 6.
