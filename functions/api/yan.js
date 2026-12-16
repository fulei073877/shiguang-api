// 旧路径别名：/api/yan → /api/quote（参数原样带走：withAuthor、format）
export async function onRequest({ request }) {
  const params = new URLSearchParams(new URL(request.url).search)
  const qs = params.toString()
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/api/quote${qs ? `?${qs}` : ''}`,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  })
}
