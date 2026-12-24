// scripts/tvbox-lines.mjs —— TVBox 线路的自动抓取 + 探活 + 快照
// 思路跟 /api/iptv 一样：不靠人工维护线路，构建时（以及每天定时任务里）自动
//   1. 从公开聚合配置里收集苹果 CMS 采集接口（type 1，不吃 JS 引擎，最稳）
//   2. 逐个探活：能返回分类/片单/搜索结果的才算活
//   3. 把活的写成 data/tvbox-sites.json，buildTvboxConfig 再叠到配置最前面
//   4. 顺手给 tvbox/js 里的 drpy 脚本做域名体检，硬死的线路记进 dropKeys
// 抓不到/探不到时保留上一版快照，保证线上线路只换不空。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const OUT_FILE = path.join(ROOT, 'data', 'tvbox-sites.json')
const AUTO_FILE = path.join(ROOT, 'data', 'moontv-auto.json')
const MANUAL_FILE = path.join(ROOT, 'data', 'moontv.json')
const TVBOX_CFG = path.join(ROOT, 'tvbox', 'config.json')

// 手工优先级：这几条长期稳定，排在前面；第一条占用「拾光影库」这个品牌名
export const PRIORITY = [
  ['金鹰资源', 'https://jyzyapi.com/provide/vod'],
  ['光速资源', 'https://api.guangsuapi.com/api.php/provide/vod'],
  ['红牛资源', 'https://www.hongniuzy2.com/api.php/provide/vod'],
  ['360资源', 'https://360zy.com/api.php/provide/vod'],
  ['百度云资源', 'https://api.apibdzy.com/api.php/provide/vod'],
  ['无尽资源', 'https://api.wujinapi.me/api.php/provide/vod'],
  ['闪电资源', 'https://sdzyapi.com/api.php/provide/vod'],
  ['最大资源', 'https://api.zuidapi.com/api.php/provide/vod'],
  ['天涯资源', 'https://tyyszy.com/api.php/provide/vod'],
]

const BRAND = '拾光影库'
// 采集线路只做兜底：官源排在最前面，采集站插广告多，条数压到最少
const MAX_CMS = 6
const MIN_ITEMS = 10
const BLOCK = /🔞|18\+|十八禁|成人|福利|里番|写真|伦理|午夜|杏吧|禁漫|porn|hentai|\bav\b/i

function norm(api) {
  try {
    const u = new URL(String(api).trim())
    if (!/^https?:$/.test(u.protocol)) return null
    if (/(127\.0\.0\.1|localhost|0\.0\.0\.0)/.test(u.hostname)) return null
    u.search = ''
    u.hash = ''
    const p = u.pathname.replace(/\/+$/, '')
    if (!p) return null
    return { api: u.origin + p, dedupe: u.host.replace(/^www\./, '').toLowerCase() + p.toLowerCase() }
  } catch { return null }
}

function cleanName(s) {
  return String(s || '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/^[-·\s]+|[-·\s]+$/g, '')
    .trim()
    .slice(0, 16)
}

function keyOf(api, used) {
  let base = ''
  try {
    const parts = new URL(api).host.replace(/^www\./, '').split('.').filter(Boolean)
    const generic = new Set(['www', 'api', 'caiji', 'cj', 'json', 'vod', 'zy', 'data', 'm', 'v1', 'v2', 'api2', 'api1', 'com', 'net', 'cc', 'me', 'tv', 'xyz'])
    const core = parts.filter((p) => !generic.has(p.toLowerCase()))
    base = String(core[0] || parts[0] || 'src').toLowerCase().replace(/[^a-z0-9]/g, '')
  } catch { }
  if (!base) base = 'src'
  let k = 'shiguang_cms_' + base
  let i = 2
  while (used.has(k)) k = 'shiguang_cms_' + base + i++
  used.add(k)
  return k
}

function readJson(p, fallback = null) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return fallback }
}

