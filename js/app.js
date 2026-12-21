// app.js —— 页面渲染：文案、分组、接口全部来自 /data/site.json
// 页面结构见 index.html（首页：hero + 搜索 + 横向分类 + 分类清单）

const $ = (sel, root = document) => root.querySelector(sel)

/* ---------- 兜底配置：site.json 读不到时页面也完整可用 ---------- */
const DEFAULT_SITE = {
  name: '拾光接口',
  slogan: '一站式API接口平台',
  since: '2026-05-25T00:00:00+08:00',
  background: { endpoint: '/api/wallpaper?type=pc' },
  groups: [
    {
      id: 'image',
      icon: 'image',
      title: '图片壁纸',
      desc: 'PC 随机壁纸，直出或 JSON',
      preview: '/api/wallpaper?type=pc',
      items: [{ id: 'wallpaper', name: '随机壁纸', path: '/api/wallpaper', badge: '302', pinned: true }],
    },
    {
      id: 'quote',
      icon: 'quote',
      title: '一言文案',
      desc: '一句话、一段句子，随机取用',
      widget: 'quote',
      items: [{ id: 'quote-text', name: '随机一言', path: '/api/quote', badge: 'TXT', pinned: true }],
    },
    {
      id: 'tvbox',
      icon: 'play',
      title: '影视线路',
      desc: 'TVBox 配置与线路地址',
      items: [{ id: 'tvbox-config', name: 'TVBox 配置', path: '/api/tvbox', badge: 'JSON', pinned: true }],
    },
  ],
  footer: {
    copyright: '© 2026 拾光接口',
    links: [
      { text: '博客', url: 'https://blog.073877.xyz' },
      { text: '图床', url: 'https://img.073877.xyz' },
    ],
  },
}

/* ---------- 图标（内联 SVG，避免 emoji 在不同系统里长得不一样） ---------- */
const ICONS = {
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M20 16l-4.6-4.6a2 2 0 0 0-2.8 0L4 20"/></svg>',
  quote: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8.4 9h7.2M8.4 12.4h4.6"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M10 9.6v4.8l4-2.4z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 6.5A2.5 2.5 0 0 0 12.5 4H6.5A2.5 2.5 0 0 0 4 6.5v6A2.5 2.5 0 0 0 6.5 15"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5l5 5 10-11"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 12.5a3.5 3.5 0 0 1 0-5l2-2a3.5 3.5 0 0 1 5 5l-1 1"/><path d="M15 11.5a3.5 3.5 0 0 1 0 5l-2 2a3.5 3.5 0 0 1-5-5l1-1"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13"/><path d="M13 6.5 18.5 12 13 17.5"/></svg>',
}

const COPY_ICON = ICONS.copy
const CHECK_ICON = ICONS.check

