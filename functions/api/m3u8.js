// functions/api/m3u8.js
// 播放列表「洗广告」接口：只重写 m3u8 文本，不代理任何分片，所以几乎不耗流量。
//   /api/m3u8?url=<编码后的 m3u8 地址>          → 返回去掉切片广告后的 m3u8
//   /api/m3u8?url=...&ref=<Referer>            → 源站要防盗链时带上（自动用于回源请求）
//   /api/m3u8?url=...&debug=1                  → 返回 JSON 统计（删了几段、省了几秒），排查用
//   /api/m3u8?url=...&mode=off                 → 只做相对地址补全，不去广告
//
// 实测下来（见 drafts/probe-m3u8-ads.mjs）：绝大部分采集站的 m3u8 是一条 CDN、上千个
// 1~3 秒连续切片，压根没有插片；真正能逮到的广告是「一小撮切片来自另一个域名 / 时长
// 明显比正片长几倍，夹在 #EXT-X-DISCONTINUITY 之间」这种，比如 360资源那批片头 8 段 5 秒广告。
// 所以判定只用两条硬特征：换域名 或 时长突变，再加「这一小撮合计不超过 90 秒」兜底，
// 宁可不删也不剪正片；算出来要删的超过总时长 15% 就整份放弃，原样返回。

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

const UA =
  'Mozilla/5.0 (Linux; Android 12; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36'
const FETCH_TIMEOUT = 9000
const MAX_GROUP = 30 // 一组广告最多几段
const MAX_GROUP_SEC = 90 // 一组广告最长多少秒
const DUR_RATIO = 2.2 // 时长是正片几倍就算突变
const MAX_RATIO = 0.15 // 删掉的时长超过总时长这个比例就不动

const abs = (base, u) => {
  try { return new URL(u, base).toString() } catch { return u }
}

function rewriteMaster(text, selfBase, target, ref) {
  const q = (u) => {
    const p = new URLSearchParams({ url: abs(target, u) })
    if (ref) p.set('ref', ref)
    return `${selfBase}?${p.toString()}`
  }
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim()
      if (!t || t.startsWith('#')) return line
      return q(t)
    })
    .join('\n')
}

