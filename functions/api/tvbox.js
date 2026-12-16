// functions/api/tvbox.js
// /api/tvbox               → 原样下发 data/tvbox.json（TVBox / 影视仓 直接填这个地址就能用）
// /api/tvbox?format=list   → 只返回线路数组 [{name, api}]，方便在网页上看有哪些线路
// /api/tvbox?mode=repo     → 返回多仓地址（换一份配置当备用）
// 配置在构建时由 scripts/tvbox-source.mjs 生成；换来源改它顶部的地址即可

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

// 配置在函数实例内缓存 60 秒：既省一次回源，改了 data 也能较快生效
const TTL = 60 * 1000
const cache = new Map()

async function load(origin, name) {
  const hit = cache.get(name)
  if (hit && Date.now() - hit.at < TTL) return hit.data
  let data = null
  try {
    const res = await fetch(new URL(`/data/${name}`, origin))
    if (res.ok) data = await res.json()
  } catch {}
  if (data) cache.set(name, { at: Date.now(), data })
  return data
}

export async function onRequest({ request }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  const url = new URL(request.url)
  const mode = url.searchParams.get('mode')

  let body
  if (mode === 'repo') {
    body = (await load(url.origin, 'tvbox-repo.json')) || { urls: [] }
  } else {
    const cfg = (await load(url.origin, 'tvbox.json')) || { sites: [], lives: [], parses: [] }
    if (url.searchParams.get('format') === 'list') {
      body = (cfg.sites || []).map((s) => ({ name: s.name, api: s.api, type: s.type }))
    } else {
      // _comment 只是给人看的，别塞给客户端
      const { _comment, ...clean } = cfg
      body = clean
    }
  }

  return new Response(JSON.stringify(body), {
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      // 配置是固定数据，让边缘缓存 5 分钟：客户端拿到的首字节从 2s 级降到几十毫秒，
      // 改完配置最多等 5 分钟生效（也可在 URL 后加 ?v=xxx 强制刷新）
      'Cache-Control': 'public, max-age=300, s-maxage=600',
    },
  })
}
