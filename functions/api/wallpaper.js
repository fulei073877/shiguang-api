// functions/api/wallpaper.js
// 路由：/api/wallpaper              → 302 跳到一张随机壁纸，按访问设备自动选尺寸（手机→phone，电脑→PC）
//      /api/wallpaper?type=auto     → 同上，显式写 auto 也是自动
//      /api/wallpaper?type=pc       → 只从 PC 目录抽（横屏）
//      /api/wallpaper?type=phone    → 只从 phone 目录抽（竖屏）
//      /api/wallpaper?format=json   → {code:200, type:pc, dir:PC, device:desktop, total:286, url:https://..., thumb:https://...}
//      /api/wallpaper?refresh=1     → 跳过 10 分钟清单缓存立刻回源（图床刚传完图、想马上看到时用）
// 配置来源：仓库里的 data/site.json → image 块（改配置不用动代码）

// 兜底配置：读不到 site.json 时用这份，值与仓库里的 site.json 保持一致
const DEFAULT_IMAGE = {
  owner: 'fulei073877',
  repo: 'shiguang-images-hosting',
  branch: 'master',
  rule: 'https://cdn.073877.xyz/{{owner}}/{{repo}}/{{branch}}/{{path}}',
  fallbackRules: [
    'https://cdn.jsdelivr.net/gh/{{owner}}/{{repo}}@{{branch}}/{{path}}',
    'https://gcore.jsdelivr.net/gh/{{owner}}/{{repo}}@{{branch}}/{{path}}',
  ],
  dirs: { pc: 'PC', phone: 'phone' },
  ttl: 600,
}

const MAX_SIZE = 20 * 1024 * 1024 // 单张图建议 20MB 以内
const IMG_RE = /\.(jpe?g|png|webp|gif|avif)$/i
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

// 手机 / 平板 / 微信内置浏览器都归到「手机」，其余按电脑处理
const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|Windows Phone|MicroMessenger/i

// 同一实例内缓存配置，避免每个请求都去读 site.json
let cfgCache = null

async function resolveImage(origin) {
  if (cfgCache) return cfgCache
  let img = DEFAULT_IMAGE
  try {
    const res = await fetch(new URL('/data/site.json', origin))
    if (res.ok) {
      const site = await res.json()
      if (site && site.image) img = { ...DEFAULT_IMAGE, ...site.image }
    }
  } catch {}
  if (!img.rule || !img.dirs) img = DEFAULT_IMAGE
  cfgCache = img
  return img
}

// 用图床同款模板拼直链：占位符逐个替换，路径逐段编码（整串 encodeURI 会把 / 也吃掉）
function fill(rule, img, path) {
  return rule
    .split('{{owner}}').join(img.owner)
    .split('{{repo}}').join(img.repo)
    .split('{{branch}}').join(img.branch)
    .split('{{path}}').join(path)
}

function encodePath(file) {
  return file.split('/').map(encodeURIComponent).join('/')
}

// 选一条当前可用的规则，并顺手确认这张图真的能打开
// 顺序：KV 上次命中的规则 → 主规则 → 备胎；第一张打不开就换一张再试
async function resolveTarget(env, img, files) {
  const kv = env && env.SG_KV
  const rules = [img.rule, ...(img.fallbackRules || [])].filter(Boolean)
  let preferred = img.rule
  if (kv) preferred = (await kv.get('rule:active')) || img.rule
  const order = [preferred, ...rules.filter((r) => r !== preferred)]

  for (let attempt = 0; attempt < 2; attempt++) {
    const file = files[Math.floor(Math.random() * files.length)]
    const path = encodePath(file)
    for (const rule of order) {
      const url = fill(rule, img, path)
      try {
        const res = await fetch(url, { method: 'HEAD' })
        if (res.ok) {
          if (kv && rule !== preferred) await kv.put('rule:active', rule, { expirationTtl: 600 })
          return { file, url }
        }
      } catch {}
    }
  }

  // 两次都没探通（可能是网络抖动）：仍返回拼好的直链，交给浏览器去试，比直接 404 好
  const file = files[Math.floor(Math.random() * files.length)]
  return { file, url: fill(img.rule, img, encodePath(file)) }
}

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

