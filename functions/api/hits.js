// /api/hits —— 站点访问计数
//
//   GET /api/hits            只读：返回 { total, today, date, persistent }
//   GET /api/hits?hit=1      记一次访问后再返回（页脚每次加载页面调一次）
//   GET /api/hits?plain=1    只返回累计次数的纯文本，方便外部引用
//
// 持久化用 EdgeOne KV（绑定名 SG_KV，和 wallpaper 用的是同一个命名空间）；
// 没绑 KV 时退化成当前实例的内存计数（冷启动清零），不报错，页面照常显示。

const MEM = { total: 0, day: '', today: 0 }

// 按北京时间切天，避免 UTC 早上 8 点才跨日
const TZ = 8 * 3600 * 1000

function dayOf(ts = Date.now()) {
  return new Date(ts + TZ).toISOString().slice(0, 10)
}

// 爬虫、预渲染、探活请求不该算进访问量
const BOT_RE = /bot|crawl|spider|slurp|bingpreview|curl|wget|python-requests|headless|monitor|uptime|preview/i

function headers(extra = {}) {
  return {
    'Cache-Control': 'no-store, max-age=0',
    'Access-Control-Allow-Origin': '*',
    ...extra,
  }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: headers({ 'Content-Type': 'application/json; charset=utf-8' }),
  })
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url)
  const today = dayOf()
  const kv = env && env.SG_KV
  const ua = request.headers.get('user-agent') || ''
  const wantHit = url.searchParams.get('hit') === '1' && !BOT_RE.test(ua) && request.method !== 'OPTIONS'

  let total = 0
  let day = 0
  let persistent = false

  try {
    if (kv) {
      persistent = true
      total = Number(await kv.get('hits:total')) || 0
      day = Number(await kv.get(`hits:day:${today}`)) || 0
    } else if (MEM.day === today) {
      total = MEM.total
      day = MEM.today
    } else {
      total = MEM.total
      day = 0
    }

    if (wantHit) {
      total += 1
      day += 1
      if (kv) {
        // KV 是最终一致的：并发写入可能少记几次，个人站够用，不做分布式锁
        await Promise.all([
          kv.put('hits:total', String(total)),
          kv.put(`hits:day:${today}`, String(day), { expirationTtl: 60 * 60 * 24 * 180 }),
        ])
      } else {
        MEM.total = total
        MEM.day = today
        MEM.today = day
      }
    }
  } catch {
    // KV 抖动时不要把页面也带崩：有多少回多少
  }

  if (url.searchParams.get('plain') === '1') {
    return new Response(String(total), {
      headers: headers({ 'Content-Type': 'text/plain; charset=utf-8' }),
    })
  }

  return json({ total, today: day, date: today, persistent })
}
