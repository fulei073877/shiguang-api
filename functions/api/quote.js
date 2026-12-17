// functions/api/quote.js
// /api/quote                  → 纯文本，只有句子
// /api/quote?withAuthor=1     → "句子 —— 出处"
// /api/quote?format=json      → {"code":200,"data":"句子","from":"出处","total":2221}
// 文案库：data/quotes.json（123 条名言）+ data/jokes.json（2005 条摘录）+ data/humor.json（93 条段子）
// 三个池子在运行时合并去重，所以这个地址一出就是全部「一言」内容，其余两个接口仍可单独用

const FALLBACK = [{ text: '浅行浅悟，自在安然。', from: '佚名' }]
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

// 按顺序合并：名言在前、摘录其次、段子最后；完全相同的句子只留一条
const SOURCES = ['/data/quotes.json', '/data/jokes.json', '/data/humor.json']

let poolCache = null

async function getPool(origin) {
  if (poolCache) return poolCache
  const seen = new Set()
  const pool = []
  for (const file of SOURCES) {
    try {
      const res = await fetch(new URL(file, origin))
      if (!res.ok) continue
      const list = await res.json()
      if (!Array.isArray(list)) continue
      for (const item of list) {
        const text = String((item && item.text) || '').trim()
        if (!text || seen.has(text)) continue
        seen.add(text)
        pool.push({ text, from: String((item && item.from) || '').trim() })
      }
    } catch {}
  }
  if (pool.length) poolCache = pool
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
    return new Response(JSON.stringify({ code: 200, data: item.text, from: item.from, total: pool.length }), {
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  return new Response(text, {
    headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