// 从各种聚合配置里收集候选接口
function collectCandidates() {
  const list = []
  for (const [name, api] of PRIORITY) list.push({ name, api, ordered: true })

  const auto = readJson(AUTO_FILE)
  if (auto && Array.isArray(auto.sites)) {
    for (const s of auto.sites) list.push({ name: s.name, api: s.api })
  }
  const manual = readJson(MANUAL_FILE)
  if (manual && manual.api_site && typeof manual.api_site === 'object') {
    for (const [k, v] of Object.entries(manual.api_site)) if (v && v.api) list.push({ name: v.name || k, api: v.api })
  }

  const seen = new Set()
  const out = []
  for (const c of list) {
    const n = norm(c.api)
    if (!n) continue
    // 同一个站点会有 vod / vod/from/xxx/at/json 等多种入口，按主机去重，只留第一个
    let host = ''
    try { host = new URL(n.api).host.replace(/^www\./, '').toLowerCase() } catch { continue }
    if (seen.has(host)) continue
    if (BLOCK.test(String(c.name || '')) || BLOCK.test(n.api)) continue
    seen.add(host)
    out.push({ name: cleanName(c.name) || host, api: n.api, ordered: !!c.ordered })
  }
  return out
}

async function getJson(url, timeout = 9000) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeout)
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36',
        Accept: 'application/json,text/plain,*/*',
      },
      redirect: 'follow',
    })
    if (!res.ok) return null
    const text = await res.text()
    const t = text.trim().replace(/^\uFEFF/, '')
    if (!t.startsWith('{') && !t.startsWith('[')) return null
    return JSON.parse(t)
  } catch { return null } finally { clearTimeout(timer) }
}

// 探活：首页片单 ≥ MIN_ITEMS 才算活；再补一刀搜索，能搜到就是真能用
async function probeSite(api) {
  const base = api.replace(/\/+$/, '')
  let list = null
  list = await getJson(base + '?ac=detail&pg=1')
  if (!list || !Array.isArray(list.list)) list = await getJson(base + '/?ac=detail&pg=1')
  const count = list && Array.isArray(list.list) ? list.list.filter((x) => x && (x.vod_name || x.vod_id)).length : 0
  if (count < MIN_ITEMS) return { ok: false, count }

  const search = await getJson(base + '?ac=detail&wd=' + encodeURIComponent('斗罗大陆'))
  const sCount = search && Array.isArray(search.list) ? search.list.length : 0
  const classes = list.class && Array.isArray(list.class) ? list.class.length : 0
  // 片单够多就算活；搜索是加分项，不作硬门槛（有的源只允许分类浏览）
  return { ok: true, count, search: sCount, classes, sample: (list.list[0] && (list.list[0].vod_name || '')) || '' }
}

// drpy 脚本体检：不仅看域名活没活，还拉一次「首页第一页」判断规则是不是真能出片
//   - 域名解析不到 / 连接被拒 / 5xx                → 死
//   - 列表页 403 / 404 / 410                       → 死（客户端里就是一张 404 图）
//   - 列表页几乎是空的（< 500 字节）                → 死（点进去没有影片）
//   - 列表页和站点首页一模一样（fyclass 被忽略）    → 死（规则地址失效，永远是一张空白）
// 官源白名单不参与判断（它们走官方 API，形态和采集站不一样，删错了可惜）
const OFFICIAL_KEEP = [
  '央视大全[官]', '央视大全[优]', '央视少儿[漫]', '优酷[官]', '腾云驾雾[官]',
  '百忙无果[官]', '360影视[官]', '菜狗[官]', '哔哩影视[官]', '虎牙直播[官]',
]

function readRule(file) {
  const text = fs.readFileSync(file, 'utf8')
  const dec = (s) => { try { return decodeURIComponent(String(s).replace(/%(?![0-9A-Fa-f]{2})/g, '%25')) } catch { return String(s) } }
  const pick = (k) => {
    const m = text.match(new RegExp(k + "\\s*:\\s*'([^']*)'")) || text.match(new RegExp(k + '\\s*:\\s*"([^"]*)"'))
    return m ? m[1] : ''
  }
  return { host: dec(pick('host')).replace(/\/+$/, ''), url: pick('url'), classUrl: pick('class_url') }
}

const squash = (t) => String(t).replace(/\s+/g, '').slice(0, 400)

async function fetchText(url, referer, timeout = 12000) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeout)
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 12; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36',
        Referer: referer || url,
        Accept: 'text/html,application/json,*/*',
      },
    })
    return { status: res.status, text: await res.text() }
  } catch (e) {
    return { status: 'ERR', err: e.name + ':' + String(e.cause?.code || ''), text: '' }
  } finally { clearTimeout(timer) }
}

