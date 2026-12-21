// app.js —— 页面渲染：文案、分组、接口全部来自 /data/site.json
// 页面结构见 index.html（首页三卡）与 endpoints.html（全部接口）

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
/* 全部接口页顶栏：一言跑马灯 + 发光；句子短就直接静态显示，句子长才横向滚 */
function setupNavMarquee(input) {
  if (!input) return
  const box = input.closest('.nav__search')
  if (!box || box.querySelector('.nav-marquee')) return
  const base = input.placeholder

  const layer = document.createElement('div')
  layer.className = 'nav-marquee'
  layer.setAttribute('aria-hidden', 'true')
  layer.innerHTML = '<div class="nav-marquee__track"><span></span><span></span></div>'
  box.appendChild(layer)

  const track = layer.firstElementChild
  const segA = track.children[0]
  const segB = track.children[1]
  const SPEED = 26 // px/s
  const GAP = 72 // 两段之间的空隙，和 CSS 的 padding-right 保持一致
  let hasText = false
  let scrolling = false
  let pos = 0
  let last = 0

  const measure = () => {
    if (layer.hidden) return
    const boxWidth = layer.clientWidth
    const textWidth = segA.getBoundingClientRect().width - GAP
    scrolling = boxWidth > 0 && textWidth > boxWidth + 4
    segB.style.display = scrolling ? '' : 'none'
    pos = 0
    track.style.transform = 'translateX(0)'
  }

  const sync = () => {
    const idle = !input.value && document.activeElement !== input
    const wasHidden = layer.hidden
    layer.hidden = !(idle && hasText)
    input.placeholder = idle && hasText ? '' : base
    // 从隐藏变可见时要重新量一次宽度，否则短句也被当成要滚的
    if (wasHidden && !layer.hidden) requestAnimationFrame(measure)
  }

  const load = async () => {
    try {
      const res = await fetch('/api/quote?plain=1', { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      const text = (await res.text()).trim().replace(/\s+/g, ' ')
      if (!text) throw new Error('empty')
      segA.textContent = text
      segB.textContent = text
      hasText = true
      segB.style.display = ''
      sync()
      requestAnimationFrame(measure)
    } catch {
      hasText = false
      scrolling = false
      layer.hidden = true
      input.placeholder = base
    }
  }

  const frame = (ts) => {
    if (!last) last = ts
    const dt = Math.min(80, ts - last) / 1000
    last = ts
    if (scrolling && !layer.hidden && hasText) {
      pos += SPEED * dt
      const segWidth = segA.getBoundingClientRect().width
      if (segWidth > 0 && pos >= segWidth) {
        pos -= segWidth
        load()
      }
      track.style.transform = 'translateX(' + -pos.toFixed(1) + 'px)'
    }
    requestAnimationFrame(frame)
  }

  input.addEventListener('input', sync)
  input.addEventListener('focus', sync)
  input.addEventListener('blur', sync)
  window.addEventListener('resize', () => requestAnimationFrame(measure))
  requestAnimationFrame(frame)
  load()
}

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

/* ---------- 免责声明弹窗：影视线路这类接口，点开先确认再用 ---------- */
const DISCLAIMER_KEY = 'sg_tv_disclaimer_agreed_v1'
const DISCLAIMER_ITEMS = [
  ['内容来源', '本接口只做影视资源的索引与聚合，影片、剧集、直播均来自第三方公开网络，本站不存储、不制作、不上传、不传播任何视频文件。'],
  ['使用范围', '仅供个人学习、技术研究与交流，观看后 24 小时内请自行删除，喜欢的内容请支持正版。'],
  ['责任承担', '使用本接口产生的一切行为与后果由使用者承担，本站及维护者不承担任何责任。'],
  ['合规提示', '请勿用于商业用途、二次分发或其他违法用途；所在地区不允许访问此类内容时，请立即停止使用。'],
  ['侵权处理', '权利人认为索引内容侵权的，请联系维护者，核实后第一时间移除相关站点。'],
]

let dlgEl = null
function disclaimerAgreed() {
  try {
    return sessionStorage.getItem(DISCLAIMER_KEY) === '1'
  } catch {
    return false
  }
}

// 返回 Promise<boolean>：同意 true，拒绝 false
function askDisclaimer() {
  if (disclaimerAgreed()) return Promise.resolve(true)
  if (!dlgEl) {
    dlgEl = document.createElement('div')
    dlgEl.className = 'dlg'
    dlgEl.hidden = true
    dlgEl.innerHTML = `
      <div class="dlg__card" role="dialog" aria-modal="true" aria-labelledby="dlgTitle">
        <h3 id="dlgTitle">免责声明</h3>
        <div class="dlg__warn">影视线路来自第三方公开网络，请阅读后再使用</div>
        <div class="dlg__body">
          ${DISCLAIMER_ITEMS.map(([t, d]) => `<p><strong>${t}。</strong>${d}</p>`).join('')}
          <p>点击「我已阅读并同意」即表示接受上述全部条款。</p>
        </div>
        <div class="dlg__foot">
          <button class="dlg__btn" type="button" data-dlg="no">不同意</button>
          <button class="dlg__btn dlg__btn--primary" type="button" data-dlg="yes">我已阅读并同意</button>
        </div>
      </div>`
    document.body.appendChild(dlgEl)
  }
  dlgEl.hidden = false
  return new Promise((resolve) => {
    const done = (ok) => {
      dlgEl.hidden = true
      dlgEl.removeEventListener('click', onClick)
      document.removeEventListener('keydown', onKey)
      if (ok) {
        try {
          sessionStorage.setItem(DISCLAIMER_KEY, '1')
        } catch {}
      }
      resolve(ok)
    }
    const onClick = (e) => {
      if (e.target === dlgEl) return done(false)
      const btn = e.target.closest('[data-dlg]')
      if (btn) done(btn.dataset.dlg === 'yes')
    }
    const onKey = (e) => {
      if (e.key === 'Escape') done(false)
    }
    dlgEl.addEventListener('click', onClick)
    document.addEventListener('keydown', onKey)
  })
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
  // 标了 confirm: 'disclaimer' 的接口（影视线路）先弹免责声明，同意后才复制
  row.addEventListener('click', async () => {
    if (item.confirm === 'disclaimer' && !(await askDisclaimer())) return
    copyItem(item, row)
  })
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
function pickRandom(items, n) {
  if (items.length <= n) return items.slice(0, n)
  const pool = items.slice()
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = pool[i]
    pool[i] = pool[j]
    pool[j] = tmp
  }
  return pool.slice(0, n)
}

/* ---------- 图片预览 ---------- */
function buildPreview(endpoint, groupId) {
  const box = document.createElement('div')
  box.className = 'preview'
  box.innerHTML = `
    <div class="preview__ph">${ICONS.image}</div>
    <img class="preview__img" alt="随机壁纸预览" loading="lazy" decoding="async">
    <button class="preview__btn" type="button">换一张</button>`

  const img = $('img', box)
  const ph = $('.preview__ph', box)
  const load = () => {
    img.classList.remove('is-on')
    ph.style.display = ''
    img.src = `${endpoint}${endpoint.includes('?') ? '&' : '?'}t=${Date.now()}`
  }
  img.addEventListener('load', () => {
    img.classList.add('is-on')
    ph.style.display = 'none'
  })
  img.addEventListener('error', () => {
    img.classList.remove('is-on')
    ph.style.display = ''
  })
  $('.preview__btn', box).addEventListener('click', load)
  load()
  return box
}

/* ---------- 一言引文块 ---------- */
function buildQuoteBox(group) {
  const box = document.createElement('div')
  box.className = 'quote'
  box.setAttribute('role', 'button')
  box.tabIndex = 0
  box.innerHTML = `
    <span class="quote__hint">点击换一条</span>
    <p class="quote__text">正在取一句…</p>
    <p class="quote__from"></p>`

  const textEl = $('.quote__text', box)
  const fromEl = $('.quote__from', box)

  const load = async () => {
    try {
      const res = await fetch(`/api/quote?format=json&t=${Date.now()}`)
      const data = await res.json()
      textEl.textContent = data.data || '浅行浅悟，自在安然。'
      fromEl.textContent = data.from ? `—— ${data.from}` : ''
    } catch {
      textEl.textContent = '浅行浅悟，自在安然。'
      fromEl.textContent = ''
    }
  }

  box.addEventListener('click', load)
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      load()
    }
  })
  load()
  return box
}