// 返回 { text, removed, saved, total, groups }
export function cleanMedia(text, target) {
  const lines = text.split(/\r?\n/)
  const segs = [] // { dur, host, extinfIndex, uriIndex, uri, dis }
  let dis = false
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim()
    if (t.startsWith('#EXT-X-DISCONTINUITY')) { dis = true; continue }
    if (!t.startsWith('#EXTINF:')) continue
    const dur = parseFloat(t.slice(8)) || 0
    let j = i + 1
    while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith('#'))) {
      if (lines[j].trim().startsWith('#EXT-X-DISCONTINUITY')) dis = true
      j++
    }
    if (j >= lines.length) break
    let host = '?'
    try { host = new URL(lines[j].trim(), target).host } catch {}
    segs.push({ dur, host, extinfIndex: i, uriIndex: j, uri: lines[j].trim(), dis })
    dis = false
  }

  const total = segs.reduce((a, s) => a + s.dur, 0)
  const empty = { text, removed: 0, saved: 0, total, groups: [] }
  if (segs.length < 4 || total <= 0) return empty

  // 正片基准：占用「时长」最多的域名（不是段数最多——广告段往往更短更多），取它的段时长中位数
  const hostSec = {}
  for (const s of segs) hostSec[s.host] = (hostSec[s.host] || 0) + s.dur
  const mainHost = Object.entries(hostSec).sort((a, b) => b[1] - a[1])[0][0]
  const mainDurs = segs.filter((s) => s.host === mainHost).map((s) => s.dur).sort((a, b) => a - b)
  const mid = mainDurs[Math.floor(mainDurs.length / 2)] || 0

  // 按「连续同域名」切组
  const groups = []
  for (const s of segs) {
    const last = groups[groups.length - 1]
    if (last && last.host === s.host) last.items.push(s)
    else groups.push({ host: s.host, items: [s] })
  }

  const cand = []
  for (const g of groups) {
    if (g.items.length > MAX_GROUP) continue
    const gSec = g.items.reduce((a, s) => a + s.dur, 0)
    if (gSec > MAX_GROUP_SEC) continue
    if (g.items.length >= segs.length) continue // 整份就一个组，不动
    const gSorted = g.items.map((s) => s.dur).sort((a, b) => a - b)
    const gMid = gSorted[Math.floor(gSorted.length / 2)] || 0
    const otherHost = g.host !== mainHost
    const durJump = mid > 0 && gMid > 0 && (gMid / mid >= DUR_RATIO || gMid / mid <= 1 / DUR_RATIO)
    // 换域名 或（有分段标记 + 时长突变）才判广告
    const hasDis = g.items[0].dis
    if (!(otherHost || (hasDis && durJump))) continue
    // 换域名但时长完全一致、段数又很多的，可能是正常的多 CDN 负载，放过
    if (otherHost && !durJump && g.items.length > 12) continue
    cand.push({ g, gSec, gMid })
  }

  // 按组时长从小到大排队，只要累计不超过总时长的 MAX_RATIO 就删；
  // 超预算的那组（可能其实是正片的另一路 CDN）直接放过，不连累前面已经判定的广告
  cand.sort((a, b) => a.gSec - b.gSec)
  const budget = total * MAX_RATIO
  const drop = new Set()
  const hits = []
  let saved = 0
  let removedCount = 0
  for (const c of cand) {
    if (saved + c.gSec > budget) continue
    for (const s of c.g.items) {
      drop.add(s.extinfIndex)
      drop.add(s.uriIndex)
    }
    saved += c.gSec
    removedCount += c.g.items.length
    hits.push({ host: c.g.host, segs: c.g.items.length, sec: Number(c.gSec.toFixed(1)), gMid: Number(c.gMid.toFixed(1)), mainMid: Number(mid.toFixed(1)) })
  }

  if (!drop.size) return empty

  const out = []
  for (let k = 0; k < lines.length; k++) {
    if (drop.has(k)) continue
    const t = lines[k].trim()
    if (t && !t.startsWith('#')) out.push(abs(target, t))
    else out.push(lines[k])
  }
  return { text: out.join('\n'), removed: removedCount, saved: Number(saved.toFixed(2)), total: Number(total.toFixed(2)), groups: hits }
}

export async function onRequest({ request }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  const self = new URL(request.url)
  const target = self.searchParams.get('url')
  const ref = self.searchParams.get('ref') || ''
  const debug = self.searchParams.get('debug') === '1'
  const mode = self.searchParams.get('mode') || ''

  if (!target || !/^https?:\/\//i.test(target)) {
    return new Response(JSON.stringify({ code: 400, msg: 'missing or bad url，用法 /api/m3u8?url=<编码后的m3u8>' }), {
      status: 400,
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
    })
  }

  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT)
  let text = ''
  let status = 0
  try {
    const res = await fetch(target, {
      signal: ctl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': UA,
        Accept: '*/*',
        ...(ref ? { Referer: ref } : {}),
      },
    })
    status = res.status
    text = await res.text()
  } catch (e) {
    return new Response(JSON.stringify({ code: 502, msg: '回源失败：' + (e.name || 'error'), url: target }), {
      status: 502,
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
    })
  } finally { clearTimeout(timer) }

  if (!/^\s*#EXTM3U/i.test(text)) {
    return new Response(JSON.stringify({ code: 502, msg: '源站返回的不是 m3u8', status }), {
      status: 502,
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
    })
  }

  const isMaster = /#EXT-X-STREAM-INF/i.test(text)
  let body = text
  let stat = { removed: 0, saved: 0, total: 0, groups: [] }
  if (isMaster) {
    body = rewriteMaster(text, self.origin + self.pathname, target, ref)
  } else if (mode !== 'off') {
    const r = cleanMedia(text, target)
    body = r.text
    stat = { removed: r.removed, saved: r.saved, total: r.total, groups: r.groups }
  }

  if (debug) {
    return new Response(JSON.stringify({ code: 0, master: isMaster, ...stat, bytes: body.length }), {
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  return new Response(body, {
    headers: {
      ...CORS,
      'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
      'Cache-Control': 'public, max-age=60',
      'X-Ads-Removed': String(stat.removed),
    },
  })
}
