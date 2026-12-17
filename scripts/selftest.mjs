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
const { onRequest: joke } = await import('../functions/api/joke.js')
const { onRequest: humor } = await import('../functions/api/humor.js')

const call = (fn, p, headers) => fn({ request: new Request(ORIGIN + p, { headers }), env: {} })

const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
const UA_MOBILE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'

// 1. 壁纸 302：跳转目标必须是图床同款链接，中文目录要逐段编码
{
  const res = await call(wallpaper, '/api/wallpaper', { 'user-agent': UA_DESKTOP })
  assert.equal(res.status, 302, '壁纸接口应返回 302')
  const loc = res.headers.get('Location')
  // 主规则可切换（自建反代 / jsDelivr），这里只校验：跳到图床仓库、走 https、中文目录已编码
  assert.match(loc, /^https:\/\/[^/]+\/(gh\/)?fulei073877\/shiguang-images-hosting(@|\/master\/)/)
  assert.ok(/\/PC\//i.test(loc), '应指向 PC 目录：' + loc)
  assert.equal(res.headers.get('Cache-Control'), 'no-store, max-age=0')
  console.log('✅ 壁纸 302 →', decodeURIComponent(loc).slice(0, 92) + '…')
}

// 1.5 自动适配：手机 UA 必须落到 phone 目录
{
  const mob = await call(wallpaper, '/api/wallpaper', { 'user-agent': UA_MOBILE })
  assert.equal(mob.status, 302)
  const loc = mob.headers.get('Location')
  assert.ok(/\/phone\//i.test(loc), '手机 UA 应指向 phone 目录：' + loc)
  assert.equal(mob.headers.get('Vary'), 'User-Agent', '按设备适配必须带 Vary: User-Agent')
  console.log('✅ 自动适配（手机 UA）→', decodeURIComponent(loc).slice(0, 92) + '…')
}

// 2. 壁纸 JSON：total 应来自构建快照（此处实时清单被模拟为故障）
{
  const res = await call(wallpaper, '/api/wallpaper?format=json', { 'user-agent': UA_DESKTOP })
  const body = await res.json()
  assert.equal(body.code, 200)
  assert.equal(body.total, 23, '应从构建快照读到 23 张')
  assert.equal(body.type, 'pc')
  assert.equal(body.device, 'desktop')
  console.log('✅ 壁纸 JSON total =', body.total, '｜ type =', body.type, '｜ device =', body.device)
}

// 3. 手机壁纸：现在目录已开放，应正常 302，且不能回退到 PC
{
  const res = await call(wallpaper, '/api/wallpaper?type=phone')
  assert.equal(res.status, 302, '手机壁纸应返回 302')
  const loc = res.headers.get('Location')
  assert.ok(/\/phone\//i.test(loc), '应指向 phone 目录：' + loc)
  console.log('✅ 手机壁纸 302 →', decodeURIComponent(loc).slice(0, 92) + '…')

  const json = await (await call(wallpaper, '/api/wallpaper?type=phone&format=json')).json()
  assert.equal(json.code, 200)
  console.log('✅ 手机壁纸 JSON total =', json.total, '｜ dir =', json.dir)
}

// 3.5 全部混抽：total 应为所有目录之和（23 + 91 = 114）
{
  const json = await (await call(wallpaper, '/api/wallpaper?type=all&format=json')).json()
  assert.equal(json.code, 200)
  assert.equal(json.type, 'all')
  assert.equal(json.total, 114, '混抽应合并所有目录，实际：' + json.total)
  console.log('✅ 全部混抽 total =', json.total, '｜ dir =', json.dir)

  const res = await call(wallpaper, '/api/wallpaper?type=all&n=' + Date.now())
  assert.equal(res.status, 302)
  const loc = res.headers.get('Location')
  assert.ok(/\/(PC|phone)\//i.test(loc), '混抽目标应来自某个已配置目录：' + loc)
  console.log('✅ 混抽 302 →', decodeURIComponent(loc).slice(0, 92) + '…')
}

// 3.6 没配过的 type 仍要明确 404
{
  const res = await call(wallpaper, '/api/wallpaper?type=tablet&format=json')
  assert.equal(res.status, 404)
  const body = await res.json()
  assert.equal(body.code, 404)
  console.log('✅ 未配置 type=tablet → 404')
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
  assert.ok(json.total > 2000, '一言现在合并了三个池子，total 应该 2000 以上：' + json.total)
  console.log('✅ 一言：', text, '｜', withAuthor, '｜ 共', json.total, '条')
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

console.log('\n全部通过：接口逻辑、中文路径编码、快照兜底都符合预期。')
