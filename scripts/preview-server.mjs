// scripts/preview-server.mjs —— 本地预览：静态资源 + 真的跑一遍边缘函数
// 用法：node build.mjs && node scripts/preview-server.mjs  然后打开 http://localhost:8080
// 只用来看效果和调样式，不参与线上构建

import http from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(HERE, '..', 'dist')
const PORT = Number(process.env.PORT || 8080)

// 与 functions/api 下的文件名一一对应
const routes = {
  '/api/wallpaper': '../functions/api/wallpaper.js',
  '/api/quote': '../functions/api/quote.js',
  '/api/joke': '../functions/api/joke.js',
  '/api/humor': '../functions/api/humor.js',
  '/api/tvbox': '../functions/api/tvbox.js',
  '/api/iptv': '../functions/api/iptv.js',
  '/api/hits': '../functions/api/hits.js',
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.jar': 'application/java-archive',
}

const server = http.createServer(async (req, res) => {
  res.on('error', () => {})
  const url = new URL(req.url, `http://localhost:${PORT}`)
  const pathname = decodeURIComponent(url.pathname)

  // 1. 接口：走真实函数
  const modPath = routes[pathname]
  if (modPath) {
    try {
      const mod = await import(new URL(modPath, import.meta.url).href)
      // 把浏览器的 UA 透给函数，本地才能验证"按设备自动适配壁纸"这类逻辑
      const fwd = {}
      for (const k of ['user-agent', 'referer', 'accept-language']) {
        if (req.headers[k]) fwd[k] = req.headers[k]
      }
      const response = await mod.onRequest({
        request: new Request(`http://localhost:${PORT}${req.url}`, { method: req.method, headers: fwd }),
        env: {},
      })
      const headers = {}
      response.headers.forEach((v, k) => (headers[k] = v))

      // 本地预览专用：把壁纸的 302 代取成图片字节，避免预览时依赖外网跳转
      // 线上是真 302，不经过这一步
      if (response.status === 302 && pathname === '/api/wallpaper') {
        const loc = response.headers.get('Location')
        try {
          const img = await fetch(loc)
          if (img.ok) {
            res.writeHead(200, {
              'Content-Type': img.headers.get('Content-Type') || 'image/jpeg',
              'Cache-Control': 'no-store',
            })
            res.end(Buffer.from(await img.arrayBuffer()))
            return
          }
        } catch {}
      }

      if (!res.headersSent) res.writeHead(response.status, headers)
      const body = response.body ? Buffer.from(await response.arrayBuffer()) : null
      if (!res.writableEnded) res.end(body)
    } catch (e) {
      // 浏览器中途刷新/取消请求时响应头可能已发出，这里不能再写一次，否则整个预览服务会退出
      if (res.headersSent || res.writableEnded) {
        try {
          res.end()
        } catch {}
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('函数执行出错：' + e.message)
      }
    }
    return
  }

  // 2. 静态资源
  // 目录结尾的地址（/、/tvbox/）按目录下的 index.html 处理，跟 EdgeOne 静态托管一致
  let file = path.join(DIST, pathname)
  if (pathname.endsWith('/')) file = path.join(DIST, pathname, 'index.html')

  try {
    const buf = await readFile(file)
    // 本地预览不缓存，改完刷新就能看到，免得浏览器拿着旧 js
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store, must-revalidate',
    })
    res.end(buf)
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('not found')
  }
})

server.listen(PORT, () => {
  console.log(`本地预览：http://localhost:${PORT}`)
  console.log('改完 data/*.json 直接刷新即可；改了 functions 下的代码需要重启')
})
