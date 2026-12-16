// 旧路径别名：/api/phone_wallpaper → /api/wallpaper?type=phone
// 目录还没建时，后面的接口会明确返回 404，不会拿横屏图冒充竖屏
export async function onRequest({ request }) {
  const params = new URLSearchParams(new URL(request.url).search)
  params.set('type', 'phone')
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/api/wallpaper?${params}`,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  })
}
