// functions/api/moontv.js
// 给 MoonTV / LunaTV / MooTV 这类自部署影视聚合用的采集站配置，
// 格式就是它的 config.json：{ "cache_time": 7200, "api_site": { key: { api, name } } }
//
// 三档速度：
//  1) 默认：直接读构建时生成的成品 data/moontv-config.json，一次内部请求就返回（最快）
//  2) 可选：?all=1 看全部 38 个候选的探活结果；?fresh=1 强制实时探活
//  3) 纯静态：客户端也可以直接填 /moontv.json，不经过边缘函数
//
// 站点清单在 data/moontv.json（苹果 CMS V10 的 vod 接口）。

const CONFIG_URL = '/data/moontv.json'
const CONFIG_FINAL = '/data/moontv-config.json'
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

  // 最快路径：构建时已经生成好成品配置，直接原样返回（一次内部请求，CDN 命中）
  // 只有带参数时才走后面的精细逻辑
  if (!url.search) {
    try {
      const finalCfg = await withTimeout(loadJson(url.origin, CONFIG_FINAL), 1200)
      if (finalCfg && finalCfg.api_site && Object.keys(finalCfg.api_site).length) {
        return json(finalCfg)
      }
    } catch (e) {
      /* 落到下面的通用逻辑 */
    }
  }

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
      // 没有构建期快照也不能让拉取卡住：全量下发，客户端自己挑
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
