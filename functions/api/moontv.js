// functions/api/moontv.js
// 给 MoonTV / LunaTV / MooTV 这类自部署影视聚合用的采集站配置，
// 格式就是它的 config.json：{ "cache_time": 7200, "api_site": { key: { api, name } } }
//
// 站点清单分两份：data/moontv.json（常驻兜底源）+ 构建时自动抓来的源，
// 两者合并在构建期探活，结果写进 data/moontv-status.json 静态快照。
// 读取几乎零延迟；快照缺失或过期才在运行时实时探活（2~3 秒）。
// 这样 MoonTV 那边「拉取配置」不会因为等太久而报拉取错误。
//
// 参数：
//   /api/moontv            → 当前能用的站点（直接读成品配置，秒回）
//   /api/moontv?all=1      → 全部候选 + 每站状态（优先用快照，含自动抓的源）
//   /api/moontv?fresh=1    → 忽略快照，立刻实时探活一次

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

// 构建期生成的静态快照，原样取回；过期就当没有
async function loadSnapshotRaw(origin) {
  try {
    const snap = await withTimeout(loadJson(origin, STATUS_URL), 1500)
    if (!snap || !Array.isArray(snap.sites) || !snap.sites.length) return null
    const age = Date.now() - new Date(snap.checked_at).getTime()
    if (!(age >= 0 && age < SNAPSHOT_MAX_AGE)) return null
    return snap
  } catch (e) {
    return null
  }
}

// 把快照对齐到候选清单：每个候选都能在快照里找到才采信（清单改过就重新探）
async function loadSnapshot(origin, sites) {
  const snap = await loadSnapshotRaw(origin)
  if (!snap) return null
  const byKey = new Map(snap.sites.map((s) => [s.key, s]))
  if (!sites.every((s) => byKey.has(s.key))) return null
  return sites.map((s) => {
    const hit = byKey.get(s.key)
    return { ...s, ok: !!hit.ok, count: hit.count || 0, status: hit.status || 'ok' }
  })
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
  const fresh = url.searchParams.get('fresh') === '1'
  const wantAll = url.searchParams.get('all') === '1'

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

  // ?all=1：优先直接吐快照，这样「源站状态」页能看到自动抓来的全部源
  if (wantAll && !fresh) {
    const snap = await loadSnapshotRaw(url.origin)
    if (snap) {
      const alive = snap.sites.filter((s) => s.ok).length
      return json({
        cache_time: (cfg && cfg.cache_time) || 7200,
        alive,
        total: snap.sites.length,
        from_snapshot: true,
        checked_at: snap.checked_at,
        sites: snap.sites.map((s) => ({ key: s.key, name: s.name, api: s.api, ok: !!s.ok, count: s.count || 0, status: s.status || 'ok' })),
      })
    }
  }

  if (!sites.length) return json({ code: 404, msg: 'no sites configured' }, 404)

  let checked = fresh ? null : await loadSnapshot(url.origin, sites)
  const fromSnapshot = !!checked
  if (!checked) {
    if (fresh || wantAll) {
      checked = await probeAll(sites, fresh)
    } else {
      // 没有构建期快照（构建时探活失败）也不能让拉取卡住：
      // 先把候选全量下发，标成 unverified，客户端自己挑，别让用户等 3 秒再报错
      checked = sites.map((s) => ({ ...s, ok: true, count: 0, status: 'unverified' }))
    }
  }

  const alive = checked.filter((s) => s.ok)

  if (wantAll) {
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
