// make-preview.mjs —— 把整站打包成一个自包含 HTML，用来给别人看 UI（不依赖 EdgeOne 函数）
// 用法：node scripts/make-preview.mjs
// 产物：拾光接口-预览.html（单文件，可直接双击打开或发布成在线页面）
// 说明：只有首页一套 main；接口数据用内联的 site.json 喂给 app.js。
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const json = (p) => JSON.parse(read(p))

const css = ['tokens', 'layout', 'components'].map((n) => read(`styles/${n}.css`)).join('\n\n')
const appjs = read('js/app.js')
const site = json('data/site.json')
const quotes = json('data/quotes.json')
const manifest = json('manifest-cache/PC.json')

// ---- 预览用壁纸：直接取图床仓库里的真实图片（jsDelivr 直链，与正式站同一套地址） ----
const CDN = 'https://cdn.jsdelivr.net/gh/fulei073877/shiguang-images-hosting@master/'
const files = manifest.files.filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
const pick = (i) => CDN + files[i % files.length].split('/').map(encodeURIComponent).join('/')

site.background = { endpoint: pick(6) }

// ---- logo 内联成 data URI，单文件不依赖外部资源 ----
const b64 = (p) => fs.readFileSync(path.join(root, p)).toString('base64')
const logoSrc = `data:image/png;base64,${b64('logo/logo-512.png')}`
const favSrc = `data:image/png;base64,${b64('logo/favicon-32.png')}`

// 单文件里没有 /about.html，页脚那条改成指向线上站点
site.footer = site.footer || {}
site.footer.links = (site.footer.links || []).map((l) =>
  /^\/about/.test(l.url || '') ? { text: l.text, url: 'https://api.073877.xyz/about.html' } : l
)

let body = read('index.html').split('<body>')[1].split('</body>')[0]
body = body
  .replace(/<script src="\/js\/app\.js" defer><\/script>/, '')
  .replaceAll('/logo/logo-512.png', logoSrc)
  .replaceAll('/logo/favicon-32.png', favSrc)
  .replaceAll('/logo/logo.svg', logoSrc)
  .replaceAll('/logo/favicon.svg', favSrc)

// ---- mock：把函数接口换成本地数据，静态托管也能看到真实观感 ----
const mock = `
window.__API_BASE__ = 'https://api.073877.xyz'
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
// 单文件预览里站内跳转（/about.html 之外的都是复制目标）不真跳页
document.addEventListener('click', (e) => {
  const a = e.target && e.target.closest ? e.target.closest('a[href^="/"]') : null
  if (a) e.preventDefault()
})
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
[hidden] { display: none !important; }
</style>
</head>
<body>
${body}
<script>${mock}</script>
<script>${appjs}</script>
</body>
</html>
`

const out = path.join(root, '拾光接口-预览.html')
fs.writeFileSync(out, html)
console.log(`已生成 ${out}（${(Buffer.byteLength(html) / 1024).toFixed(0)} KB）`)
