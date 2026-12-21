// make-preview.mjs —— 把整站打包成一个自包含 HTML，用来给别人看 UI（不依赖 EdgeOne 函数）
// 用法：node scripts/make-preview.mjs
// 产物：拾光接口-预览.html（单文件，可直接双击打开或发布成在线页面）
// 说明：首页与全部接口页两套 main 同时内联，用 hash（#/all）切换显示。
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const json = (p) => JSON.parse(read(p))

const css = ['tokens', 'layout', 'components', 'endpoints'].map((n) => read(`styles/${n}.css`)).join('\n\n')
const appjs = read('js/app.js')
const site = json('data/site.json')
const quotes = json('data/quotes.json')
const manifest = json('manifest-cache/PC.json')

// ---- 预览用壁纸：直接取图床仓库里的真实图片（jsDelivr 直链，与正式站同一套地址） ----
const CDN = 'https://cdn.jsdelivr.net/gh/fulei073877/shiguang-images-hosting@master/'
const files = manifest.files.filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
const pick = (i) => CDN + files[i % files.length].split('/').map(encodeURIComponent).join('/')

site.background = { endpoint: pick(6) }
for (const g of site.groups) {
  if (g.preview) g.preview = pick(15)
}

// ---- logo 内联成 data URI，单文件不依赖外部资源 ----
const b64 = (p) => fs.readFileSync(path.join(root, p)).toString('base64')
const logoSrc = `data:image/png;base64,${b64('logo/logo-512.png')}`
const favSrc = `data:image/png;base64,${b64('logo/favicon-32.png')}`

// ---- 两个页面各自的 main，原样搬进来 ----
const grabMain = (file, id, hidden) => {
  const html = read(file)
  const m = html.match(/<main class="(?:wrap|home)">[\s\S]*?<\/main>/)
  if (!m) throw new Error(`${file} 里没找到 <main class="wrap|home">`)
  const raw = m[0]
  const tagged = raw.replace(/<main class="(wrap|home)">/, (all, cls) => `<main class="${cls}" id="${id}"${hidden ? ' hidden' : ''}>`)
  return { raw, tagged }
}
const home = grabMain('index.html', 'mainHome', false)
const api = grabMain('endpoints.html', 'mainApi', true)

// ---- 顶栏搜索：只在接口页显示（CSS 由 body[data-page="endpoints"] 控制） ----
const navSearch = `    <div class="nav__search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>
      </svg>
      <input id="search" type="search" placeholder="搜索接口名称或路径" autocomplete="off" spellcheck="false">
    </div>
`

let body = read('index.html').split('<body>')[1].split('</body>')[0]
// 先合并两个 main（此时还没替换 logo / 链接，才能和 home.raw 精确匹配），再统一替换资源
body = body
  .replace(home.raw, `${home.tagged}\n\n${api.tagged}`)
  .replace(/<script src="\/js\/app\.js" defer><\/script>/, '')
  .replaceAll('/logo/logo-512.png', logoSrc)
  .replaceAll('/logo/favicon-32.png', favSrc)
  .replaceAll('/logo/logo.svg', logoSrc)
  .replaceAll('/logo/favicon.svg', favSrc)
  .replaceAll('href="/endpoints.html"', 'href="#/all"')
  .replace('<nav class="nav__links">', `${navSearch}    <nav class="nav__links">`)
  .replace('<nav class="nav__links">', '<nav class="nav__links"><a href="#/all" id="previewSwitch">全部接口</a>')

// ---- mock：把函数接口换成本地数据，静态托管也能看到真实观感 ----
const mock = `
window.__API_BASE__ = 'https://api.073877.xyz'
window.__PREVIEW_ROUTE__ = true
const PREVIEW_SITE = ${JSON.stringify(site)}
const PREVIEW_QUOTES = ${JSON.stringify(quotes)}
const __realFetch = window.fetch ? window.fetch.bind(window) : null
window.fetch = function (input, init) {
  const url = typeof input === 'string' ? input : (input && input.url) || ''
  const reply = (obj) => Promise.resolve(new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  if (url.indexOf('/data/site.json') > -1) return reply(PREVIEW_SITE)
  if (url.indexOf('/api/quote') > -1) {
    const q = PREVIEW_QUOTES[Math.floor(Math.random() * PREVIEW_QUOTES.length)]
    if (url.indexOf('plain=1') > -1) {
      return Promise.resolve(new Response(q.text, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))
    }
    return reply({ code: 200, data: q.text, from: q.from, total: PREVIEW_QUOTES.length })
  }
  return __realFetch ? __realFetch(input, init) : reply({})
}
`

// ---- 首页 / 全部接口 两个视图切换 ----
const router = `
const previewRoute = async () => {
  const parts = location.hash.replace(/^#\\/?/, '').split('/')
  const isAll = parts[0] === 'all'
  document.body.dataset.page = isAll ? 'endpoints' : 'home'
  const home = document.getElementById('mainHome')
  const api = document.getElementById('mainApi')
  if (home) home.hidden = isAll
  if (api) api.hidden = !isAll
  const link = document.getElementById('previewSwitch')
  if (link) {
    link.textContent = isAll ? '返回首页' : '全部接口'
    link.href = isAll ? '#/' : '#/all'
  }
  if (isAll) window.scrollTo(0, 0)
  await boot()
  // #/all/<分类>：boot 渲染完直接点开左侧对应分类
  const wantGroup = isAll ? parts[1] : ''
  if (!wantGroup) return
  const groupBtn = document.querySelector('.side__item[data-group="' + wantGroup + '"]')
  if (groupBtn) groupBtn.click()
}
// 页脚里的「全部接口」是运行时渲染的，改成 hash 路由而不是跳真页面
document.addEventListener('click', (e) => {
  const a = e.target && e.target.closest ? e.target.closest('.foot__links a') : null
  if (!a) return
  const href = a.getAttribute('href') || ''
  if (href === '/endpoints.html' || href === '/') {
    e.preventDefault()
    location.hash = href === '/' ? '#/' : '#/all'
  }
})
window.addEventListener('hashchange', previewRoute)
if (location.hash) previewRoute()
`

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>拾光接口 · 预览</title>
<meta name="theme-color" content="#0b0f1a">
<link rel="icon" href="${favSrc}" sizes="32x32">
<style>
${css}
/* 预览页在同一份文档里切换两个 main，hidden 必须真的隐藏 */
[hidden] { display: none !important; }
</style>
</head>
<body>
${body}
<script>${mock}</script>
<script>${appjs}</script>
<script>${router}</script>
</body>
</html>
`

const out = path.join(root, '拾光接口-预览.html')
fs.writeFileSync(out, html)
console.log(`已生成 ${out}（${(Buffer.byteLength(html) / 1024).toFixed(0)} KB）`)
