// scripts/fetch-seeds.mjs —— 从公开的 LunaTV / MoonTV 配置聚合源拉取采集站清单
// 目的：源池不用人工维护。构建时抓一次，和 data/moontv.json 里的手工源合并去重，
// 再由 moontv-probe.mjs 统一探活，活下来的才写进订阅。
//
// 支持两种格式：
//   1. 明文 JSON：{ api_site: { key: { api, name } } } 或 { sites: [...] }
//   2. Base58 编码的 JSON（MoonTV v2.x「配置订阅」用的就是这种）
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const OUT_FILE = path.join(ROOT, 'data', 'moontv-auto.json')

// 种子：都是公开分享的聚合配置，只取站点地址，不转载任何内容
export const SEEDS = [
  { label: '完整版', url: 'https://gitea.com/Asterism/LunaTV-config/raw/branch/main/LunaTV-config.json' },
  { label: '精简版', url: 'https://raw.githubusercontent.com/hafrey1/LunaTV-config/refs/heads/main/jingjian.txt' },
  { label: '禁18版', url: 'https://raw.githubusercontent.com/hafrey1/LunaTV-config/refs/heads/main/jin18.txt' },
  { label: '动态版', url: 'https://pz.v88.qzz.io?format=2&source=jingjian' },
]

// 对外运营，过滤掉明确不适宜的内容源
const BLOCK = /🔞|18\+|十八禁|成人|福利|里番|写真|伦理|午夜|杏吧|xingba|sexy|porn|hentai|\bav\b|禁漫/i

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

function base58Decode(str) {
  const s = str.replace(/\s+/g, '')
  let n = 0n
  for (const c of s) {
    const i = B58.indexOf(c)
    if (i < 0) throw new Error('非 Base58 字符: ' + c)
    n = n * 58n + BigInt(i)
  }
  let hex = n.toString(16)
  if (hex.length % 2) hex = '0' + hex
  let buf = Buffer.from(hex, 'hex')
  // 前导 '1' 代表前导零字节
  let zeros = 0
  while (zeros < s.length && s[zeros] === '1') zeros++
  if (zeros) buf = Buffer.concat([Buffer.alloc(zeros), buf])
  return buf
}

function parseAny(text) {
  const t = text.trim()
  if (!t) throw new Error('空响应')
  if (t.startsWith('{')) return JSON.parse(t)
  if (t.startsWith('[')) return { sites: JSON.parse(t) }
  if (/^\d{3}:/.test(t)) throw new Error(t.slice(0, 40))
  return JSON.parse(base58Decode(t).toString('utf8'))
}

// 把各种写法收敛成 [{name, api}]
function extract(cfg) {
  const out = []
  if (cfg && cfg.api_site && typeof cfg.api_site === 'object') {
    for (const [k, v] of Object.entries(cfg.api_site)) {
      if (v && typeof v === 'object' && v.api) out.push({ name: v.name || k, api: v.api })
    }
  }
  if (cfg && Array.isArray(cfg.sites)) {
    for (const s of cfg.sites) {
      if (!s || !s.api) continue
      // TVBox 多仓里只有 type 0/1 是苹果CMS 接口，type 3 是 JS 脚本，MoonTV 用不了
      if (s.type !== undefined && s.type !== 0 && s.type !== 1) continue
      out.push({ name: s.name || s.key || '', api: s.api })
    }
  }
  return out
}

// 归一化：只留协议+主机+路径，去掉查询串与结尾斜杠，作为去重键
function normalize(api) {
  try {
    const u = new URL(api)
    if (!/^https?:$/.test(u.protocol)) return null
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return null
    u.search = ''
    u.hash = ''
    let p = u.pathname.replace(/\/+$/, '')
    if (!p) return null
    return { api: u.origin + p, dedupe: u.host.replace(/^www\./, '').toLowerCase() + p.toLowerCase() }
  } catch {
    return null
  }
}

// key 必须是小写字母数字；优先取域名里最有辨识度的那一段（caiji.dbzy5.com → dbzy5）
const GENERIC = new Set(['www', 'api', 'caiji', 'cj', 'json', 'vod', 'zy', 'data', 'm', 'v1', 'v2', 'api2', 'api1'])

function makeKey(api, used) {
  let base = ''
  try {
    const parts = new URL(api).host.replace(/^www\./, '').split('.').filter(Boolean)
    const core = parts.slice(0, -1).filter((p) => !GENERIC.has(p.toLowerCase()))
    const pick = core.length ? core[core.length - 1] : parts[0]
    base = String(pick || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  } catch {}
  if (!base) base = 'src'
  let key = base
  let i = 2
  while (used.has(key)) key = base + i++
  used.add(key)
  return key
}

async function fetchSeed(seed, timeout = 12000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch(seed.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ShiguangAPI/1.0; +https://api.073877.xyz)',
        Accept: 'application/json,text/plain,*/*',
      },
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const text = await res.text()
    const sites = extract(parseAny(text))
    if (!sites.length) throw new Error('没有解析出站点')
    return { ...seed, ok: true, count: sites.length, sites }
  } catch (e) {
    return { ...seed, ok: false, count: 0, sites: [], error: e.name === 'AbortError' ? 'timeout' : e.message }
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchSeeds() {
  const results = await Promise.all(SEEDS.map((s) => fetchSeed(s)))
  const used = new Set()
  const seen = new Set()
  const sites = []
  let blocked = 0
  let dup = 0

  for (const r of results) {
    if (r.ok) console.log(`   种子「${r.label}」${r.count} 个源`)
    else console.log(`   种子「${r.label}」失败：${r.error}`)
    for (const s of r.sites) {
      const n = normalize(s.api)
      if (!n) continue
      if (BLOCK.test(s.name) || BLOCK.test(n.api)) {
        blocked++
        continue
      }
      if (seen.has(n.dedupe)) {
        dup++
        continue
      }
      seen.add(n.dedupe)
      const name = String(s.name || n.dedupe).trim().slice(0, 40)
      sites.push({ key: makeKey(n.api, used), name: name.startsWith('🎬') ? name : '🎬' + name.replace(/^🎬-?/, ''), api: n.api, from: r.label })
    }
  }

  const payload = {
    updated: new Date().toISOString(),
    seeds: results.map((r) => ({ label: r.label, url: r.url, ok: r.ok, count: r.ok ? r.count : 0, error: r.error })),
    sites,
  }
  await writeFile(OUT_FILE, JSON.stringify(payload, null, 2))
  console.log(`   自动抓取合计 ${sites.length} 个源（去重 ${dup}，过滤不适宜 ${blocked}）`)
  return payload
}

if (process.argv[1] && process.argv[1].endsWith('fetch-seeds.mjs')) {
  await fetchSeeds()
  console.log('已写入', OUT_FILE)
}
