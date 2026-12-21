/* 站点访问计数：每次页面加载记一次，把累计与今日写进页脚 #footHits
   接口挂了就把这一格抹掉，不留「—」之类的占位 */
;(async function () {
  const box = document.getElementById('footHits')
  if (!box) return

  const fmt = (n) => (Number(n) || 0).toLocaleString('zh-CN')

  try {
    const res = await fetch('/api/hits?hit=1', { cache: 'no-store' })
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json()
    box.textContent = `累计访问 ${fmt(data.total)} 次 · 今日 ${fmt(data.today)} 次`
  } catch {
    box.remove()
  }
})()