/* ---------- 小工具 ---------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c])
}

/* 搜索框里的打字机一言：默认提示先停一会儿，再逐字打出一句，打完停顿后换下一句 */
function rollPlaceholder(input, maxLen) {
  if (!input) return
  const base = input.placeholder
  let stopped = false

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  const grab = async () => {
    const res = await fetch('/api/quote?plain=1', { cache: 'no-store' })
    if (!res.ok) throw new Error(String(res.status))
    const text = (await res.text()).trim().replace(/\s+/g, ' ')
    return text.length > maxLen ? text.slice(0, maxLen - 1) + '…' : text
  }

  // 一个字一个字打出来；中途用户开始输入就放弃这一轮
  const typeOut = async (text) => {
    for (let i = 1; i <= text.length; i++) {
      if (stopped) return false
      if (input.value) return false
      if (document.hidden) {
        i -= 1
        await sleep(500)
        continue
      }
      input.placeholder = text.slice(0, i) + '|'
      await sleep(90 + Math.round(Math.random() * 70))
    }
    input.placeholder = text
    return true
  }

  const loop = async () => {
    while (!stopped) {
      input.placeholder = base
      await sleep(2400)
      if (stopped) return
      if (input.value) continue
      let text = ''
      try {
        text = await grab()
      } catch {
        input.placeholder = base
        return
      }
      if (!text) continue
      const done = await typeOut(text)
      if (!done) continue
      await sleep(3200)
      input.placeholder = base
      await sleep(400)
    }
  }

  input.addEventListener('input', () => {
    if (!input.value) input.placeholder = base
  })

  loop()
}
// 复制出去的链接前缀：正式站用当前域名；静态预览页可用 __API_BASE__ 指向线上域名
function toUrl(item) {
  const p = item.url || item.path || ''
  if (/^https?:\/\//i.test(p)) return p
  const base = window.__API_BASE__ || location.origin
  return base.replace(/\/+$/, '') + p
}

let toastTimer = null
function toast(msg) {
  const el = $('#toast')
  if (!el) return
  el.textContent = msg
  el.classList.add('is-on')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 2000)
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {}
  // 非 https 或无权限时降级：临时 textarea + execCommand
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

/* ---------- 复制一条 ---------- */
async function copyItem(item, row) {
  const url = toUrl(item)
  const ok = await copyText(url)
  if (!ok) {
    toast('复制失败，请手动选择')
    return
  }
  toast(`已复制 ${url}`)
  if (!row) return
  const box = row.querySelector('[data-copy]')
  if (!box) return
  box.innerHTML = CHECK_ICON
  row.classList.add('is-done')
  setTimeout(() => {
    box.innerHTML = COPY_ICON
    row.classList.remove('is-done')
  }, 1600)
}

/* ---------- 单个接口行 ---------- */
function buildRow(item, group) {
  const row = document.createElement('button')
  row.type = 'button'
  row.className = 'ep'
  row.id = item.id ? `ep-${item.id}` : ''
  row.setAttribute('aria-label', `复制 ${item.name || '接口'} 链接`)
  row.innerHTML = `
    <span class="ep__icon">${item.icon && ICONS[item.icon] ? ICONS[item.icon] : ICONS[group.icon] || ICONS.link}</span>
    <span class="ep__main">
      <span class="ep__namerow">
        <span class="ep__name">${esc(item.name)}</span>
        <span class="pill">${esc(item.badge || 'GET')}</span>
      </span>
      <code class="ep__path" title="${esc(toUrl(item))}">${esc(displayPath(item))}</code>
    </span>
    <span class="ep__copy" data-copy>${COPY_ICON}</span>`
  row.addEventListener('click', () => copyItem(item, row))
  return row
}

/* 页面上要显示的地址：带上当前域名，一眼就是能直接填的地址；
   点整行复制的是完整 https 链接，鼠标悬停也能看到完整地址 */
function displayPath(item) {
  const raw = item.path || item.url || ''
  if (/^https?:\/\//i.test(raw)) return raw.replace(/^https?:\/\//i, '')
  return (location.host || '') + raw
}

/* ---------- 每次打开随机挑几条：组内不重复，不够 n 条就全上 ---------- */
/* ---------- 背景壁纸 ---------- */
function paintBackground(site) {
  const layer = $('#bgLayer')
  const ep = site.background && site.background.endpoint
  if (!layer || !ep) return
  const img = new Image()
  img.onload = () => {
    layer.style.backgroundImage = `url("${img.src}")`
    layer.classList.add('is-on')
  }
  img.onerror = () => {
    const dot = $('#statusDot')
    if (dot) dot.classList.add('is-err')
  }
  img.src = `${ep}${ep.includes('?') ? '&' : '?'}t=${Date.now()}`
}

/* ---------- 页脚与运行时长 ---------- */
function paintFooter(site) {
  const copyright = $('#copyright')
  if (copyright) copyright.textContent = (site.footer && site.footer.copyright) || ''

  const links = $('#footerLinks')
  if (links) {
    links.innerHTML = ((site.footer && site.footer.links) || [])
      .map((item) => {
        const inner = `<a href="${esc(item.url)}">${esc(item.text)}</a>`
        return /^https?:/i.test(item.url || '')
          ? `<a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.text)}</a>`
          : inner
      })
      .join('')
  }

  const note = $('#footerNote')
  if (note) note.textContent = (site.footer && site.footer.note) || ''

  const since = new Date(site.since || Date.now()).getTime()
  const tick = () => {
    const d = Date.now() - since
    if (d < 0) return
    const day = Math.floor(d / 86400000)
    const h = Math.floor((d % 86400000) / 3600000)
    const m = Math.floor((d % 3600000) / 60000)
    const target = $('#runTime')
    if (target) target.textContent = `本站已稳定运行 ${day} 天 ${h} 时 ${m} 分`
  }
  tick()
  setInterval(tick, 30000)
}

/* ---------- 骨架屏 ---------- */
/* ---------- 启动 ---------- */
async function boot() {
  const apilist = $('#apilist')

  let site = DEFAULT_SITE
  let failed = false
  try {
    const res = await fetch('/data/site.json', { cache: 'no-cache' })
    if (!res.ok) throw new Error(String(res.status))
    site = await res.json()
  } catch {
    failed = true
  }

  if ($('#banner') && failed) $('#banner').classList.add('is-on')

  const brand = $('#brandName')
  if (brand) brand.textContent = site.name || DEFAULT_SITE.name
  document.title = site.name || DEFAULT_SITE.name

  const title = $('#heroTitle')
  if (title) title.textContent = site.name || (site.hero && site.hero.title) || site.slogan
  const sub = $('#heroSub')
  if (sub) sub.textContent = (site.hero && site.hero.desc) || ''

  paintBackground(site)
  paintFooter(site)

  // 首屏「换个壁纸」：重新拉一张随机壁纸当背景
  const refresh = $('#bgRefresh')
  if (refresh) refresh.addEventListener('click', () => paintBackground(site))

  const groups = site.groups || []

  if (!apilist) return
  renderHome(apilist, groups)

  // 深链：#ep-wallpaper-json → 定位并高亮
  const hash = decodeURIComponent(location.hash.replace('#', ''))
  if (hash) {
    const target = document.getElementById(hash) || document.getElementById(`group-${hash}`)
    if (target) {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' })
      target.classList.add('is-flash')
      setTimeout(() => target.classList.remove('is-flash'), 1500)
    }
  }
}

/* ---------- 首页：搜索 + 按分类的全量清单，点一行复制 ---------- */
function buildRow(item, group) {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'row'
  if (item.id) btn.id = 'ep-' + item.id
  btn.setAttribute('aria-label', '复制 ' + (item.name || '接口') + ' 链接')
  btn.title = toUrl(item)
  btn.dataset.search = [item.name, item.path, item.badge, group && group.title]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  if (item.sub) btn.dataset.sub = item.sub
  btn.innerHTML =
    '<span class="row__name">' + esc(item.name) + '</span>' +
    '<span class="row__path">' + esc(item.path || '') + '</span>' +
    '<span class="row__badge">' + esc(item.badge || 'GET') + '</span>' +
    '<span class="row__copy" data-copy>' + COPY_ICON + '</span>'
  btn.addEventListener('click', () => copyItem(item, btn))
  return btn
}

const ICON_CAT_ALL =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>'

function renderHome(root, groups) {
  root.innerHTML = ''
  if (!groups.length) {
    root.innerHTML = '<div class="empty">还没有任何接口，去 <a href="/data/site.json">site.json</a> 加一组</div>'
    return
  }

  const sections = []
  groups.forEach((g) => {
    const items = g.items || []
    const box = document.createElement('section')
    box.className = 'apigroup'
    box.id = 'group-' + g.id

    const head = document.createElement('div')
    head.className = 'apigroup__head'
    head.innerHTML =
      '<span class="apigroup__icon">' + (ICONS[g.icon] || ICONS.link || ICONS.image) + '</span>' +
      '<span class="apigroup__title">' + esc(g.title) + '</span>' +
      '<span class="apigroup__desc">' + esc(g.desc || '') + '</span>'
    box.appendChild(head)

    const rows = document.createElement('div')
    rows.className = 'apigroup__rows'
    items.forEach((it) => rows.appendChild(buildRow(it, g)))
    box.appendChild(rows)
    root.appendChild(box)
    sections.push({ id: g.id, el: box, rows: Array.from(rows.children) })
  })

  const meta = $('#heroMeta')
  if (meta) {
    const total = groups.reduce((n, g) => n + (g.items || []).length, 0)
    meta.textContent = total + ' 个接口 · ' + groups.length + ' 类 · 全部免费，点一行复制'
  }

  // 横向分类条：全部 + 每个分组，手机可以横向滑动
  const catBar = $('#homeCats')
  const subBar = $('#homeSubs')
  let active = 'all'
  let subActive = 'all'
  if (catBar) {
    catBar.innerHTML = ''
    const addCat = (id, title, icon) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'cat'
      b.dataset.cat = id
      b.innerHTML = icon + '<span>' + esc(title) + '</span>'
      b.addEventListener('click', () => {
        if (active !== id) subActive = 'all'
        active = id
        paint()
      })
      catBar.appendChild(b)
    }
    addCat('all', '全部', ICON_CAT_ALL)
    groups.forEach((g) => addCat(g.id, g.title, ICONS[g.icon] || ICONS.link))
  }

  // 下级分类：只在选中某个分类、且该分组配了 subs 时出现
  const groupOf = (id) => groups.find((g) => g.id === id)
  const paintSubs = () => {
    if (!subBar) return
    const g = active === 'all' ? null : groupOf(active)
    const subs = (g && g.subs) || []
    if (!subs.length) {
      subBar.hidden = true
      subBar.innerHTML = ''
      subActive = 'all'
      return
    }
    if (subActive !== 'all' && !subs.includes(subActive)) subActive = 'all'
    subBar.hidden = false
    subBar.innerHTML = ['all']
      .concat(subs)
      .map(
        (s) =>
          '<button type="button" class="cat cat--sub' +
          (s === subActive ? ' is-active' : '') +
          '" data-sub="' + esc(s) + '"><span>' + esc(s === 'all' ? '全部' : s) + '</span></button>'
      )
      .join('')
  }
  if (subBar && !subBar.dataset.bound) {
    subBar.dataset.bound = '1'
    subBar.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('.cat') : null
      if (!b || !subBar.contains(b)) return
      subActive = b.dataset.sub || 'all'
      paint()
    })
  }

  const input = $('#homeSearch')
  const tip = document.createElement('div')
  tip.className = 'apilist__tip'
  tip.textContent = '没有匹配的接口'
  tip.hidden = true
  root.appendChild(tip)

  // 一处筛选逻辑：没输入关键词时按分类（+下级分类）过滤，一输入就跨分类搜（分类条临时高亮「全部」）
  const paint = () => {
    const kw = input ? input.value.trim().toLowerCase() : ''
    if (kw) subActive = 'all'
    paintSubs()
    const useSub = !kw && subActive !== 'all' ? subActive : ''
    let hits = 0
    sections.forEach((sec) => {
      let shown = 0
      sec.rows.forEach((row) => {
        const ok = (!kw || row.dataset.search.includes(kw)) && (!useSub || row.dataset.sub === useSub)
        row.hidden = !ok
        if (ok) shown += 1
      })
      const inCat = kw || active === 'all' ? true : active === sec.id
      sec.el.hidden = !inCat || shown === 0
      if (inCat) hits += shown
    })
    tip.hidden = hits > 0
    if (catBar) {
      const lit = kw ? 'all' : active
      catBar.querySelectorAll('.cat').forEach((b) => b.classList.toggle('is-active', b.dataset.cat === lit))
    }
  }

  if (input) {
    rollPlaceholder(input, 26)
    input.addEventListener('input', paint)
  }
  paint()
}

/* ---------- 顶栏滚动状态 + 启动 ---------- */
window.addEventListener('scroll', () => {
  const nav = $('.nav')
  if (nav) nav.classList.toggle('is-scrolled', window.scrollY > 8)
}, { passive: true })

boot()
