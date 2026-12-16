// functions/api/tvbox-js.js
// /api/tvbox-js?p=lib/drpy2.min.js      → 代理取 drpy 引擎脚本
// /api/tvbox-js?p=js/快看.js            → 代理取某个站点自己的解析脚本
//
// 为什么需要它：221 条线路的 api/ext 原本都指向 cdn.jsdelivr.net。国内 4G 拉这些脚本
// 经常几十秒拉不下来，客户端表现就是「站点列表能出、点进站点一直转圈」。
// 脚本改从你自己的域名取、由 EdgeOne 边缘缓存（一天），第二次起基本是本地速度。
//
// 只允许 lib/ 与 js/ 两个前缀，且拦截 .. 防止被当成任意 URL 代理。

const UPSTREAM = 'https://cdn.jsdelivr.net/gh/gaotianliuyun/gao@master/'
const ALLOW = ['lib/', 'js/']

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

export async function onRequest({ request }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  const url = new URL(request.url)

  // 主用法是 ?p=…；同时兼容 /api/tvbox-js/js/xxx.js 这种路径写法
  let p = (url.searchParams.get('p') || '').trim()
  if (!p) {
    const rest = url.pathname.replace(/^\/api\/tvbox-js\/?/, '')
    if (rest) {
      try {
        p = decodeURIComponent(rest)
      } catch {
        p = rest
      }
    }
  }

  if (!p || p.includes('..') || !ALLOW.some((a) => p.startsWith(a))) {
    return new Response(JSON.stringify({ code: 400, msg: '只允许 lib/ 与 js/ 下的脚本' }), {
      status: 400,
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
    })
  }

  let target
  try {
    // new URL 会把中文文件名转成 %XX，中文脚本名也能取到
    target = new URL(p, UPSTREAM)
  } catch {
    return new Response(JSON.stringify({ code: 400, msg: '路径不合法' }), {
      status: 400,
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
    })
  }

  let res
  try {
    res = await fetch(target, {
      headers: { 'User-Agent': 'Mozilla/5.0 shiguang-api/1.0' },
      signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
    })
  } catch (e) {
    return new Response(`upstream fetch failed: ${e.message}`, { status: 502, headers: CORS })
  }

  if (!res.ok) return new Response(`upstream ${res.status}`, { status: 502, headers: CORS })

  return new Response(res.body, {
    status: 200,
    headers: {
      ...CORS,
      'Content-Type': res.headers.get('content-type') || 'application/javascript; charset=utf-8',
      // 脚本内容基本不变，缓存一天，边缘缓存一周
      'Cache-Control': 'public, max-age=86400, s-maxage=604800',
    },
  })
}