// 清单取数优先级：内存/KV 缓存 → GitHub 原生文件树 → ungh 公开镜像 → 构建期快照 → jsDelivr 文件树
// 为什么不以 jsDelivr 为主：它对部分仓库的元数据会长期停留在旧快照（目录改名后就不认了），
// 结果就是「目录里有几百张图，接口只认得几十张」。
const memCache = new Map()

// GitHub 自己的 git/trees：目录改名、增删文件都能立刻反映
async function listFromGithub(img, dir) {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${img.owner}/${img.repo}/git/trees/${img.branch}?recursive=1`,
      { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'shiguang-api' } }
    )
    if (!res.ok) return []
    const data = await res.json()
    return (data.tree || [])
      .filter(
        (n) =>
          n.type === 'blob' &&
          n.path.startsWith(dir + '/') &&
          IMG_RE.test(n.path) &&
          (n.size || 0) <= MAX_SIZE
      )
      .map((n) => n.path)
  } catch {
    return []
  }
}

// ungh.cc 把 GitHub 文件树转成公开 JSON，不受匿名额度限制；GitHub 直连打满时先用它
async function listFromUngh(img, dir) {
  try {
    const res = await fetch(`https://ungh.cc/repos/${img.owner}/${img.repo}/files/${img.branch}`, {
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return []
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
  } catch {
    return []
  }
}

async function listFromJsdelivr(img, dir) {
  try {
    const res = await fetch(
      `https://data.jsdelivr.com/v1/packages/gh/${img.owner}/${img.repo}@${img.branch}`,
      { headers: { Accept: 'application/json' } }
    )
    if (!res.ok) return []
    return collect(await res.json(), dir)
  } catch {
    return []
  }
}

async function listFromSnapshot(origin, dir) {
  try {
    const snap = await fetch(`${origin}/manifest/${encodeURIComponent(dir)}.json`)
    if (!snap.ok) return []
    return (await snap.json()).files || []
  } catch {
    return []
  }
}

async function getFiles(env, img, dir, origin, force = false) {
  const kv = env && env.SG_KV
  const key = `list:${img.branch}:${dir}`
  const now = Date.now()
  const ttlMs = (img.ttl || 600) * 1000

  if (force) {
    // ?refresh=1：图床刚加了图、想立刻看到时用，跳过内存与 KV 缓存直接回源
    memCache.delete(key)
    if (kv) {
      try {
        await kv.delete(key)
      } catch {}
    }
  } else {
    const mem = memCache.get(key)
    if (mem && now - mem.t < ttlMs && mem.files && mem.files.length) return mem.files

    if (kv) {
      const hit = await kv.get(key, { type: 'json' })
      if (hit && now - hit.t < ttlMs && hit.files && hit.files.length) {
        memCache.set(key, hit)
        return hit.files
      }
    }
  }

  let files = await listFromGithub(img, dir)
  // GitHub 匿名接口是 60 次/小时/IP，云函数共享出口经常打满 → 换公共镜像，再退回同源构建快照
  if (!files.length) files = await listFromUngh(img, dir)
  if (!files.length) files = await listFromSnapshot(origin, dir)
  if (!files.length) files = await listFromJsdelivr(img, dir)

  if (files.length) {
    const entry = { t: now, files }
    memCache.set(key, entry)
    if (kv) await kv.put(key, JSON.stringify(entry))
  }
  return files
}

// 图床原图的 GitHub 原始地址：缩放代理只认 github 域名，.xyz 域名会被它拦掉
function rawUrl(img, file) {
  return `https://raw.githubusercontent.com/${img.owner}/${img.repo}/${img.branch}/${encodePath(file)}`
}

// 本站页面里的预览图走图片代理：1200 宽 webp，体积约为原图的 1/4，首屏快 3~4 倍。
// default 参数兜底：代理出错时直接 302 回原图，不会白屏。
function previewUrl(img, file, fallback) {
  const src = encodeURIComponent(rawUrl(img, file).replace('https://', ''))
  return `https://wsrv.nl/?url=${src}&w=1200&output=webp&q=80&default=${encodeURIComponent(fallback)}`
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      Vary: 'User-Agent',
      ...extra,
    },
  })
}

