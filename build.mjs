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

// 拉一次全量文件树（失败不阻断构建）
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
  let files = tree ? collect(tree, dir) : []

  if (files.length) {
    // 拉到新清单：更新仓库里的缓存，下次构建即使断网也有数据
    await writeFile(
      cacheFile,
      JSON.stringify({ dir, count: files.length, updated: new Date().toISOString(), files }, null, 2)
    )
  } else {
    // 没拉到：退回上次缓存
    try {
      const cached = JSON.parse(await readFile(cacheFile, 'utf8'))
      files = cached.files || []
      console.warn(`⚠️ ${dir} 本次没拿到新清单，使用缓存 ${files.length} 张（${cached.updated || '时间未知'}）`)
    } catch {
      console.warn(`⚠️ ${dir} 没有缓存也没有新清单，接口会回退到运行时实时拉取`)
    }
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

// TVBox 配置：构建时按源拉一次，生成完整版（200+ 条线路）；
// 拉不到就用仓库里 data/tvbox.json 那份精简 fallback，构建不因此失败
try {
  const cfg = await buildTvboxConfig()
  await writeFile(path.join(OUT, 'data', 'tvbox.json'), JSON.stringify(cfg))
  console.log(`✅ TVBox 配置生成：${cfg.sites.length} 条线路 / ${cfg.lives.length} 条直播 / ${cfg.parses.length} 个解析`)
} catch (e) {
  console.warn('⚠️ TVBox 配置拉取失败，使用仓库内 fallback：', e.message)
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
