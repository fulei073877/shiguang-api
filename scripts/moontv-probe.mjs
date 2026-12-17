// scripts/moontv-probe.mjs —— 构建时探活 MoonTV 采集站，生成静态快照
// 目的：/api/moontv 拉取时要秒回。运行时逐个探活要 2~3 秒，MoonTV 那边
// 的拉取请求容易超时报「拉取错误」，所以把探活挪到构建阶段做一次。
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

async function probeOne(site, timeout) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch(`${site.api}?ac=list`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 ShiguangProbe' },
      signal: ctrl.signal,
    })
    if (!res.ok) return { ...site, ok: false, status: res.status }
    const data = await res.json().catch(() => null)
    const list = (data && (data.list || data.data)) || []
    return { ...site, ok: !!(data && (data.code === 1 || data.code === '1') && list.length), count: list.length }
  } catch (e) {
    return { ...site, ok: false, status: e.name || 'error' }
  } finally {
    clearTimeout(timer)
  }
}

// 手工源（data/moontv.json）+ 构建时自动抓来的源（data/moontv-auto.json）合并去重。
// 自动那份由 scripts/fetch-seeds.mjs 生成，抓不到就是空数组，不影响构建。
function apiKey(api) {
  try {
    const u = new URL(api)
    return u.host.replace(/^www\./, '').toLowerCase() + u.pathname.replace(/\/+$/, '').toLowerCase()
  } catch {
    return api
  }
}

async function loadSites() {
  const manual = JSON.parse(await readFile(path.join(ROOT, 'data', 'moontv.json'), 'utf8')).sites || []
  let auto = []
  try {
    const raw = JSON.parse(await readFile(path.join(ROOT, 'data', 'moontv-auto.json'), 'utf8'))
    auto = raw.sites || []
  } catch {
    console.warn('   （没有 moontv-auto.json，只用手工源）')
  }

  const usedKeys = new Set()
  const seenApi = new Set()
  const out = []
  for (const s of [...manual, ...auto]) {
    if (!s || !s.api) continue
    const k = apiKey(s.api)
    if (seenApi.has(k)) continue
    seenApi.add(k)
    let key = String(s.key || '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'src'
    let n = 2
    const base = key
    while (usedKeys.has(key)) key = base + n++
    usedKeys.add(key)
    out.push({ key, name: s.name || key, api: s.api })
  }
  console.log(`   源池合并：手工 ${manual.length} + 自动 ${auto.length} → ${out.length}`)
  return out
}

async function runPool(items, worker, concurrency = 6) {
  const out = new Array(items.length)
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++
        out[idx] = await worker(items[idx])
      }
    })
  )
  return out
}

export async function probeMoontv({ timeout = 5000, concurrency = 12 } = {}) {
  const sites = await loadSites()
  const checked = await runPool(sites, (s) => probeOne(s, timeout), concurrency)
  const alive = checked.filter((s) => s.ok).length
  console.log(`   MoonTV 源探活：${alive}/${sites.length} 可用`)
  return {
    checked_at: new Date().toISOString(),
    total: sites.length,
    alive,
    sites: checked.map((s) => ({ key: s.key, name: s.name, api: s.api, ok: s.ok, count: s.count || 0, status: s.status || 'ok' })),
  }
}

// 直接运行时：只生成 data/moontv-status.json，不动 dist
if (process.argv[1] && process.argv[1].endsWith('moontv-probe.mjs')) {
  const status = await probeMoontv()
  const file = path.join(ROOT, 'data', 'moontv-status.json')
  await writeFile(file, JSON.stringify(status))
  console.log('已写入', file)
}
