// build.mjs —— 构建站点：静态资源进 dist/，同时生成图片清单快照
// 图片本体不在本仓库，清单在构建时从图床仓库拉一次；拉不到就用上次的缓存
// 本地验证：node build.mjs

import { readFile, writeFile, mkdir, cp, rm, readdir } from 'node:fs/promises'
import path from 'node:path'
import { buildTvboxConfig } from './scripts/tvbox-source.mjs'

const ROOT = process.cwd()
const OUT = path.join(ROOT, 'dist')
const DATA_DIR = path.join(ROOT, 'data')
const CACHE_DIR = path.join(ROOT, 'manifest-cache')

const IMG_RE = /\.(jpe?g|png|webp|gif|avif)$/i
const MAX_SIZE = 20 * 1024 * 1024

// MoonTV / LunaTV v2 的「配置订阅」要的是 Base58 编码后的 JSON 文本，
// 字母表是比特币那套（去掉了 0 O I l），解码后就是标准 config.json
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function base58Encode(bytes) {
  let n = 0n
  for (const b of bytes) n = n * 256n + BigInt(b)
  let out = ''
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out
    n /= 58n
  }
  for (const b of bytes) {
    if (b !== 0) break
    out = '1' + out
  }
  return out || '1'
}

const site = JSON.parse(await readFile(path.join(DATA_DIR, 'site.json'), 'utf8'))
const img = site.image || {}
const dirs = img.dirs || {}

// 清理旧产物
await rm(OUT, { recursive: true, force: true })
await mkdir(path.join(OUT, 'manifest'), { recursive: true })
await mkdir(CACHE_DIR, { recursive: true })

// 把 jsDelivr 文件树摊平，只留目标目录下的图片
function collect(tree, dir) {
  const out = []
  const walk = (node, prefix) => {
    for (const f of node.files || []) {
      const p = prefix ? `${prefix}/${f.name}` : f.name
      if (f.type === 'directory') walk(f, p)
      else if (p.startsWith(dir + '/') && IMG_RE.test(f.name) && (f.size || 0) <= MAX_SIZE) out.push(p)
    }
  }
  walk(tree, '')
  return out
}

// 主来源：GitHub 自己的 git/trees（目录改名、增删文件都能立刻反映）
// 次来源：ungh.cc 的公开镜像（GitHub 匿名额度打满时用它，数据同样是实时文件树）
// 三来源：jsDelivr 文件树——它对部分仓库的元数据会长期停留在旧快照，只能垫底
async function fetchGithubFiles(dir) {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${img.owner}/${img.repo}/git/trees/${img.branch}?recursive=1`,
      { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'shiguang-api-build' } }
    )
    if (!res.ok) {
      console.warn(`⚠️ GitHub 文件树返回 ${res.status}，改用备用清单`)
      return []
    }
    const data = await res.json()
    if (data.truncated) console.warn('⚠️ GitHub 文件树被截断，这次清单可能不全')
    return (data.tree || [])
      .filter(
        (n) =>
          n.type === 'blob' &&
          n.path.startsWith(dir + '/') &&
          IMG_RE.test(n.path) &&
          (n.size || 0) <= MAX_SIZE
      )
      .map((n) => n.path)
  } catch (e) {
    console.warn('⚠️ 拉取 GitHub 文件树失败：', e.message)
    return []
  }
}

async function fetchUnghFiles(dir) {
  try {
    const res = await fetch(`https://ungh.cc/repos/${img.owner}/${img.repo}/files/${img.branch}`, {
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) {
      console.warn(`⚠️ ungh 镜像返回 ${res.status}`)
      return []
    }
    const data = await res.json()
    return (data.files || [])
      .filter(
        (n) =>
          typeof n.path === 'string' &&
          n.path.startsWith(dir + '/') &&
          IMG_RE.test(n.path) &&
          (n.size || 0) <= MAX_SIZE
      )
      .map((n) => n.path)
  } catch (e) {
    console.warn('⚠️ 拉取 ungh 镜像失败：', e.message)
    return []
  }
}

let tree = null
try {
  const res = await fetch(
    `https://data.jsdelivr.com/v1/packages/gh/${img.owner}/${img.repo}@${img.branch}`,
    { headers: { Accept: 'application/json' } }
  )
  if (res.ok) tree = await res.json()
  else console.warn(`⚠️ 图床清单返回 ${res.status}，这次用缓存快照`)
} catch (e) {
  console.warn('⚠️ 拉取图床清单失败，这次用缓存快照：', e.message)
}

