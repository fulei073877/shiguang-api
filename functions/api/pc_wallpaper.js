// 旧路径别名：/api/pc_wallpaper → /api/wallpaper?type=pc
// 老博客、老代码里的链接不做废，302 过去即可（用 302 不用 301，将来好改）
export async function onRequest({ request }) {
  const params = new URLSearchParams(new URL(request.url).search)
  if (!params.has('type')) params.set('type', 'pc')
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/api/wallpaper?${params}`,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  })
}
