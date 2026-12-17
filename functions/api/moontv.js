// functions/api/moontv.js
// 给 MoonTV / LunaTV / MooTV 这类自部署影视聚合用的采集站配置，
// 格式就是它的 config.json：{ "cache_time": 7200, "api_site": { key: { api, name } } }
//
// 站点清单在 data/moontv.json（苹果 CMS V10 的 vod 接口）。
// 可用性判断走 data/moontv-status.json —— 构建时探活生成的静态快照，
// 读取几乎零延迟；快照缺失时直接全量下发，绝不让客户端等到超时。
// 这样 MoonTV 那边「拉取配置」不会因为等太久而报拉取错误。
//
// 参数：
//   /api/moontv            → 只输出当前能用的站点（走静态快照，秒回）
//   /api/moontv?all=1      → 全部候选 + 每站状态（会实时探活）
//   /api/moontv?fresh=1    → 忽略快照，立刻实时探活一次

const CONFIG_URL = '/data/moontv.json'
const STATUS_URL = '/data/moontv-status.json'
const PROBE_TIMEOUT = 2200
const PROBE_TTL = 10 * 60 * 1000
const SNAPSHOT_MAX_AGE = 12 * 3600 * 1000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

let cfgCache = null
let probeCache = null

async function loadJson(origin, p) {
  const res = await fetch(new URL(p, origin))
  if (!res.ok) throw new Error('missing ' + p)
  return res.json()
}

async function loadConfig(origin) {
  if (cfgCache) return cfgCache
  cfgCache = await loadJson(origin, CONFIG_URL)
  return cfgCache
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ])
}

// 探活一个采集站：能返回 {code:1, list:[...]} 才算活着
async function probeOne(site) {
  try {
    const res = await withTimeout(
      fetch(`${site.api}?ac=list`, { headers: { Accept: 'application/json' } }),
      PROBE_TIMEOUT
    )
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

// 构建期生成的静态快照；站点数量对得上才采信（清单改过就重新探）
async function loadSnapshot(origin, sites) {
  try {
    const snap = await withTimeout(loadJson(origin, STATUS_URL), 1500)
    if (!snap || !Array.isArray(snap.sites) || snap.sites.length !== sites.length) return null
    const age = Date.now() - new Date(snap.checked_at).getTime()
    if (!(age >= 0 && age < SNAPSHOT_MAX_AGE)) return null
    const byKey = new Map(snap.sites.map((s) => [s.key, s]))
    return sites.map((s) => {
      const hit = byKey.get(s.key)
      return hit
        ? { ...s, ok: !!hit.ok, count: hit.count || 0, status: hit.status || 'ok' }
        : { ...s, ok: false, status: 'unknown' }
    })
  } catch (e) {
    return null
  }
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

  const fresh = url.searchParams.get('fresh') === '1'
  let checked = fresh ? null : await loadSnapshot(url.origin, sites)
  const fromSnapshot = !!checked
  if (!checked) {
    if (fresh || url.searchParams.get('all') === '1') {
      checked = await probeAll(sites, fresh)
    } else {
      // 没有构建期快照（构建时探活失败）也不能让拉取卡住：
      // 先把候选全量下发，标成 unverified，客户端自己挑，别让用户等 3 秒再报错
      checked = sites.map((s) => ({ ...s, ok: true, count: 0, status: 'unverified' }))
    }
  }

  const alive = checked.filter((s) => s.ok)

  // ?all=1：全量 + 状态，方便排查哪个源挂了
  if (url.searchParams.get('all') === '1') {
    return json({
      cache_time: cfg.cache_time || 7200,
      alive: alive.length,
      total: sites.length,
      from_snapshot: fromSnapshot,
      checked_at: new Date().toISOString(),
      sites: checked.map((s) => ({ key: s.key, name: s.name, api: s.api, ok: s.ok, count: s.count || 0, status: s.status || 'ok' })),
    })
  }

  const apiSite = {}
  for (const s of alive) {
    apiSite[s.key] = { api: s.api, name: s.name }
  }

  // 兜底：探活几乎全挂时不能给空配置，全量下发让客户端自己挑
  if (alive.length < 2) {
    for (const s of sites) {
      if (!apiSite[s.key]) apiSite[s.key] = { api: s.api, name: s.name || s.api }
    }
  }

  return json({ cache_time: cfg.cache_time || 7200, api_site: apiSite })
}
