# Деплой: Vercel + Supabase

Проект можно развернуть без сервера приложения: Vercel отдаёт статическую
сборку Vite, Supabase хранит Auth, профили и Edge Functions.

## 0. Что нужно зарегистрировать

| Сервис | Зачем | Стоимость |
| --- | --- | --- |
| [supabase.com](https://supabase.com) | база, авторизация, Edge Functions | бесплатный тариф достаточен |
| [vercel.com](https://vercel.com) | хостинг веб-сборки | бесплатный тариф (Hobby) |
| SMTP-провайдер (Resend, SendGrid, Brevo, Яндекс/Gmail) | письма подтверждения и сброса пароля | обычно есть бесплатный лимит |
| GitHub (необязательно) | автодеплой при push | бесплатно |

Домен не обязателен: Vercel выдаёт адрес вида `https://reedup.vercel.app`.
Свой домен можно подключить позже в Vercel → Settings → Domains.

Все команды ниже выполняются в папке проекта `D:\Reedup` в PowerShell.
`npx` сам скачает нужную версию CLI, отдельно устанавливать ничего не нужно.

## 1. Supabase

1. Создайте проект на <https://supabase.com/dashboard> (New project).
   Запомните пароль базы данных и регион — ближе к аудитории (например,
   Frankfurt).
2. Возьмите **Project URL** и **anon public key** в Project Settings → API.
   Они понадобятся Vercel и локальной разработке:

```powershell
Copy-Item .env.example .env.local
# откройте .env.local и вставьте значения
```

3. Войдите в CLI и привяжите проект:

```powershell
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
```

`project-ref` — часть адреса `https://<project-ref>.supabase.co`.

4. Задеплойте функции:

```powershell
npx supabase functions deploy delete-account
npx supabase functions deploy book-proxy --no-verify-jwt
```

`book-proxy` публичная: она отдаёт только книги из каталога и не принимает
пользовательские данные. `delete-account` проверяет JWT пользователя и удаляет
только его аккаунт.

5. В Supabase → Authentication → URL Configuration укажите:

- **Site URL**: `https://<ваш-домен>.vercel.app`
- **Redirect URLs**:
  - `https://<ваш-домен>.vercel.app/**`
  - `http://localhost:5173/**` для разработки

Без этого ссылка из письма «Забыли пароль?» не вернёт пользователя в приложение.

6. Для продакшена настройте SMTP в Authentication → Emails. Встроенная почта
   Supabase подходит для тестов, но имеет жёсткие лимиты и часто попадает в спам.
   Пока SMTP не настроен, письма сброса пароля реальным пользователям могут не
   доходить.

## 2. Vercel

Вариант через CLI:

```powershell
npx vercel login
npx vercel
npx vercel --prod
```

При первом запуске Vercel спросит настройки. Ответы:

- Framework Preset: **Vite**
- Build Command: `npm run build`
- Output Directory: `dist`

Добавьте переменные окружения в Project → Settings → Environment Variables:

- `VITE_SUPABASE_URL` — Project URL из Supabase → Settings → API.
- `VITE_SUPABASE_ANON_KEY` — anon public key оттуда же.

Затем пересоберите проект:

```powershell
npx vercel --prod
```

Вариант через Git: импортируйте репозиторий в Vercel, укажите те же команды и
переменные. `vercel.json` уже содержит SPA-rewrite и базовые заголовки
безопасности.

## 3. Проверка после деплоя

1. Открывается главная, в каталоге 23 книги, ссылки ведут на az.lib.ru.
2. «Читать» скачивает ZIP, распаковывает FB2 и открывает книгу.
3. Регистрация создаёт пользователя и профиль.
4. «Забыли пароль?» отправляет письмо, ссылка открывает экран нового пароля.
5. Удаление аккаунта вызывает `delete-account` и удаляет пользователя из Auth.

## Что нельзя автоматизировать без доступа

Для реального деплоя нужны:

- вход в Vercel (`vercel login` или токен);
- вход в Supabase (`supabase login` или access token);
- project-ref и ключи конкретного проекта.

Без этих данных можно только подготовить конфигурацию, что и сделано.