/* ---------- 一张分组卡 ---------- */
function buildCard(group, opts = {}) {
  const items = group.items || []
  const card = document.createElement('section')
  card.className = `card card--${group.id}`
  card.id = `group-${group.id}`

  const head = document.createElement('header')
  head.className = 'card__head'
  head.innerHTML = `
    <span class="card__icon">${ICONS[group.icon] || ICONS.link}</span>
    <div class="card__titlewrap">
      <div class="card__titlerow">
        <h2 class="card__title">${esc(group.title)}</h2>
        <span class="card__count">${items.length} 个接口</span>
      </div>
      <p class="card__desc">${esc(group.desc || '')}</p>
    </div>`
  card.appendChild(head)

  // 图片组：顶部随机预览（目录页不显示，否则一张 16:9 图就占满整屏）
  if (group.preview && !opts.compact) card.appendChild(buildPreview(group.preview))
  // 文字组：引文块
  if (group.widget === 'quote' && !opts.compact) card.appendChild(buildQuoteBox(group))
  // 注解块（影视线路的「怎么用」）也放这一层，三张卡的上半截才对得齐
  if (group.tip && !opts.compact) {
    const tip = document.createElement('div')
    tip.className = 'card__tip'
    if (typeof group.tip === 'string') {
      tip.textContent = group.tip
    } else {
      tip.innerHTML = `<strong>${esc(group.tip.label || '')}</strong>${esc(group.tip.text || '')}`
    }
    card.appendChild(tip)
  }

  if (!items.length) {
    const empty = document.createElement('div')
    empty.className = 'empty'
    empty.innerHTML = `这组接口还在路上<br><a href="/data/site.json">去 site.json 补一条</a>`
    card.appendChild(empty)
    return card
  }

  // 每次打开只摆 3 条，随机的；要看全的走右下角「全部接口」
  const list = document.createElement('ul')
  list.className = 'ep-list'
  pickRandom(items, 3).forEach((it) => {
    const li = document.createElement('li')
    li.appendChild(buildRow(it, group))
    list.appendChild(li)
  })
  card.appendChild(list)

  // 卡底右下角：钉到全部接口页的对应分类（#group-xxx 会被目录页接住并选中）
  const foot = document.createElement('div')
  foot.className = 'card__foot'
  // 单文件预览没有 /endpoints.html，走它自己的 hash 路由
  const allHref = window.__PREVIEW_ROUTE__
    ? `#/all/${esc(group.id)}`
    : `/endpoints.html#group-${esc(group.id)}`
  foot.innerHTML = `<a class="card__all" href="${allHref}" aria-label="去全部接口页的「${esc(group.title)}」">全部接口${ICONS.arrow}</a>`
  card.appendChild(foot)

  return card
}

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
    const isEndpoints = document.body.dataset.page === 'endpoints'
    links.innerHTML = ((site.footer && site.footer.links) || [])
      .map((l) => {
        // 全部接口页里「全部接口」就是当前页，换成回首页的入口
        const item = isEndpoints && l.url === '/endpoints.html' ? { text: '返回首页', url: '/' } : l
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
function buildSkeleton() {
  const card = document.createElement('section')
  card.className = 'card'
  card.setAttribute('aria-hidden', 'true')
  card.innerHTML = `
    <div class="card__head">
      <div class="skeleton" style="width:42px;height:42px;border-radius:12px"></div>
      <div style="flex:1;display:flex;flex-direction:column;gap:8px">
        <div class="skeleton skeleton--title"></div>
        <div class="skeleton skeleton--short"></div>
      </div>
    </div>
    <div class="skeleton skeleton--thumb"></div>
    <div class="skeleton skeleton--line"></div>
    <div class="skeleton skeleton--line"></div>
    <div class="skeleton skeleton--short"></div>`
  return card
}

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

  const isEndpoints = document.body.dataset.page === 'endpoints'

  const title = $('#heroTitle')
  if (title) {
    title.textContent = isEndpoints
      ? '全部接口'
      : site.name || (site.hero && site.hero.title) || site.slogan
  }
  const sub = $('#heroSub')
  if (sub) {
    sub.textContent = isEndpoints
      ? '按名称或路径搜索，点一行即复制完整链接'
      : (site.hero && site.hero.desc) || ''
  }

  paintBackground(site)
  paintFooter(site)

  // 首屏「换个壁纸」：重新拉一张随机壁纸当背景
  const refresh = $('#bgRefresh')
  if (refresh) refresh.addEventListener('click', () => paintBackground(site))

  const groups = site.groups || []

  // 全部接口页：左分类 + 右列表，渲染逻辑完全独立
  if (isEndpoints) {
    renderEndpoints(groups)
    return
  }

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
  btn.innerHTML =
    '<span class="row__name">' + esc(item.name) + '</span>' +
    '<span class="row__path">' + esc(item.path || '') + '</span>' +
    '<span class="row__badge">' + esc(item.badge || 'GET') + '</span>' +
    '<span class="row__copy" data-copy>' + COPY_ICON + '</span>'
  // 标了 confirm: 'disclaimer' 的接口（影视线路）先弹免责声明，同意后才复制
  btn.addEventListener('click', async () => {
    if (item.confirm === 'disclaimer' && !(await askDisclaimer())) return
    copyItem(item, btn)
  })
  return btn
}

function renderHome(root, groups) {
  root.innerHTML = ''
  if (!groups.length) {
    root.innerHTML = '<div class="empty">还没有任何接口，去 <a href="/data/site.json">site.json</a> 加一组</div>'
    return
  }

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
      '<span class="apigroup__desc">' + esc(g.desc || '') + '</span>' +
      '<span class="apigroup__count">' + items.length + ' 条</span>'
    box.appendChild(head)

    const rows = document.createElement('div')
    rows.className = 'apigroup__rows'
    items.forEach((it) => rows.appendChild(buildRow(it, g)))
    box.appendChild(rows)
    root.appendChild(box)
  })

  const meta = $('#heroMeta')
  if (meta) {
    const total = groups.reduce((n, g) => n + (g.items || []).length, 0)
    meta.textContent = total + ' 个接口 · ' + groups.length + ' 类 · 全部免费，点一行复制'
  }

  const input = $('#homeSearch')
  if (!input) return
  rollPlaceholder(input, 26)
  const sections = Array.from(root.querySelectorAll('.apigroup'))
  const tip = document.createElement('div')
  tip.className = 'apilist__tip'
  tip.textContent = '没有匹配的接口'
  tip.hidden = true
  root.appendChild(tip)

  input.addEventListener('input', () => {
    const kw = input.value.trim().toLowerCase()
    let hits = 0
    sections.forEach((sec) => {
      let shown = 0
      sec.querySelectorAll('.row').forEach((row) => {
        const ok = !kw || row.dataset.search.includes(kw)
        row.hidden = !ok
        if (ok) shown += 1
      })
      sec.hidden = shown === 0
      hits += shown
    })
    tip.hidden = hits > 0
  })
}