// 证书/连接重置不判死（客户端 okhttp 对证书宽松，重置常常是瞬时）；超时给了两次机会，两次都超就按死算
// 严格模式：连不上/证书错/连接重置都先剔掉；第二天体检如果它通了会自动回来（dropKeys 每次重算，不记忆）
const TOLERANT = /^$/

async function judgeDrpy(site) {
  const file = path.join(ROOT, 'tvbox', 'js', decodeURIComponent(String(site.ext).split('/').pop()))
  let rule
  try { rule = readRule(file) } catch { return { dead: true, why: '脚本读不到' } }
  if (!/^https?:\/\//.test(rule.host)) return { dead: false, why: 'host 动态，跳过' }

  let root = await fetchText(rule.host + '/', rule.host + '/')
  if (root.status === 'ERR') root = await fetchText(rule.host + '/', rule.host + '/')
  if (root.status === 'ERR') {
    if (TOLERANT.test(root.err || '')) return { dead: false, why: '跳过（' + root.err + '）' }
    return { dead: true, why: '域名/连接失败 ' + root.err }
  }
  if (typeof root.status === 'number' && root.status >= 500) return { dead: true, why: '首页 ' + root.status }

  const cls = String(rule.classUrl || '').split('&')[0].split(',')[0]
  let p = String(rule.url || '/')
    .replace(/fyfilter/g, '')
    .replace(/fyclass/g, encodeURIComponent(cls))
    .replace(/fypage/g, '1')
    .replace(/fyid/g, '1')
  if (!p.startsWith('/')) p = '/' + p
  const listUrl = rule.host + p
  let page = await fetchText(listUrl, rule.host + '/')
  if (page.status === 'ERR') page = await fetchText(listUrl, rule.host + '/')
  if (page.status === 'ERR') {
    if (TOLERANT.test(page.err || '')) return { dead: false, why: '跳过（' + page.err + '）' }
    return { dead: true, why: '列表页连接失败 ' + page.err }
  }
  if ([403, 404, 410].includes(page.status)) return { dead: true, why: '列表页 ' + page.status }
  if (page.status >= 500) return { dead: true, why: '列表页 ' + page.status }
  if (page.text.length < 500) return { dead: true, why: '列表页只有 ' + page.text.length + ' 字节' }
  // JSON 接口型的规则（苹果CMS、私有 api）：根域名和列表页都返回 JSON，不能按「和首页一样」判死
  const isJson = /^\s*[{[]/.test(page.text)
  if (isJson) return { dead: false, why: 'json ' + page.status + ' ' + page.text.length + 'B' }
  if (root.text && squash(page.text) === squash(root.text)) return { dead: true, why: '列表页=首页（规则失效，进去没片）' }
  return { dead: false, why: 'ok ' + page.status + ' ' + page.text.length + 'B' }
}

async function checkDrpy() {
  let cfg
  try { cfg = JSON.parse(fs.readFileSync(TVBOX_CFG, 'utf8')) } catch { return { checked: 0, dropKeys: [] } }
  const sites = (cfg.sites || []).filter((s) => String(s.ext || '').endsWith('.js'))
  const dropKeys = []
  const detail = []
  let idx = 0
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (idx < sites.length) {
      const s = sites[idx++]
      if (OFFICIAL_KEEP.includes(String(s.name || ''))) { detail.push([s.name, '官源跳过']); continue }
      const v = await judgeDrpy(s)
      detail.push([s.name, v.why])
      if (v.dead) dropKeys.push(s.key)
    }
  }))
  if (process.env.TVBOX_DEBUG) for (const [n, w] of detail) console.log('   drpy', String(n).padEnd(18), w)
  return { checked: sites.length, dropKeys }
}

function headCheck(origin) {
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (!done) { done = true; resolve(v) } }
    try {
      const u = new URL(origin)
      const mod = u.protocol === 'http:' ? import('node:http') : import('node:https')
      mod.then(({ default: lib }) => {
        const req = lib.request(
          {
            host: u.hostname,
            port: u.port || (u.protocol === 'http:' ? 80 : 443),
            path: '/',
            method: 'GET',
            timeout: 8000,
            rejectUnauthorized: false,
            headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 11) Mobile Safari/537.36' },
          },
          (res) => { res.resume(); finish({ status: res.statusCode, dead: res.statusCode >= 500 }) }
        )
        req.on('timeout', () => { req.destroy(); finish({ status: 'timeout', dead: false }) })
        req.on('error', (e) => {
          const code = e.code || e.message
          finish({ status: code, dead: ['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'ENETUNREACH'].includes(code) })
        })
        req.end()
      }).catch(() => finish({ status: 'import-fail', dead: false }))
    } catch { finish({ status: 'bad-url', dead: false }) }
    setTimeout(() => finish({ status: 'timeout', dead: false }), 10000)
  })
}

