// functions/api/iptv.js
// 自动抓取 + 聚合公开 IPTV 直播源，免维护：
//   · 优先读构建快照（data/iptv.json，由 GitHub Actions 每天定时刷新），毫秒级返回
//   · 快照不存在、或带 ?live=1 时才现场抓源（边缘函数里 2~3 秒）
// 路由：
//   /api/iptv                       → 合并后的 m3u（默认，TVBox / 影视仓 直接填这个当地址）
//   /api/iptv?format=txt            → TVBox 老版本吃的 txt（分组,#genre# 格式）
//   /api/iptv?format=json           → {code,updated,total,groups:[{name,count,channels:[{name,url}]}]}
//   /api/iptv?group=央视,卫视        → 只要这几个分组
//   /api/iptv?ipv6=1                → 额外并入 IPv6 源（家里有 IPv6 才开，移动网络多半播不了）
//   /api/iptv?limit=600             → 限制总条数（默认 800）
//   /api/iptv?live=1                → 忽略快照，现场回源
//   /api/iptv?refresh=1             → 同 live=1（旧参数，兼容用）

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

// 源清单：都是公开仓库里由作者自动更新/自动测活的文件，不需要我们手工维护频道
const SOURCES = [
  // Guovin/iptv-api 每天自动跑测活，结果写进 result.m3u，质量最好，放第一位
  { name: 'Guovin', url: 'https://raw.githubusercontent.com/Guovin/iptv-api/gd/output/result.m3u' },
  { name: 'vbskycn', url: 'https://raw.githubusercontent.com/vbskycn/iptv/master/tv/iptv4.m3u' },
  { name: 'YanG-1989', url: 'https://raw.githubusercontent.com/YanG-1989/m3u/main/Gather.m3u' },
  { name: 'iptv-org', url: 'https://iptv-org.github.io/iptv/countries/cn.m3u' },
  // IPv6 专用：地址是 http://[2409:...] 这种，只有家里有 IPv6 才播得动，默认不并
  { name: 'fanmingming-ipv6', url: 'https://raw.githubusercontent.com/fanmingming/live/main/tv/m3u/ipv6.m3u', ipv6: true },
]

const TTL_MS = 30 * 60 * 1000 // 现场抓取的实例内缓存 30 分钟
const KV_TTL = 3 * 3600 // KV 缓存 3 小时（绑了 KV 才生效）
const KV_KEY = 'iptv:v1'
const SNAP_TTL_MS = 5 * 60 * 1000 // 快照读取的实例内缓存 5 分钟
const FETCH_TIMEOUT = 9000
const MAX_PER_NAME = 2 // 同频道最多留 2 个源，多了列表会很长
const DEFAULT_LIMIT = 800

const memCache = { at: 0, data: null }
const snapCache = { at: 0, data: null }

// 内网 / 本机地址一律丢掉：这类源在用户手机上是「自己手机」，必播不了
const LOCAL_RE =
  /^(?:https?:\/\/)(?:127\.|0\.0\.0\.0|localhost|192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.|\[::1\])/i

const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{20E3}]/gu
// 这些分组是源作者的「公告 / 更新时间」占位，不是真频道
const NOISE_RE = /更新|公告|关于|通知|免责|教程/

function decode(buf) {
  let text = new TextDecoder('utf-8').decode(buf)
  // 不少 txt 源还是 GBK，UTF-8 解出大量替换符就换 GBK 再解一次
  if ((text.match(/\uFFFD/g) || []).length > 5) {
    try {
      text = new TextDecoder('gbk').decode(buf)
    } catch {}
  }
  return text
}

async function fetchText(url) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT)
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: { 'User-Agent': 'shiguang-api/1.0', Accept: '*/*' },
    })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return decode(await res.arrayBuffer())
  } finally {
    clearTimeout(timer)
  }
}

// #EXTINF:-1 tvg-name="CCTV-1" group-title="央视频道",CCTV-1
function parseM3u(text, tag) {
  const out = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line.startsWith('#EXTINF')) continue
    const comma = line.lastIndexOf(',')
    const attrs = comma > 0 ? line.slice(0, comma) : line
    const rawName = comma > 0 ? line.slice(comma + 1).trim() : ''
    const tvgName = (attrs.match(/tvg-name="([^"]*)"/) || [])[1] || ''
    const group = (attrs.match(/group-title="([^"]*)"/) || [])[1] || ''
    // 找下一条真正的地址行
    let j = i + 1
    let url = ''
    while (j < lines.length) {
      const l = lines[j].trim()
      if (l && !l.startsWith('#')) {
        url = l
        break
      }
      if (l.startsWith('#EXTINF')) break
      j++
    }
    if (!url) continue
    out.push({ name: rawName || tvgName || '未命名', group: group || '', url, from: tag })
    i = j
  }
  return out
}

