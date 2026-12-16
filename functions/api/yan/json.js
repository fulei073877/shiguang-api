// 旧路径别名：/api/yan/json → /api/quote?format=json
export async function onRequest({ request }) {
  const params = new URLSearchParams(new URL(request.url).search)
  params.set('format', 'json')
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/api/quote?${params}`,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  })
}
