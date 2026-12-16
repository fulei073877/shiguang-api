// 旧路径别名：/api/pc_wallpaper/json → /api/wallpaper?type=pc&format=json
export async function onRequest({ request }) {
  const params = new URLSearchParams(new URL(request.url).search)
  params.set('type', 'pc')
  params.set('format', 'json')
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/api/wallpaper?${params}`,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  })
}
