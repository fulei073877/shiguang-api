// functions/api/quote.js
// /api/quote                  → 纯文本，正文一行，出处另起一行贴右
// /api/quote?plain=1          → 只要正文
// /api/quote?width=60         → 强制对齐列宽（默认贴正文右边缘）
// /api/quote?format=json      → {code:200, data:句子, from:出处, total:2221}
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

// 计算显示宽度：中文/全角算 2 列，英文、数字、空格算 1 列
function charWidth(ch) {
  const c = ch.codePointAt(0)
  const wide =
    c >= 0x1100 &&
    (c <= 0x115f ||
      c === 0x2329 ||
      c === 0x232a ||
      (c >= 0x2e80 && c <= 0xa4cf && c !== 0x303f) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe6f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6))
  return wide ? 2 : 1
}

function displayWidth(s) {
  let n = 0
  for (const ch of s) n += charWidth(ch)
  return n
}

// 出处单独起一行贴右：列宽取「正文最宽那行」和设定值的较大者，等宽字体下正好贴住正文右边缘
function layout(text, from, cols) {
  if (!from) return text
  const credit = `—— ${from}`
  const bodyW = Math.max(...String(text).split('\n').map(displayWidth))
  const total = Math.max(cols, bodyW, displayWidth(credit) + 1)
  const pad = Math.max(1, total - displayWidth(credit))
  return text + '\n' + ' '.repeat(pad) + credit
}

export async function onRequest({ request }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  const url = new URL(request.url)
  const pool = await getPool(url.origin)
  const item = pool[Math.floor(Math.random() * pool.length)]
  // 默认：正文一行 + 出处右对齐贴底（?plain=1 只要正文，?width=60 可改列宽）
  const plain = url.searchParams.get('plain') === '1'
  const widthParam = Number(url.searchParams.get('width')) || 0
  const cols = widthParam ? Math.max(16, Math.min(300, widthParam)) : 0
  const text = plain ? item.text : layout(item.text, item.from, cols)

  if (url.searchParams.get('format') === 'json') {
    return new Response(JSON.stringify({ code: 200, data: item.text, from: item.from, total: pool.length }), {
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  return new Response(text, {
    headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
