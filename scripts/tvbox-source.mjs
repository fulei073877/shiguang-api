// scripts/tvbox-source.mjs —— TVBox 配置的取数逻辑
// 用法：由 build.mjs 在构建时调用；也可单独 node scripts/tvbox-source.mjs 看统计
//
// 线路分四层，按「广告少 → 兜底」的顺序排：
//   1. 官源（drpy 线路，名字带 [官]/[优]）：直接抓官方站点免费内容
//      —— 注意：只有央视频（CCTV）是官方流、没有贴片广告；优酷/腾讯/芒果/360kan 的免费片照样有贴片广告
//   2. 采集线路（type 1）：每天由 scripts/tvbox-lines.mjs 自动抓取 + 探活，快照在 data/tvbox-sites.json，只留几条兜底
//   3. 其余 drpy 脚本线路（type 3）：源站硬死的由快照里的 dropKeys 剔掉
//   4. csp 线路（走 tvbox/jar/pg.jar）：酷狗 / KTV / 音悦台
// 首条固定占用「拾光影库」这个品牌名（客户端把它当标题显示），快照缺失时回退 config 里手写的采集线路。

import fs from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const CONFIG = path.join(ROOT, 'tvbox', 'config.json')
const SNAPSHOT = path.join(ROOT, 'data', 'tvbox-sites.json')

const BRAND = '拾光影库'

// 官源优先级：真无广告的央视频系排最前，商业平台的免费片（有贴片广告）排后面
// 哔哩[官] 要用户自己填 Cookie、菜狗[官] 常被搜狗风控、虎牙是直播，都压在官源组末尾
const OFFICIAL_ORDER = [
  '央视大全[官]',
  '央视少儿[漫]',
  '央视大全[优]',
  '优酷[官]',
  '腾云驾雾[官]',
  '百忙无果[官]',
  '360影视[官]',
  '菜狗[官]',
  '哔哩影视[官]',
  '虎牙直播[官]',
]

// 线路显示名：只把脚本名换成干净的中文名，不写广告之类的后缀
const LABEL = {
  '央视少儿[漫]': '央视频·动画',
  '央视大全[优]': '央视频·备用',
  '优酷[官]': '优酷',
  '腾云驾雾[官]': '腾讯',
  '百忙无果[官]': '芒果',
  '360影视[官]': '360影视',
  '菜狗[官]': '搜狗影视',
  '哔哩影视[官]': 'B站',
  '虎牙直播[官]': '虎牙直播',
}

// 官方列表接口被站点自己下线、脚本层修不了的线路，直接不进配置（脚本文件留着，随时能开回来）
//   腾云驾雾[官] = 腾讯：v.qq.com/x/bu/pagesheet/list 已整站 404，网页改成动态渲染 + POST 签名接口，规则拿不到列表
//   360影视[官]  = 360：api.web.360kan.com/v1/list 已 404，只剩榜单和搜索
//   哔哩影视[官] = B站：列表要 Cookie + vmid，普通用户点开就是 404
const DEAD = new Set(['腾云驾雾[官]', '360影视[官]', '哔哩影视[官]'])

const isCms = (s) => String(s.key || '').startsWith('shiguang_cms_')
// 只有名字带 [官] 的才是官方站点源；[优] 里混着采集站，只有白名单里的央视分支算官源
const isOfficial = (s) => /\[官\]/.test(String(s.name || '')) || OFFICIAL_ORDER.includes(String(s.name || ''))
const isCsp = (s) => String(s.api || '').startsWith('csp_')

function officialRank(s) {
  const i = OFFICIAL_ORDER.indexOf(String(s.name || ''))
  return i === -1 ? 99 : i
}

export async function buildTvboxConfig() {
  const cfg = JSON.parse(await fs.readFile(CONFIG, 'utf8'))
  if (!Array.isArray(cfg.sites) || !cfg.sites.length) throw new Error('tvbox/config.json 里没有线路')

  let snap = null
  try { snap = JSON.parse(await fs.readFile(SNAPSHOT, 'utf8')) } catch {}

  const autoCms = snap && Array.isArray(snap.sites) && snap.sites.length ? snap.sites : null
  const drop = new Set(Array.isArray(snap?.dropKeys) ? snap.dropKeys : [])

  const cms = (autoCms || cfg.sites.filter(isCms)).map((s) => ({ ...s }))
  const rest = cfg.sites.filter((s) => !isCms(s) && !drop.has(s.key) && !DEAD.has(String(s.name)))

  // 官源：按 OFFICIAL_ORDER 排，未列进清单的 [官] 线路跟在后面
  const official = rest.filter(isOfficial).sort((a, b) => officialRank(a) - officialRank(b))
  const others = rest.filter((s) => !isOfficial(s) && !isCsp(s))
  const csp = rest.filter(isCsp)

  const sites = [...official, ...cms, ...others, ...csp]

  // 换个好认的显示名（原始名字留着，方便对照 tvbox/js 下的脚本）
  for (const s of sites) if (LABEL[s.name]) s.name = LABEL[s.name]

  // 首条占用品牌名：客户端把第一条线路的名字当标题显示，所以固定叫「拾光影库」
  if (sites.length) {
    for (const s of sites.slice(1)) if (s.name === BRAND) s.name = BRAND + '·采集'
    sites[0].name = BRAND
  }

  return { ...cfg, sites }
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
