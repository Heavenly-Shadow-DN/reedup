/**
 * Supabase Edge Function: book-proxy
 *
 * Отдаёт ZIP с FB2 из az.lib.ru с ограничениями по id книги, размеру и типу
 * содержимого. Нужен, потому что az.lib.ru не отдаёт CORS-заголовки и
 * работает только по HTTP. Никакие пользовательские данные сюда не передаются.
 *
 * Deploy: supabase functions deploy book-proxy --no-verify-jwt
 * (функция публичная: каталог — общественное достояние, JWT не требуется).
 */

const MAX_BYTES = 64 * 1024 * 1024
const TIMEOUT_MS = 45_000

/**
 * Только книги из каталога приложения. Без списка функция превращается в
 * открытый прокси и позволяет тратить трафик проекта на что угодно.
 * При изменении src/lib/catalog/books.ts обновите этот список.
 */
const SOURCES = new Map<string, string>([
  ['anna-karenina', 'http://az.lib.ru/t/tolstoj_lew_nikolaewich/tolstoj_lew_nikolaewich-text_0080.fb2.zip'],
  ['crime-and-punishment', 'http://az.lib.ru/d/dostoewskij_f_m/dostoewskij_f_m-text_0060.fb2.zip'],
  ['the-idiot', 'http://az.lib.ru/d/dostoewskij_f_m/dostoewskij_f_m-text_0070.fb2.zip'],
  ['brothers-karamazov', 'http://az.lib.ru/d/dostoewskij_f_m/dostoewskij_f_m-text_1881_karamazovy.fb2.zip'],
  ['eugene-onegin', 'http://az.lib.ru/p/pushkin_a_s/pushkin_a_s-text_0170.fb2.zip'],
  ['hero-of-our-time', 'http://az.lib.ru/l/lermontow_m_j/lermontow_m_j-text_0410.fb2.zip'],
  ['fathers-and-sons', 'http://az.lib.ru/t/turgenew_i_s/turgenew_i_s-text_0040.fb2.zip'],
  ['dead-souls', 'http://az.lib.ru/g/gogolx_n_w/gogolx_n_w-text_0140.fb2.zip'],
  ['the-overcoat', 'http://az.lib.ru/g/gogolx_n_w/gogolx_n_w-text_0120.fb2.zip'],
  ['government-inspector', 'http://az.lib.ru/g/gogolx_n_w/gogolx_n_w-text_0070.fb2.zip'],
  ['captains-daughter', 'http://az.lib.ru/p/pushkin_a_s/pushkin_a_s-text_0430.fb2.zip'],
  ['taras-bulba', 'http://az.lib.ru/g/gogolx_n_w/gogolx_n_w-text_0040.fb2.zip'],
  ['hadji-murat', 'http://az.lib.ru/t/tolstoj_lew_nikolaewich/tolstoj_lew_nikolaewich-text_0250.fb2.zip'],
  ['we', 'http://az.lib.ru/z/zamjatin_e_i/zamjatin_e_i-text_0050.fb2.zip'],
  ['aelita', 'http://az.lib.ru/t/tolstoj_a_n/tolstoj_a_n-text_0160.fb2.zip'],
  ['the-portrait', 'http://az.lib.ru/g/gogolx_n_w/gogolx_n_w-text_0110.fb2.zip'],
  ['the-double', 'http://az.lib.ru/d/dostoewskij_f_m/dostoewskij_f_m-text_0140.fb2.zip'],
  ['little-humpbacked-horse', 'http://az.lib.ru/e/ershow_p_p/ershow_p_p-text_0020.fb2.zip'],
  ['scarlet-flower', 'http://az.lib.ru/a/aksakow_s_t/aksakow_s_t-text_0040.fb2.zip'],
  ['childhood', 'http://az.lib.ru/t/tolstoj_lew_nikolaewich/tolstoj_lew_nikolaewich-text_0010.fb2.zip'],
  ['confession', 'http://az.lib.ru/t/tolstoj_lew_nikolaewich/tolstoj_lew_nikolaewich-text_0440.fb2.zip'],
  ['death-of-ivan-ilyich', 'http://az.lib.ru/t/tolstoj_lew_nikolaewich/tolstoj_lew_nikolaewich-text_0136.fb2.zip'],
  ['notes-from-underground', 'http://az.lib.ru/d/dostoewskij_f_m/dostoewskij_f_m-text_0290.fb2.zip'],
])

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'GET') return json(405, { error: 'method_not_allowed' })

  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!/^[a-z0-9-]{3,64}$/.test(id)) return json(400, { error: 'bad_id' })
  const source = SOURCES.get(id)
  if (!source) return json(404, { error: 'not_found' })

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const upstream = await fetch(source, { signal: controller.signal, redirect: 'follow' })
    if (!upstream.ok) return json(502, { error: 'upstream_error' })

    const type = upstream.headers.get('content-type') ?? 'application/zip'
    if (!/(zip|octet-stream)/i.test(type)) return json(502, { error: 'bad_content_type' })

    const declared = Number(upstream.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > MAX_BYTES) return json(413, { error: 'too_large' })

    const body = await upstream.arrayBuffer()
    if (body.byteLength > MAX_BYTES) return json(413, { error: 'too_large' })

    return new Response(body, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/zip',
        'Content-Length': String(body.byteLength),
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return json(502, { error: 'download_failed' })
  } finally {
    clearTimeout(timer)
  }
})
