// 旧路径别名：/api/local_img → /api/wallpaper?type=local
export async function onRequest({ request }) {
  const params = new URLSearchParams(new URL(request.url).search)
  params.set('type', 'local')
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/api/wallpaper?${params}`,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  })
}