// 分组,#genre# 之后的每行是「频道名,地址」
function parseTxt(text, tag) {
  const out = []
  let group = ''
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (/,#genre#$/.test(line)) {
      group = line.split(',')[0].trim()
      continue
    }
    const comma = line.indexOf(',')
    if (comma <= 0) continue
    const name = line.slice(0, comma).trim()
    const url = line.slice(comma + 1).trim()
    if (!/^https?:\/\//i.test(url)) continue
    out.push({ name, group, url, from: tag })
  }
  return out
}

function parseAny(text, tag) {
  return /#EXTINF/i.test(text) ? parseM3u(text, tag) : parseTxt(text, tag)
}

const GROUP_ORDER = ['央视频道', '卫视频道', '地方频道', '专题频道', '港澳台', '国际频道', '其他频道']
// 每组上限：「其他频道」里混了大量海外/杂项源，不限的话列表会被它撑满，翻起来很难找
const GROUP_CAP = {
  央视频道: 120,
  卫视频道: 120,
  地方频道: 150,
  专题频道: 150,
  港澳台: 60,
  国际频道: 60,
  其他频道: 120,
}

function canonGroup(g) {
  const s = (g || '').replace(EMOJI_RE, '').replace(/[•·\-—_|/\\]/g, '').trim()
  if (GROUP_ORDER.includes(s)) return s // 快照里的分组已经是归一化后的名字
  if (/央视|CCTV/i.test(s)) return '央视频道'
  if (/卫视/.test(s)) return '卫视频道'
  if (/港澳台|香港|台湾|澳门/.test(s)) return '港澳台'
  if (/国际|海外/.test(s)) return '国际频道'
  if (/电影|电视剧|体育|少儿|纪录|音乐|新闻|影视/.test(s)) return '专题频道'
  if (/地方|省内|城市|移动|联通|电信|咪咕/.test(s)) return '地方频道'
  return '其他频道'
}

function cleanName(n) {
  return (n || '')
    .replace(EMOJI_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32)
}