// ---------- IP 限流 ----------
// 边缘函数是多实例执行的，纯内存计数只对「打在同一实例」的请求有效（实测分散到多节点就挡不住）。
// 所以：绑了 KV 就按分钟窗口在 KV 里计数，跨实例生效；没绑就退回内存计数，聊胜于无。
const RATE = { windowMs: 60000, max: 120 }
const hits = new Map()

function limited(ip) {
  if (!ip) return false
  const now = Date.now()
  const rec = hits.get(ip)
  if (!rec || now - rec.t > RATE.windowMs) {
    hits.set(ip, { t: now, n: 1 })
    // 顺手清掉过期记录，别让 Map 一直涨
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (now - v.t > RATE.windowMs) hits.delete(k)
    }
    return false
  }
  rec.n += 1
  return rec.n > RATE.max
}

function clientIp(request) {
  const h = request.headers
  const fwd = h.get('cf-connecting-ip') || h.get('x-forwarded-for') || h.get('x-real-ip') || ''
  return fwd.split(',')[0].trim()
}

// 有 KV：按 IP + 分钟窗口计数，所有实例读到同一份数；没 KV：走内存
async function overLimit(env, ip) {
  if (!ip) return false
  const kv = env && env.SG_KV
  if (!kv) return limited(ip)
  try {
    const key = `rl:${ip}:${Math.floor(Date.now() / RATE.windowMs)}`
    const n = Number((await kv.get(key)) || 0)
    if (n >= RATE.max) return true
    await kv.put(key, String(n + 1), { expirationTtl: 120 })
    return false
  } catch {
    // KV 抖动不能把正常请求打死，退回内存计数
    return limited(ip)
  }
}

export async function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  // 每人每分钟 120 次足够任何正常用法，超了直接 429，别把上游额度刷光
  if (await overLimit(env, clientIp(request))) {
    return json({ code: 429, msg: 'too many requests, slow down' }, 429, { 'Retry-After': '60' })
  }

  const url = new URL(request.url)
  const asked = (url.searchParams.get('type') || 'auto').trim().toLowerCase()
  const img = await resolveImage(url.origin)

  // 先算设备：手机/平板 → phone，其余 → pc
  const mobile = MOBILE_UA.test(request.headers.get('user-agent') || '')
  const device = mobile ? 'mobile' : 'desktop'

  // 自动适配时按设备落在 pc / phone 上；显式指定的类型照办
  const type = asked === 'auto' ? (mobile ? 'phone' : 'pc') : asked
  const dir = img.dirs[type]

  // 目录没配就明确 404，不回退到别的类型，免得调用方以为拿到了对应尺寸的图
  if (!dir) return json({ code: 404, msg: `unknown type: ${type}` }, 404)

  const files = await getFiles(env, img, dir, url.origin, url.searchParams.get('refresh') === '1')

  if (!files.length) return json({ code: 404, msg: `empty: ${dir}` }, 404)

  const { file, url: target } = await resolveTarget(env, img, files)

  if (url.searchParams.get('format') === 'json') {
    const body = {
      code: 200,
      type,
      dir,
      device,
      total: files.length,
      file: file.split('/').pop(),
      url: target,
      thumb: previewUrl(img, file, target),
    }
    return json(body)
  }

  // 本站页面里的 <img> 会带 Referer：这类请求给缩略图，体积小 3/4，首屏不用等十几秒。
  // 外部直接调接口（浏览器地址栏、TVBox、脚本）没有本站 Referer，一律给原图，接口语义不变。
  const ref = request.headers.get('referer') || ''
  const fromSite =
    ref === 'https://api.073877.xyz' ||
    ref.startsWith('https://api.073877.xyz/') ||
    ref === 'http://api.073877.xyz' ||
    ref.startsWith('http://api.073877.xyz/')
  const location = fromSite ? previewUrl(img, file, target) : target

  // 302 必须 no-store：带缓存的话 CDN 会把某一张固定下来，「随机」就名存实亡
  // Vary: User-Agent 让「按设备自动适配」的缓存按设备分开
  return new Response(null, {
    status: 302,
    headers: { ...CORS, Location: location, 'Cache-Control': 'no-store, max-age=0', Vary: 'User-Agent' },
  })
}