const summary = []

for (const [type, dir] of Object.entries(dirs)) {
  const cacheFile = path.join(CACHE_DIR, `${dir}.json`)
  let files = await fetchGithubFiles(dir)
  if (!files.length) files = await fetchUnghFiles(dir)
  let usedCache = false
  let fromJsdelivr = false

  if (!files.length) {
    // GitHub 不可用（常见原因：共享出口 IP 打满匿名额度 60 次/小时）→ 先用上次构建的真实快照；
    // jsDelivr 的元数据会长期停在旧快照（目录改名后就不认了），只能垫底
    try {
      const cached = JSON.parse(await readFile(cacheFile, 'utf8'))
      files = cached.files || []
      usedCache = true
      console.warn(
        `⚠️ ${dir} 本次没拿到 GitHub 清单，使用构建快照 ${files.length} 张（${cached.updated || '时间未知'}）`
      )
    } catch {
      console.warn(`⚠️ ${dir} 没有构建快照`)
    }
  }

  if (!files.length && tree) {
    files = collect(tree, dir)
    // jsDelivr 的元数据会长期停在旧快照（PC 缓存曾被它写坏成 23 张），
    // 所以它只算本次的可用清单，绝不回写缓存
    fromJsdelivr = files.length > 0
    if (fromJsdelivr) console.warn(`⚠️ ${dir} 用的是 jsDelivr 快照 ${files.length} 张，本次不更新缓存`)
  }

  // 构建快照与 jsDelivr 谁多信谁：旧目录时代留下的快照可能只有真清单的零头，
  // 不能让它把更大的一份盖掉（PC 曾因缓存只剩 23 张）
  if (usedCache && tree) {
    const alt = collect(tree, dir)
    if (alt.length > files.length * 1.5) {
      console.warn(`⚠️ ${dir} 构建快照 ${files.length} 张、jsDelivr ${alt.length} 张，改用后者（不回写缓存）`)
      files = alt
      usedCache = false
      fromJsdelivr = true
    }
  }

  if (!files.length) console.warn(`⚠️ ${dir} 完全没有清单，接口会回退到运行时实时拉取`)

  if (files.length && !usedCache && !fromJsdelivr) {
    // 拉到新清单：更新仓库里的缓存，下次构建即使上游全挂也有正确数据
    await writeFile(
      cacheFile,
      JSON.stringify({ dir, count: files.length, updated: new Date().toISOString(), files }, null, 2)
    )
  }

  await writeFile(
    path.join(OUT, 'manifest', `${dir}.json`),
    JSON.stringify({ dir, count: files.length, updated: new Date().toISOString(), files })
  )
  summary.push({ type, dir, count: files.length })
}

// 说明：目录名直接当文件名（PC.json / phone.json），请求侧用 encodeURIComponent 编码，
// 静态服务器解码后正好对上；不要给文件起成 %E5%A3%81… 这种名字，线上会 404

// 静态资源
await cp(path.join(ROOT, 'styles'), path.join(OUT, 'styles'), { recursive: true })
await cp(path.join(ROOT, 'js'), path.join(OUT, 'js'), { recursive: true })
await cp(path.join(ROOT, 'logo'), path.join(OUT, 'logo'), { recursive: true })
await cp(DATA_DIR, path.join(OUT, 'data'), { recursive: true })

// 先抓一轮公开聚合配置（MoonTV 与 TVBox 线路共用这份源池）；抓不到就只用手工源，不阻塞构建
try {
  const { fetchSeeds } = await import('./scripts/fetch-seeds.mjs')
  await fetchSeeds()
} catch (e) {
  console.warn('⚠️ 自动抓取源列表失败，本次只用手工源：', e.message)
}