function build(channels, { allowIpv6, limit, onlyGroups }) {
  const seenUrl = new Set()
  const nameCount = new Map()
  const buckets = new Map()

  for (const c of channels) {
    if (!/^https?:\/\//i.test(c.url)) continue
    if (LOCAL_RE.test(c.url)) continue
    if (!allowIpv6 && /:\/\/\[/i.test(c.url)) continue // IPv6 字面量
    if (/\.(mp4|m4v|flv|ts)$/i.test(c.url.split('?')[0])) continue // 广告片 / 录播
    const name = cleanName(c.name)
    if (!name || name.length < 2) continue
    if (NOISE_RE.test(c.group) || NOISE_RE.test(name)) continue

    const group = canonGroup(c.group)
    if (onlyGroups && onlyGroups.length && !onlyGroups.includes(group)) continue

    const url = c.url.trim()
    if (seenUrl.has(url)) continue
    const used = nameCount.get(name) || 0
    if (used >= MAX_PER_NAME) continue

    seenUrl.add(url)
    nameCount.set(name, used + 1)
    if (!buckets.has(group)) buckets.set(group, [])
    buckets.get(group).push({ name, url })
  }

  // 先按组内上限裁一刀，再按分组顺序截断总量
  const groups = GROUP_ORDER.filter((g) => buckets.has(g)).map((g) => ({
    name: g,
    channels: buckets.get(g).slice(0, Math.min(GROUP_CAP[g] || 120, limit)),
  }))

  let left = limit
  for (const g of groups) {
    g.channels = g.channels.slice(0, Math.max(0, left))
    left -= g.channels.length
    g.count = g.channels.length
  }
  return groups.filter((g) => g.count > 0)
}

async function gather(allowIpv6) {
  const list = SOURCES.filter((s) => allowIpv6 || !s.ipv6)
  const results = await Promise.allSettled(list.map((s) => fetchText(s.url)))
  let channels = []
  const used = []
  results.forEach((r, i) => {
    const src = list[i]
    if (r.status !== 'fulfilled') return
    used.push(src.name)
    channels = channels.concat(parseAny(r.value, src.name))
  })
  return { channels, used }
}

// 给 scripts/iptv-build.mjs 用：抓一轮、清洗、返回可直接落盘的分组结构
export async function buildSnapshot({ allowIpv6 = false, limit = DEFAULT_LIMIT, onlyGroups = null } = {}) {
  const fresh = await gather(allowIpv6)
  const groups = build(fresh.channels, { allowIpv6, limit, onlyGroups })
  return {
    at: Date.now(),
    groups,
    total: groups.reduce((n, g) => n + g.count, 0),
    sources: fresh.used,
  }
}

// 现场抓取缓存：内存 → KV → 回源
async function getChannels(env, allowIpv6, force) {
  const kv = env && env.SG_KV
  const key = allowIpv6 ? KV_KEY + ':v6' : KV_KEY
  const now = Date.now()

  if (!force) {
    if (memCache.data && memCache.data.key === key && now - memCache.at < TTL_MS) {
      return { ...memCache.data, cached: 'mem' }
    }
    if (kv) {
      try {
        const raw = await kv.get(key)
        if (raw) {
          const data = JSON.parse(raw)
          memCache.at = now
          memCache.data = { key, ...data }
          return { ...data, cached: 'kv' }
        }
      } catch {}
    }
  }

  const fresh = await gather(allowIpv6)
  const payload = { at: now, channels: fresh.channels, used: fresh.used }
  if (fresh.channels.length) {
    memCache.at = now
    memCache.data = { key, ...payload }
    if (kv) {
      try {
        await kv.put(key, JSON.stringify(payload), { expirationTtl: KV_TTL })
      } catch {}
    }
  }
  return { ...payload, cached: 'origin' }
}

// 读构建快照：/data/iptv.json（GitHub Actions 每天刷一次，构建时打进 dist）
async function readSnapshot(origin) {
  const now = Date.now()
  if (snapCache.data && now - snapCache.at < SNAP_TTL_MS) return snapCache.data
  try {
    const res = await fetch(new URL('/data/iptv.json', origin))
    if (!res.ok) return null
    const data = await res.json()
    if (!data || !Array.isArray(data.groups) || !data.groups.length) return null
    snapCache.at = now
    snapCache.data = data
    return data
  } catch {
    return null
  }
}

export function toM3u(groups) {
  const lines = ['#EXTM3U']
  for (const g of groups) {
    for (const c of g.channels) {
      lines.push(`#EXTINF:-1 tvg-name="${c.name}" group-title="${g.name}",${c.name}`)
      lines.push(c.url)
    }
  }
  return lines.join('\n') + '\n'
}

function toTxt(groups) {
  const out = []
  for (const g of groups) {
    out.push(`${g.name},#genre#`)
    for (const c of g.channels) out.push(`${c.name},${c.url}`)
    out.push('')
  }
  return out.join('\n')
}

export async function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  const url = new URL(request.url)
  const q = url.searchParams
  const format = (q.get('format') || 'm3u').toLowerCase()
  const allowIpv6 = q.get('ipv6') === '1' || q.get('ipv6') === 'true'
  const force = q.get('refresh') === '1' || q.get('refresh') === 'true' || q.get('live') === '1'
  const limit = Math.min(Math.max(parseInt(q.get('limit') || DEFAULT_LIMIT, 10) || DEFAULT_LIMIT, 20), 3000)
  const onlyGroups = (q.get('group') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => canonGroup(s))

  let channels = []
  let used = []
  let at = Date.now()
  let cached = 'snapshot'

  // 1. 先吃快照（默认不含 IPv6；要 IPv6 或显式 live 才回源）
  if (!force && !allowIpv6) {
    const snap = await readSnapshot(url.origin)
    if (snap) {
      for (const g of snap.groups) for (const c of g.channels) channels.push({ ...c, group: g.name })
      used = snap.sources || []
      at = Date.parse(snap.updated || '') || Date.now()
    }
  }

  // 2. 没快照 / 要实时 → 现场抓
  if (!channels.length) {
    try {
      const data = await getChannels(env, allowIpv6, force)
      channels = data.channels || []
      used = data.used || []
      at = data.at || Date.now()
      cached = data.cached || 'origin'
    } catch (e) {
      return new Response(JSON.stringify({ code: 502, msg: '抓取直播源失败：' + e.message }), {
        status: 502,
        headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
      })
    }
  }

  const groups = build(channels, { allowIpv6, limit, onlyGroups })
  const total = groups.reduce((n, g) => n + g.count, 0)
  const base = {
    ...CORS,
    // 边缘先缓存 10 分钟、浏览器 5 分钟：TVBox 每次进直播不会都等一遍回源
    'Cache-Control': 'public, max-age=300, s-maxage=600',
    'X-IPTV-Total': String(total),
    'X-IPTV-Sources': used.join(','),
    'X-IPTV-Cache': cached,
  }

  if (!total) {
    const body = JSON.stringify({ code: 503, msg: '这次所有源都没抓到，稍后再试', sources: used })
    return new Response(body, { status: 503, headers: { ...base, 'Content-Type': 'application/json; charset=utf-8' } })
  }

  if (format === 'json') {
    return new Response(
      JSON.stringify({
        code: 200,
        updated: new Date(at).toISOString(),
        total,
        sources: used,
        groups: groups.map((g) => ({ name: g.name, count: g.count, channels: g.channels })),
      }),
      { headers: { ...base, 'Content-Type': 'application/json; charset=utf-8' } }
    )
  }

  if (format === 'txt') {
    return new Response(toTxt(groups), {
      headers: { ...base, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }

  return new Response(toM3u(groups), {
    headers: { ...base, 'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8' },
  })
}
