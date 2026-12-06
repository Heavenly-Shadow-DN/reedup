import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { authConfigured } from './lib/auth'
import './index.css'

/**
 * Продакшен-сборка без Supabase не должна тихо уходить в «локальный режим»:
 * иначе пользователи получают фейковую авторизацию и пароли в браузере.
 */
function ConfigError() {
  return (
    <div className="app">
      <div className="header">
        <h1>Нужна настройка</h1>
        <p>Сборка не подключена к серверу авторизации.</p>
      </div>
      <div className="card">
        <p>
          Укажите <code>VITE_SUPABASE_URL</code> и <code>VITE_SUPABASE_ANON_KEY</code> при сборке.
          Локальный режим доступен только в разработке.
        </p>
      </div>
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {authConfigured ? <App /> : <ConfigError />}
  </React.StrictMode>,
)
