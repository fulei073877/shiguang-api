// functions/api/humor.js
// /api/humor                  → 纯文本，只有段子
// /api/humor?withFrom=1       → "段子 —— 出处"
// /api/humor?format=json      → {"code":200,"data":"段子","from":"出处","total":93}
// 文案库：data/humor.json（93 条网络梗 / 弱智吧 / 抖机灵，仓库里改文件即生效，不用动代码）

const FALLBACK = [{ text: '没有BUG的代码是不完美的！', from: 'Sodium_Sulfate' }]
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

let poolCache = null

async function getPool(origin) {
  if (poolCache) return poolCache
  try {
    const res = await fetch(new URL('/data/humor.json', origin))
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
  const withFrom = url.searchParams.get('withFrom') === '1'
  const text = withFrom && item.from ? `${item.text} —— ${item.from}` : item.text

  if (url.searchParams.get('format') === 'json') {
    return new Response(
      JSON.stringify({ code: 200, data: item.text, from: item.from, total: pool.length }),
      { headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }
    )
  }

  return new Response(text, {
    headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
