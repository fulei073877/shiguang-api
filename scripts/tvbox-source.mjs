// scripts/tvbox-source.mjs —— TVBox 配置的取数逻辑
// 用法：由 build.mjs 在构建时调用；也可单独 node scripts/tvbox-source.mjs 看统计
//
// 现在的配置是「自带」的：线路脚本、drpy2.min.js、爬虫 jar 全在仓库 tvbox/ 目录里，
// 配置里的地址已经写成 https://api.073877.xyz/tvbox/… 的绝对地址，
// 不再依赖 jsDelivr、也不会在构建时被上游覆盖。改线路就直接改 tvbox/config.json。

import fs from 'node:fs/promises'
import path from 'node:path'

const CONFIG = path.resolve(import.meta.dirname, '../tvbox/config.json')

export async function buildTvboxConfig() {
  const raw = await fs.readFile(CONFIG, 'utf8')
  const cfg = JSON.parse(raw)
  if (!Array.isArray(cfg.sites) || !cfg.sites.length) throw new Error('tvbox/config.json 里没有线路')
  return cfg
}

// 单独跑：只打印统计，不改任何文件
if (import.meta.url === `file://${process.argv[1]}`) {
  const cfg = await buildTvboxConfig()
  const csp = cfg.sites.filter((s) => String(s.api || '').startsWith('csp_')).length
  console.log(
    `线路 ${cfg.sites.length} 条（drpy ${cfg.sites.length - csp} / csp ${csp}）· 直播 ${(cfg.lives || []).length} 条 · 解析 ${(cfg.parses || []).length} 条 · 广告规则 ${(cfg.ads || []).length} 条`
  )
  console.log(`配置文件：${CONFIG}`)
}
