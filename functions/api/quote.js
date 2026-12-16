// functions/api/quote.js
// /api/quote                  → 纯文本，只有句子
// /api/quote?withAuthor=1     → "句子 —— 出处"
// /api/quote?format=json      → {"code":200,"data":"句子","from":"出处"}
// 文案库：data/quotes.json（仓库里改文件即生效，不用动代码）

const FALLBACK = [{ text: '浅行浅悟，自在安然。', from: '佚名' }]
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

let poolCache = null

async function getPool(origin) {
  if (poolCache) return poolCache
  try {
    const res = await fetch(new URL('/data/quotes.json', origin))
    if (res.ok) {
      const list = await res.json()
      if (Array.isArray(list) && list.length) poolCache = list
    }
  } catch {}
  return poolCache || FALLBACK
}

export async function onRequest({ request }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  const url = new URL(request.url)
  const pool = await getPool(url.origin)
  const item = pool[Math.floor(Math.random() * pool.length)]
  const withAuthor = url.searchParams.get('withAuthor') === '1'
  const text = withAuthor && item.from ? `${item.text} —— ${item.from}` : item.text

  if (url.searchParams.get('format') === 'json') {
    return new Response(JSON.stringify({ code: 200, data: item.text, from: item.from }), {
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  return new Response(text, {
    headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