/* ---------- 全部接口页：左侧分类 + 右侧列表 ---------- */
const ICON_SIDE_ALL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>'
const ICON_FOOT_API = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="M7.5 10l2.2 2-2.2 2"/><path d="M12.8 14.2h3.4"/></svg>'
const ICON_FOOT_CAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 12h10M4 17h6"/></svg>'

/* 状态药丸四态：idle 未检测 / checking 检测中 / ok 在线 / bad 不可达 */
function setPill(pill, state, text) {
  pill.dataset.state = state
  pill.textContent = text
}

// 轻量探活：GET 一次接口，2xx/3xx 算在线，记录耗时；5 秒超时
async function probeApi(url, pill) {
  if (pill.dataset.state === 'checking') return
  const t0 = performance.now()
  setPill(pill, 'checking', '检测中')
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 5000)
    const res = await fetch(url, {
      headers: { Accept: 'application/json,text/plain,*/*' },
      signal: ctrl.signal,
      cache: 'no-store',
    })
    clearTimeout(timer)
    const ms = Math.round(performance.now() - t0)
    const ok = res.ok || (res.status >= 300 && res.status < 400)
    setPill(pill, ok ? 'ok' : 'bad', ok ? `在线 ${ms}ms` : `HTTP ${res.status}`)
  } catch (e) {
    setPill(pill, 'bad', e.name === 'AbortError' ? '超时' : '不可达')
  }
}