export async function refreshTvboxSites({ quiet = false } = {}) {
  const log = quiet ? () => {} : (...a) => console.log('  ', ...a)
  const candidates = collectCandidates()
  log(`候选采集接口 ${candidates.length} 个`)

  const results = []
  let idx = 0
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (idx < candidates.length) {
      const c = candidates[idx++]
      let r = await probeSite(c.api)
      // 采集中转经常抽风，失败再试一次；两次都不过才判死
      if (!r.ok) { await new Promise((s) => setTimeout(s, 600)); r = await probeSite(c.api) }
      if (r.ok) results.push({ ...c, ...r })
    }
  }))
  log(`探活通过 ${results.length} 个`)

  // 排序：手工优先的按 PRIORITY 顺序在前，其余按片单数
  const prioIndex = new Map(PRIORITY.map(([n], i) => [n, i]))
  results.sort((a, b) => {
    const ai = prioIndex.has(a.name) ? prioIndex.get(a.name) : 99
    const bi = prioIndex.has(b.name) ? prioIndex.get(b.name) : 99
    if (ai !== bi) return ai - bi
    return (b.search || 0) - (a.search || 0) || (b.count || 0) - (a.count || 0)
  })

  const prev = readJson(OUT_FILE, { sites: [], dropKeys: [] })
  let alive = results.slice(0, MAX_CMS)
  // 兜底：这次探到的比上版少太多（构建机出口 IP 被拒等），把上版活着的并回来
  if (prev.sites && prev.sites.length && alive.length < Math.min(5, prev.sites.length)) {
    const have = new Set(alive.map((a) => a.api))
    const carried = prev.sites.filter((p) => !have.has(p.api)).slice(0, MAX_CMS - alive.length)
    if (carried.length) {
      alive = alive.concat(carried.map((c) => ({ ...c, carried: true })))
      log(`本次只探到 ${results.length} 个，并入上版 ${carried.length} 个保证不下滑`)
    }
  }

  const used = new Set()
  const usedNames = new Set()
  const sites = alive.map((s) => {
    // 品牌名「拾光影库」留给官源首条（scripts/tvbox-source.mjs 里改名），采集线路就用站点本名
    let name = cleanName(s.name) || '采集线路'
    if (usedNames.has(name)) {
      let suffix = 2
      while (usedNames.has(name + suffix)) suffix++
      name = name + suffix
    }
    usedNames.add(name)
    return {
      key: keyOf(s.api, used),
      name,
      type: 1,
      api: s.api,
      searchable: 1,
      quickSearch: 1,
      filterable: 1,
      order_num: 0,
      _meta: { items: s.count || 0, search: s.search || 0, classes: s.classes || 0, sample: s.sample || '' },
    }
  })
  for (const s of sites) delete s._meta // 快照里不留内部字段，配置要干净

  const drpy = await checkDrpy()
  if (sites.length === 0) {
    // 一个都没探到，保留上一版，避免线上突然只剩脚本线路
    log('本次没有任何采集接口可用，保留上一版快照')
    return prev
  }

  const payload = {
    updated: new Date().toISOString(),
    total: candidates.length,
    alive: sites.length,
    sites,
    dropKeys: drpy.dropKeys,
    stats: { cmsChecked: candidates.length, cmsAlive: sites.length, drpyChecked: drpy.checked, drpyDropped: drpy.dropKeys.length },
  }
  fs.writeFileSync(OUT_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8')
  log(`快照：${sites.length} 条采集线路（首条「${sites[0].name}」）+ drpy 硬死 ${drpy.dropKeys.length} 条`)
  return payload
}

if (process.argv[1] && process.argv[1].endsWith('tvbox-lines.mjs')) {
  const out = await refreshTvboxSites()
  console.log(`已写入 ${OUT_FILE}（${out.alive || 0} 条线路）`)
}
