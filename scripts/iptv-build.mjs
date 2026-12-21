// scripts/iptv-build.mjs —— 抓一轮公开直播源，写成构建快照
// 用法：node scripts/iptv-build.mjs
// 产物：data/iptv.json（/api/iptv 优先读它）、data/iptv.m3u（静态直播地址，不经函数）
// 由 .github/workflows/iptv-refresh.yml 每天定时跑一次，频道清单完全不用人管

import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSnapshot, toM3u } from '../functions/api/iptv.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DATA = path.join(ROOT, 'data')

const snap = await buildSnapshot({ allowIpv6: false, limit: 800 })
if (!snap.total) {
  console.error('❌ 一个频道都没抓到，保留旧快照不覆盖')
  process.exit(1)
}

const payload = {
  updated: new Date(snap.at).toISOString(),
  total: snap.total,
  sources: snap.sources,
  groups: snap.groups.map((g) => ({ name: g.name, count: g.count, channels: g.channels })),
}

await fs.mkdir(DATA, { recursive: true })
await fs.writeFile(path.join(DATA, 'iptv.json'), JSON.stringify(payload, null, 1))
await fs.writeFile(path.join(DATA, 'iptv.m3u'), toM3u(snap.groups))

console.log(
  `✅ 直播快照：${snap.total} 个频道 / ${snap.groups.length} 个分组（源：${snap.sources.join(', ')}）`
)
console.log('   ' + snap.groups.map((g) => `${g.name} ${g.count}`).join(' · '))