// TVBox：tvbox/ 整份自带（脚本、drpy2、jar），线路清单每天自动抓取 + 探活
// 采集线路来自 data/tvbox-sites.json 快照；tvbox/config.json 里只留 csp 与 drpy 脚本线路当底
await cp(path.join(ROOT, 'tvbox'), path.join(OUT, 'tvbox'), { recursive: true })
try {
  const { refreshTvboxSites } = await import('./scripts/tvbox-lines.mjs')
  await refreshTvboxSites()
} catch (e) {
  console.warn('⚠️ TVBox 线路自动刷新失败，沿用上一版快照：', e.message)
}
try {
  const cfg = await buildTvboxConfig()
  await writeFile(path.join(OUT, 'data', 'tvbox.json'), JSON.stringify(cfg))
  console.log(
    `✅ TVBox 配置：${cfg.sites?.length || 0} 条线路 / ${cfg.lives?.length || 0} 条直播 / ${cfg.parses?.length || 0} 个解析（含脚本目录 tvbox/）`
  )
} catch (e) {
  console.warn('⚠️ TVBox 配置读取失败：', e.message)
}

// MoonTV 配置：构建时把采集站探活结果写成静态快照，
// /api/moontv 直接读这份，秒回，避免客户端拉取时超时报「拉取错误」
try {
  const { probeMoontv } = await import('./scripts/moontv-probe.mjs')
  const status = await probeMoontv()
  await writeFile(path.join(OUT, 'data', 'moontv-status.json'), JSON.stringify(status))

  // 顺便生成「成品配置」：筛选后的标准 MoonTV config，纯静态文件，
  // 客户端可以直接填 /moontv.json，不经过边缘函数，最快也最稳
  // 源太多会把客户端搜索拖慢，按能取到的片数排序取前 60 个
  const alive = status.sites.filter((s) => s.ok).sort((a, b) => (b.count || 0) - (a.count || 0))
  let useList = alive.length >= 2 ? alive : status.sites

  // 兜底：构建机的出口 IP 会被不少采集站拒绝，某次探活结果明显偏少时，
  // 把上一版已发布的源并回来，保证订阅只会变多不会变少
  let prevApi = {}
  try {
    const prevCfg = JSON.parse(await readFile(path.join(ROOT, 'data', 'moontv-config.json'), 'utf8'))
    prevApi = prevCfg.api_site || {}
  } catch {}
  const prevList = Object.entries(prevApi).map(([key, v]) => ({ key, name: v.name, api: v.api, ok: true, count: 0, status: 'carried' }))
  if (prevList.length && alive.length < prevList.length * 0.8) {
    const have = new Set(useList.map((s) => s.api))
    const carried = prevList.filter((p) => !have.has(p.api))
    useList = useList.concat(carried)
    console.log(`   本次只探到 ${alive.length} 个，并入上版 ${carried.length} 个源保证不下滑`)
  }

  useList = useList.slice(0, 60)
  const apiSite = {}
  for (const s of useList) apiSite[s.key] = { api: s.api, name: s.name }
  const finalCfg = { cache_time: 7200, api_site: apiSite }
  const body = JSON.stringify(finalCfg, null, 2)
  await writeFile(path.join(OUT, 'moontv.json'), body)
  await writeFile(path.join(OUT, 'data', 'moontv-config.json'), JSON.stringify(finalCfg))
  // 订阅地址：MoonTV / LunaTV v2 的「配置订阅」只认 Base58 编码后的 JSON 文本
  const b58 = base58Encode(Buffer.from(JSON.stringify(finalCfg), 'utf8'))
  await writeFile(path.join(OUT, 'moontv.txt'), b58)
  console.log(`   Base58 订阅已生成：${b58.length} 字符`)
  console.log(`✅ MoonTV 探活快照：${status.alive}/${status.total} 可用，静态配置下发 ${useList.length} 个源`)
} catch (e) {
  console.warn('⚠️ MoonTV 探活失败，接口回退到运行时实时探活：', e.message)
}

for (const f of await readdir(ROOT)) {
  if (f.endsWith('.html') || f === 'robots.txt' || f === '_headers') {
    await cp(path.join(ROOT, f), path.join(OUT, f))
  }
}

await writeFile(
  path.join(OUT, 'manifest', 'index.json'),
  JSON.stringify({ updated: new Date().toISOString(), items: summary }, null, 2)
)

const total = summary.reduce((n, s) => n + s.count, 0)
console.log('✅ 构建完成：', summary.map((s) => `${s.type}(${s.dir}) ${s.count} 张`).join(' / '))
console.log(`   图片合计 ${total} 张；产物在 dist/，图片只存路径不存文件`)
