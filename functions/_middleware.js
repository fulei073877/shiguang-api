// functions/_middleware.js
// 作用：本站页面里的壁纸预览图改走图片代理（1200 宽 webp，体积约为原图 1/4），
// 让首页首屏不用等十几秒。外部直接调接口（浏览器地址栏、TVBox、脚本）没有本站 Referer，原样返回原图，
// 接口语义完全不变。
// 只处理「302 跳到图床 cdn 域名」这一种响应，其它请求一律放行。

const SITE_REF = /^https?:\/\/(www\.)?api\.073877\.xyz(\/|$)/i
const CDN_RE = /^https:\/\/cdn\.073877\.xyz\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/

export async function onRequest(context) {
  const res = await context.next()

  if (res.status !== 302) return res

  const ref = context.request.headers.get('referer') || ''
  if (!SITE_REF.test(ref)) return res

  const loc = res.headers.get('location') || ''
  const m = loc.match(CDN_RE)
  if (!m) return res

  const [, owner, repo, branch, path] = m
  const raw = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`
  const prox =
    'https://wsrv.nl/?url=' +
    encodeURIComponent(raw.replace(/^https:\/\//, '')) +
    '&w=1200&output=webp&q=80&default=' +
    encodeURIComponent(loc)

  const headers = new Headers(res.headers)
  headers.set('location', prox)
  return new Response(res.body, { status: 302, headers })
}