/* 列表里的一行：图标 + 名称/完整地址 + 状态药丸 + 检测 + 复制 */
function buildApiRow(entry) {
  const item = entry.item
  const group = entry.group
  const url = toUrl(item)
  const row = document.createElement('div')
  row.className = 'api-row'
  row.dataset.group = group.id
  if (item.id) row.id = `ep-${item.id}`
  row.innerHTML = `
    <span class="api-row__icon">${item.icon && ICONS[item.icon] ? ICONS[item.icon] : ICONS[group.icon] || ICONS.link}</span>
    <span class="api-row__main">
      <span class="api-row__name">${esc(item.name)}</span>
      <code class="api-row__url">${esc(url)}</code>
    </span>
    <span class="api-row__pill" data-state="idle">未检测</span>
    <button class="api-row__btn" type="button" data-probe>检测</button>
    <button class="api-row__btn api-row__btn--primary" type="button" data-copy>复制</button>`

  const pill = row.querySelector('.api-row__pill')
  row.querySelector('[data-probe]').addEventListener('click', () => probeApi(url, pill))

  const copyBtn = row.querySelector('[data-copy]')
  copyBtn.addEventListener('click', async () => {
    const ok = await copyText(url)
    if (!ok) {
      toast('复制失败，请手动选择')
      return
    }
    toast(`已复制 ${url}`)
    const old = copyBtn.textContent
    copyBtn.textContent = '已复制'
    row.classList.add('is-done')
    setTimeout(() => {
      copyBtn.textContent = old
      row.classList.remove('is-done')
    }, 1600)
  })
  return row
}

