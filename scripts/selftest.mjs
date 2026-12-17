// scripts/selftest.mjs —— 不开浏览器，直接跑三个接口函数，验证路由、编码、兜底
// 用法：node build.mjs && node scripts/selftest.mjs
// 原理：把 fetch 换成本地文件，模拟 EdgeOne 上的同源静态资源与图床

import assert from 'node:assert'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..')
const DIST = path.join(ROOT, 'dist')
const ORIGIN = 'https://demo.test'

const realFetch = globalThis.fetch.bind(globalThis)
let jsdelivrOk = false // 切到 false 可测试"实时清单挂了、用快照"的降级路径

globalThis.fetch = async (input, init = {}) => {
  // 函数里可能传字符串、URL 对象或 Request，统一取成字符串
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url

  // 同源静态资源：/data/*.json、/manifest/*.json
  if (url.startsWith(ORIGIN + '/')) {
    // URL 里的中文是编码过的，磁盘上是原文，这里要解码
    const pathname = decodeURIComponent(new URL(url).pathname)
    try {
      const buf = await readFile(path.join(DIST, pathname))
      return new Response(buf, { status: 200, headers: { 'Content-Type': 'application/json' } })
    } catch {
      return new Response('not found', { status: 404 })
    }
  }

  // jsDelivr 清单接口
  if (url.includes('data.jsdelivr.com')) {
    if (!jsdelivrOk) throw new Error('模拟：清单接口不可用')
    return new Response('{}', { status: 500 })
  }

  // 图链探活
  if (init.method === 'HEAD') return new Response(null, { status: 200 })

  return realFetch(input, init)
}

const { onRequest: wallpaper } = await import('../functions/api/wallpaper.js')
const { onRequest: quote } = await import('../functions/api/quote.js')
const { onRequest: tvbox } = await import('../functions/api/tvbox.js')
const { onRequest: pcWallpaper } = await import('../functions/api/pc_wallpaper.js')
const { onRequest: yan } = await import('../functions/api/yan.js')
const { onRequest: joke } = await import('../functions/api/joke.js')
const { onRequest: humor } = await import('../functions/api/humor.js')

const call = (fn, p) => fn({ request: new Request(ORIGIN + p), env: {} })

// 1. 壁纸 302：跳转目标必须是图床同款链接，中文目录要逐段编码
{
  const res = await call(wallpaper, '/api/wallpaper')
  assert.equal(res.status, 302, '壁纸接口应返回 302')
  const loc = res.headers.get('Location')
  // 主规则可切换（自建反代 / jsDelivr），这里只校验：跳到图床仓库、走 https、中文目录已编码
  assert.match(loc, /^https:\/\/[^/]+\/(gh\/)?fulei073877\/shiguang-images-hosting(@|\/master\/)/)
  assert.ok(loc.includes('%E5%A3%81%E7%BA%B8/'), '中文目录应被编码：' + loc)
  assert.equal(res.headers.get('Cache-Control'), 'no-store, max-age=0')
  console.log('✅ 壁纸 302 →', decodeURIComponent(loc).slice(0, 92) + '…')
}

// 2. 壁纸 JSON：total 应来自构建快照（此处实时清单被模拟为故障）
{
  const res = await call(wallpaper, '/api/wallpaper?format=json')
  const body = await res.json()
  assert.equal(body.code, 200)
  assert.equal(body.total, 23, '应从构建快照读到 23 张')
  assert.equal(body.type, 'pc')
  console.log('✅ 壁纸 JSON total =', body.total, '｜ url 有效：', body.url.startsWith('https://'))
}

// 3. 未开放的目录要明确 404，不能悄悄回退到 PC
{
  const res = await call(wallpaper, '/api/wallpaper?type=phone')
  assert.equal(res.status, 404)
  console.log('✅ 未开放目录 phone → 404（未回退到 PC）')
}

// 4. 一言：纯文本 / 带出处 / JSON
{
  const plain = await call(quote, '/api/quote')
  const text = await plain.text()
  assert.ok(text.length > 3)
  assert.equal(plain.headers.get('Content-Type'), 'text/plain; charset=utf-8')

  const withAuthor = await (await call(quote, '/api/quote?withAuthor=1')).text()
  assert.ok(withAuthor.includes('——'), '带出处模式应出现破折号：' + withAuthor)

  const json = await (await call(quote, '/api/quote?format=json')).json()
  assert.equal(json.code, 200)
  assert.ok(json.data && json.from)
  console.log('✅ 一言：', text, '｜', withAuthor)
}

// 4.5 摘录（joke）：纯文本 / 带出处 / JSON，条数应等于数据文件
{
  const plain = await call(joke, '/api/joke')
  const text = await plain.text()
  assert.ok(text.length > 3, '摘录不应为空：' + text)
  assert.equal(plain.headers.get('Content-Type'), 'text/plain; charset=utf-8')

  const withFrom = await (await call(joke, '/api/joke?withFrom=1')).text()
  assert.ok(withFrom.includes('——'), '带出处模式应出现破折号：' + withFrom)

  const json = await (await call(joke, '/api/joke?format=json')).json()
  assert.equal(json.code, 200)
  assert.ok(json.data && json.from)
  const dataLen = JSON.parse(await readFile(path.join(DIST, 'data', 'jokes.json'), 'utf8')).length
  assert.equal(json.total, dataLen, 'json.total 应等于 data/jokes.json 条数')
  console.log('✅ 摘录：', text, '｜', withFrom, '｜ 共', json.total, '条')
}

// 4.6 段子（humor）：纯文本 / 带出处 / JSON，条数应等于数据文件
{
  const plain = await call(humor, '/api/humor')
  const text = await plain.text()
  assert.ok(text.length > 3, '段子不应为空：' + text)
  assert.equal(plain.headers.get('Content-Type'), 'text/plain; charset=utf-8')

  const withFrom = await (await call(humor, '/api/humor?withFrom=1')).text()
  assert.ok(withFrom.includes('——'), '带出处模式应出现破折号：' + withFrom)

  const json = await (await call(humor, '/api/humor?format=json')).json()
  assert.equal(json.code, 200)
  assert.ok(json.data && json.from)
  const dataLen = JSON.parse(await readFile(path.join(DIST, 'data', 'humor.json'), 'utf8')).length
  assert.equal(json.total, dataLen, 'json.total 应等于 data/humor.json 条数')
  console.log('✅ 段子：', text, '｜', withFrom, '｜ 共', json.total, '条')
}

// 5. TVBox：完整配置与线路数组
{
  const cfg = await (await call(tvbox, '/api/tvbox')).json()
  assert.ok(Array.isArray(cfg.sites))
  const list = await (await call(tvbox, '/api/tvbox?format=list')).json()
  assert.ok(Array.isArray(list))
  assert.equal(list.length, cfg.sites.length)
  console.log('✅ TVBox：sites =', cfg.sites.length, '条')
}

// 6. 旧路径别名
{
  const a = await call(pcWallpaper, '/api/pc_wallpaper?format=json')
  assert.equal(a.status, 302)
  assert.equal(a.headers.get('Location'), '/api/wallpaper?format=json&type=pc')

  const b = await call(yan, '/api/yan?format=json')
  assert.equal(b.headers.get('Location'), '/api/quote?format=json')
  console.log('✅ 旧路径别名正常：', a.headers.get('Location'), '｜', b.headers.get('Location'))
}

console.log('\n全部通过：接口逻辑、中文路径编码、快照兜底、旧路径兼容都符合预期。')
