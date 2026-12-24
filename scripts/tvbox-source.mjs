// scripts/tvbox-source.mjs —— TVBox 配置的取数逻辑
// 用法：由 build.mjs 在构建时调用；也可单独 node scripts/tvbox-source.mjs 看统计
//
// 线路分三层：
//   1. 采集线路（type 1）：每天由 scripts/tvbox-lines.mjs 自动抓取 + 探活，快照在 data/tvbox-sites.json
//   2. drpy 脚本线路（type 3）：脚本与 drpy2 引擎都在仓库 tvbox/ 下，源站硬死的由快照里的 dropKeys 剔掉
//   3. csp 线路（走 tvbox/jar/pg.jar）：酷狗 / KTV / 音悦台
// 快照缺失时回退用 tvbox/config.json 里手写的采集线路，保证构建永远有线路可用。

import fs from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const CONFIG = path.join(ROOT, 'tvbox', 'config.json')
const SNAPSHOT = path.join(ROOT, 'data', 'tvbox-sites.json')

const isCms = (s) => String(s.key || '').startsWith('shiguang_cms_')

export async function buildTvboxConfig() {
  const cfg = JSON.parse(await fs.readFile(CONFIG, 'utf8'))
  if (!Array.isArray(cfg.sites) || !cfg.sites.length) throw new Error('tvbox/config.json 里没有线路')

  let snap = null
  try { snap = JSON.parse(await fs.readFile(SNAPSHOT, 'utf8')) } catch {}

  const autoCms = snap && Array.isArray(snap.sites) && snap.sites.length ? snap.sites : null
  const drop = new Set(Array.isArray(snap?.dropKeys) ? snap.dropKeys : [])

  const cms = autoCms || cfg.sites.filter(isCms)
  const rest = cfg.sites.filter((s) => !isCms(s) && !drop.has(s.key))

  return { ...cfg, sites: [...cms, ...rest] }
}

// 单独跑：只打印统计，不改任何文件
if ((process.argv[1] || '').endsWith('tvbox-source.mjs')) {
  const cfg = await buildTvboxConfig()
  const cms = cfg.sites.filter((s) => s.type === 1).length
  const csp = cfg.sites.filter((s) => String(s.api || '').startsWith('csp_')).length
  const drpy = cfg.sites.filter((s) => String(s.api || '').includes('drpy2')).length
  console.log(
    `线路 ${cfg.sites.length} 条（采集 ${cms} / drpy ${drpy} / csp ${csp}）· 直播 ${(cfg.lives || []).length} 条 · 解析 ${(cfg.parses || []).length} 条 · 广告规则 ${(cfg.ads || []).length} 条`
  )
  console.log(`首条：${cfg.sites[0].name} → ${cfg.sites[0].api}`)
  console.log(`配置文件：${CONFIG}`)
}