function renderEndpoints(groups) {
  const side = $('#apiSide')
  const list = $('#apiList')
  const foot = $('#apiFoot')
  const input = $('#search')
  if (!side || !list) return
  setupNavMarquee(input)

  const rows = groups.flatMap((g) => (g.items || []).map((it) => ({ item: it, group: g })))
  let active = 'all'
  let keyword = ''

  const shownRows = () =>
    rows.filter(
      (r) =>
        (active === 'all' || r.group.id === active) &&
        (!keyword || `${r.item.name || ''} ${r.item.path || ''} ${r.item.url || ''}`.toLowerCase().includes(keyword))
    )

  const sideBtn = (id, title, icon, count) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'side__item' + (id === active ? ' is-active' : '')
    b.dataset.group = id
    b.innerHTML = `<span class="side__icon">${icon}</span><span>${esc(title)}</span><em class="side__count">${count}</em>`
    b.addEventListener('click', () => {
      active = id
      side.querySelectorAll('.side__item').forEach((el) => el.classList.toggle('is-active', el.dataset.group === id))
      paint()
    })
    return b
  }

  const paint = () => {
    const shown = shownRows()
    list.innerHTML = ''
    if (!shown.length) {
      list.innerHTML = '<div class="api-empty">没有匹配的接口，换个词试试</div>'
    } else {
      shown.forEach((entry) => list.appendChild(buildApiRow(entry)))
    }
    if (foot) {
      const cats = active === 'all' ? groups.length : 1
      foot.innerHTML = `
        <span>${ICON_FOOT_API}共 ${shown.length} 个接口</span>
        <span>${ICON_FOOT_CAT}${cats} 个分类</span>`
    }
  }

  side.innerHTML = ''
  side.appendChild(sideBtn('all', '全部', ICON_SIDE_ALL, rows.length))
  groups.forEach((g) => side.appendChild(sideBtn(g.id, g.title, ICONS[g.icon] || ICONS.link, (g.items || []).length)))

  if (input) {
    input.addEventListener('input', () => {
      keyword = input.value.trim().toLowerCase()
      paint()
    })
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        input.focus()
      }
    })
  }

  paint()

  // 深链：#group-quote 选中分类；#ep-xxx 定位到某一行
  const hash = decodeURIComponent(location.hash.replace('#', ''))
  if (hash) {
    if (hash.indexOf('group-') === 0 && groups.some((g) => g.id === hash.slice(6))) {
      active = hash.slice(6)
      side.querySelectorAll('.side__item').forEach((el) => el.classList.toggle('is-active', el.dataset.group === active))
      paint()
    } else {
      const target = document.getElementById(hash)
      if (target) {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' })
        target.classList.add('is-flash')
        setTimeout(() => target.classList.remove('is-flash'), 1500)
      }
    }
  }
}

/* ---------- 顶栏滚动状态 + 启动 ---------- */
window.addEventListener('scroll', () => {
  const nav = $('.nav')
  if (nav) nav.classList.toggle('is-scrolled', window.scrollY > 8)
}, { passive: true })

boot()
