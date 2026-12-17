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

export async function probeMoontv({ timeout = 6000, concurrency = 6 } = {}) {
  const cfg = JSON.parse(await readFile(path.join(ROOT, 'data', 'moontv.json'), 'utf8'))
  const sites = cfg.sites || []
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
