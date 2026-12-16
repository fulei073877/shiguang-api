// scripts/tvbox-source.mjs —— TVBox 配置的取数与整理逻辑
// 用法：由 build.mjs 在构建时调用；也可单独 node scripts/tvbox-source.mjs 看结果
//
// 思路：拉一份公开维护的配置，只留 drpy 类线路（api 指向 drpy2.min.js、ext 指向一份 js 脚本），
//      这类线路自己解析、不需要 spider jar，也就不受「jar 下不下来」影响。

import fs from 'node:fs/promises'
import path from 'node:path'

// 想换线路来源就改这里
export const GAO_BASE = 'https://cdn.jsdelivr.net/gh/gaotianliuyun/gao@master/'
const SRC = GAO_BASE + 'js.json'

// 已知取不到的脚本，生成时剔掉，免得用户点开是空的
const BLACKLIST = new Set([
  'DJ音乐.js', 'KOK影院.js', '哔哩直播.js', '好趣网.js', '欧乐影院[飞].js', '清风DJ.js',
])

const abs = (p) => (typeof p === 'string' && p.startsWith('./') ? GAO_BASE + p.slice(2) : p)

// 线路脚本要不要走自己的域名代理。
// jsDelivr 在国内 4G 上拉 66KB 的 drpy2.min.js 经常超时，客户端表现就是
// 「列表能出、点进站点一直转圈」。走自己的域名（functions/api/tvbox-js.js 代理 + 边缘缓存）
// 能明显改善；想改回直连 jsDelivr，把 USE_PROXY 设成 false 即可。
const PUBLIC_BASE = 'https://api.073877.xyz'
const USE_PROXY = true

const jsUrl = (relPath) =>
  USE_PROXY ? `${PUBLIC_BASE}/api/tvbox-js?p=${encodeURIComponent(relPath)}` : GAO_BASE + relPath

// 源里的 api/ext 都是 './lib/xxx'、'./js/xxx' 这种相对路径
const scriptUrl = (p) => (typeof p === 'string' && p.startsWith('./') ? jsUrl(p.slice(2)) : p)

export async function buildTvboxConfig({ timeout = 20000 } = {}) {
  const ctl = AbortSignal.timeout ? AbortSignal.timeout(timeout) : undefined
  const res = await fetch(SRC, { signal: ctl })
  if (!res.ok) throw new Error(`拉取源配置失败：${res.status}`)
  const src = await res.json()

  const sites = (src.sites || [])
    .filter((s) => typeof s.api === 'string' && s.api.includes('drpy2.min.js'))
    .filter((s) => typeof s.ext === 'string' && s.ext.startsWith('./js/'))
    .filter((s) => !BLACKLIST.has(s.ext.slice(4)))
    .map((s) => {
      const out = { ...s }
      out.api = scriptUrl(s.api)
      out.ext = scriptUrl(s.ext)
      if (out.jar) out.jar = abs(out.jar)
      return out
    })

  if (!sites.length) throw new Error('源配置里没有可用的 drpy 线路')

  // key 必须全局唯一。TVBox / OK影视 的列表用 key 当 Compose 的 item key，
  // 源配置里出现同名站点（如「看了么」有两条）时，客户端会直接崩或整份配置读不出来。
  // 这里对重复的 key 加 #2 后缀，重复的 name 加空格数字，保证客户端能正常渲染。
  const keyCount = new Map()
  const nameCount = new Map()
  for (const s of sites) {
    const kc = keyCount.get(s.key) || 0
    keyCount.set(s.key, kc + 1)
    if (kc > 0) s.key = `${s.key}#${kc + 1}`

    const nc = nameCount.get(s.name) || 0
    nameCount.set(s.name, nc + 1)
    if (nc > 0) s.name = `${s.name} ${nc + 1}`
  }

  // 源里的解析项有几个是占位符（url: "Demo"），留着点开只会报错，剔掉
  const parses = (src.parses || []).filter(
    (p) => p && typeof p.url === 'string' && p.url.trim() && p.url.trim() !== 'Demo',
  )

  return {
    _comment:
      '拾光接口内置的 TVBox 配置：drpy 线路，脚本走自己的域名代理，不需要 spider jar。构建时自动生成，源地址见 scripts/tvbox-source.mjs',
    spider: '',
    // 源里的背景图挂在别人的 workers 域名上，国内常打不开，留空用客户端默认
    wallpaper: '',
    sites,
    lives: (src.lives || []).map((l) => ({ ...l, url: abs(l.url), api: abs(l.api) })),
    parses,
    flags: src.flags || [],
    rules: src.rules || [],
    ads: src.ads || [],
  }
}

// 单独跑：把结果写到 data/tvbox.json（仓库里放的是精简 fallback，跑这个会覆盖，注意别误提交）
if (import.meta.url === `file://${process.argv[1]}`) {
  const cfg = await buildTvboxConfig()
  const out = path.resolve(import.meta.dirname, '../data/tvbox.json')
  await fs.writeFile(out, JSON.stringify(cfg, null, 2))
  console.log(`线路 ${cfg.sites.length} 条 · 直播 ${cfg.lives.length} 条 · 解析 ${cfg.parses.length} 条 → ${out}`)
}
