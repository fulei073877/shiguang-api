// functions/api/moontv.js
// 给 MoonTV / MooTV（自部署的跨平台影视聚合）用的采集站配置，格式就是它的 config.json：
//   { "cache_time": 3600, "api_site": { "key": { "api": "...", "name": "..." } } }
// 站点清单在 data/moontv.json（苹果 CMS V10 的 vod 接口）。接口会先探活：
//   探活通过的才输出，挂掉的自动剔除；探到几乎全挂时直接全量下发兜底。
// 参数：
//   /api/moontv               → 只输出当前能用的站点
//   /api/moontv?all=1         → 输出全部候选，并带上每个站的探活状态
//   /api/moontv?fresh=1       → 跳过 10 分钟缓存，立刻重新探活

const CONFIG_URL = '/data/moontv.json'
const PROBE_TIMEOUT = 2200
const PROBE_TTL = 10 * 60 * 1000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

let cfgCache = null
let probeCache = null

async function loadConfig(origin) {
  if (cfgCache) return cfgCache
  const res = await fetch(new URL(CONFIG_URL, origin))
  if (!res.ok) throw new Error('config missing')
  cfgCache = await res.json()
  return cfgCache
}

// 注意：边缘函数运行时不一定支持 AbortSignal.timeout，这里用 Promise.race 兜底超时
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ])
}

async function probeOne(site) {
  try {
    const res = await withTimeout(fetch(`${site.api}?ac=list`, { headers: { Accept: 'application/json' } }), PROBE_TIMEOUT)
    if (!res.ok) return { ...site, ok: false, status: res.status }
    const data = await withTimeout(res.json(), PROBE_TIMEOUT).catch(() => null)
    const list = (data && (data.list || data.data)) || []
    return { ...site, ok: !!(data && (data.code === 1 || data.code === '1') && list.length), count: list.length }
  } catch (e) {
    return { ...site, ok: false, status: e.name || 'error' }
  }
}

async function probeAll(sites, fresh) {
  const now = Date.now()
  if (!fresh && probeCache && now - probeCache.t < PROBE_TTL) return probeCache.list
  const list = await Promise.all(sites.map(probeOne))
  probeCache = { t: now, list }
  return list
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extra,
    },
  })
}

export async function onRequest({ request }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  const url = new URL(request.url)
  const cfg = await loadConfig(url.origin).catch(() => null)
  const sites = (cfg && cfg.sites) || []

  if (!sites.length) return json({ code: 404, msg: 'no sites configured' }, 404)

  const checked = await probeAll(sites, url.searchParams.get('fresh') === '1')
  const alive = checked.filter((s) => s.ok)

  // ?all=1：全量 + 状态，方便自己排查哪个源挂了
  if (url.searchParams.get('all') === '1') {
    return json({
      cache_time: cfg.cache_time || 3600,
      alive: alive.length,
      total: sites.length,
      checked_at: new Date().toISOString(),
      sites: checked.map((s) => ({ key: s.key, name: s.name, api: s.api, ok: s.ok, count: s.count || 0, status: s.status || 'ok' })),
    })
  }

  const apiSite = {}
  for (const s of alive) {
    apiSite[s.key] = { api: s.api, name: s.name }
  }

  // 兜底：探活几乎全挂时，不能给一个空配置，全量下发让客户端自己挑
  if (alive.length < 2) {
    for (const s of sites) {
      if (!apiSite[s.key]) apiSite[s.key] = { api: s.api, name: s.name || s.api }
    }
  }

  return json({ cache_time: cfg.cache_time || 3600, api_site: apiSite })
}
