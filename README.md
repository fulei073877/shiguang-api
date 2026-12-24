# 拾光接口

自己搭的接口站：PC 随机壁纸、一言文案、TVBox 线路。页面与接口都跑在腾讯云 EdgeOne Makers 上，图片不存在本仓库，直接指向「拾光图床」的 GitHub 仓库。

- 站点：`https://api.073877.xyz`
- 图床：`https://img.073877.xyz`
- 博客：`https://blog.073877.xyz`

## 目录结构

```
.
├── data/
│   ├── site.json      # 站名、slogan、上线时间、图床配置、分组与接口条目、页脚
│   ├── quotes.json    # 一言文案池（123 条，[{text, from}]）
│   └── tvbox.json     # 与 tvbox/config.json 同一份成品配置（由它同步过来）
├── tvbox/             # TVBox 一体包：配置 + 线路脚本 + drpy2 + 爬虫 jar
│   ├── config.json    # 底版配置（csp + drpy 脚本线路；采集线路由构建时自动生成）
│   ├── js/            # drpy 线路脚本（必须明文 JS，见下文「脚本为什么必须明文」）
│   ├── api/           # drpy2.min.js 与公共库（pako / jsencrypt / node-rsa / gbk …）
│   ├── json/          # 线路用到的 json（live2cms / moli）
│   └── jar/pg.jar     # 3 条 csp 线路的爬虫 jar（1.85MB）
├── functions/api/     # Pages Functions，按文件路径生成路由
│   ├── wallpaper.js   # /api/wallpaper（302 随机图 / ?format=json）
│   ├── quote.js       # /api/quote（纯文本 / ?withAuthor=1 / ?format=json）
│   ├── hits.js        # /api/hits（页脚访问计数，走 KV；没绑 KV 就内存计数）
│   ├── iptv.js        # /api/iptv（自动抓取公开直播源，聚合成 m3u / txt / json）
│   ├── tvbox.js       # /api/tvbox（配置 / ?format=list / ?mode=repo）
│   └── joke.js 等      # /api/joke、/api/humor
├── index.html         # 首页：hero + 搜索 + 横向分类 + 分类清单（一个页面装完所有接口）
├── about.html         # 关于与免责
├── status.html        # 站点探活
├── styles/            # tokens · layout · components
├── js/app.js          # 渲染、分类筛选、复制、Toast
├── logo/              # 拾光 logo 与 favicon（内联 SVG，2.6KB，改配色只动 rect 的 gradient）
├── build.mjs          # 构建：静态产物 + 图片清单快照 + 拷贝 tvbox/
├── scripts/
│   ├── tvbox-source.mjs    # 读 tvbox/config.json（不再联网生成）
│   ├── preview-server.mjs  # 本地预览（静态 + 真跑函数）
│   ├── make-preview.mjs    # 打包单文件预览页
│   └── selftest.mjs        # 接口自测（不开浏览器）
├── manifest-cache/    # 构建时缓存的图床清单，断网也有数据
└── edgeone.json       # 构建命令、输出目录、Node 版本
```

## 本地预览

需要 Node 22。

```bash
node build.mjs                   # 生成 dist/
node scripts/preview-server.mjs  # 打开 http://localhost:8080
```

改 `data/*.json` 后重新 `node build.mjs` 再刷新页面即可；改了 `functions/` 下的代码要重启预览服务。

跑接口自测（会验证中文路径编码、清单兜底、旧路径别名）：

```bash
node build.mjs && node scripts/selftest.mjs
```

## 部署到 EdgeOne Makers

1. EdgeOne 控制台 → Pages / Makers → 新建项目 → 导入 Git 仓库 → 选 `fulei073877/shiguang-api`。
2. 构建配置按 `edgeone.json` 自动识别：构建命令 `node build.mjs`，输出目录 `dist`，Node 22。
3. 首次部署完成后绑定自定义域名（如 `api.073877.xyz`），开启免费 SSL。
4. 可选：建一个 KV 命名空间，绑定名为 `SG_KV`。不绑定也能跑，只是清单与「当前可用规则」的缓存挪到内存，冷启动会慢一点。

## 图片怎么来

图片不在本仓库，全部在「拾光图床」仓库：

- 仓库：`fulei073877/shiguang-images-hosting`，分支 `master`
- 目录：`PC/`（23 张，横屏）、`phone/`（91 张，竖屏），两个目录都开放

往 `PC/` 或 `phone/` 丢图 → push → 站点 5～10 分钟内自动能随机到，不用改任何代码。

地址规则与图床前端完全同款（jsDelivr）：

```
https://cdn.jsdelivr.net/gh/{{owner}}/{{repo}}@{{branch}}/{{path}}
```

想换 CDN，改 `data/site.json` 里 `image.rule` 一行即可，函数不用动。备胎规则写在 `image.fallbackRules`，主规则探活失败会自动顺位。

## 常见的改动

| 想做什么 | 改哪里 |
| --- | --- |
| 改站名、slogan、上线时间 | `data/site.json` 的 `name` / `hero` / `since` |
| 加一条接口 | `data/site.json` 的 `groups[].items` 加一项（`name`、`path`、`badge`、`id`） |
| 接口变多、只让常用的上首页 | 给常用项加 `"pinned": true`，其余自动进「查看全部」 |
| 加一句一言 | `data/quotes.json` 追加 `{ "text": "...", "from": "作者《出处》" }` |
| 加 / 换 TVBox 线路 | 编辑 `tvbox/config.json`，脚本丢进 `tvbox/js/`，再 `node build.mjs` |
| 再加一个尺寸目录 | 图床建目录 → `image.dirs` 加 `"tablet": "平板"` → `site.json` 图片组加条目 |
| 换 logo | 替换 `logo/logo.svg` 与 `logo/favicon.svg`（都是内联 SVG） |

## 接口一览

| 路径 | 返回 |
| --- | --- |
| `/api/wallpaper` | 302 到一张随机壁纸，**按 UA 自动选**：手机/平板→`phone/`，电脑→`PC/` |
| `/api/wallpaper?type=auto` | 同上，显式写自动 |
| `/api/wallpaper?type=pc` | 只从 `PC/` 抽（横屏） |
| `/api/wallpaper?type=phone` | 只从 `phone/` 抽（竖屏） |
| `/api/wallpaper?format=json` | `{"code":200,"type":"pc","dir":"PC","device":"desktop","total":23,"url":"…"}` |
| `/api/quote` | 纯文本一句 |
| `/api/quote?withAuthor=1` | `句子 —— 作者《出处》` |
| `/api/quote?format=json` | `{"code":200,"data":"…","from":"…"}` |
| `/api/joke` | 纯文本一句（2005 条文学摘录） |
| `/api/joke?withFrom=1` | `句子 —— 出处` |
| `/api/joke?format=json` | `{"code":200,"data":"…","from":"…","total":2005}` |
| `/api/humor` | 纯文本一句（93 条段子） |
| `/api/humor?withFrom=1` | `段子 —— 出处` |
| `/api/humor?format=json` | `{"code":200,"data":"…","from":"…","total":93}` |
| `/api/tvbox` | TVBox 配置 JSON（采集线路每天自动抓取探活 + drpy 脚本线路，脚本自带） |
| `/api/tvbox?format=list` | 线路数组 `[{name, api, type}]` |
| `/api/tvbox?mode=repo` | 备用多仓地址 `{"urls":[…]}` |
| `/tvbox/config.json` | 同一份配置的静态地址（不经函数，缓存更狠） |
| `/api/hits` | 站点访问计数 `{"total":123,"today":9,"date":"2026-12-21","persistent":true}` |
| `/api/hits?hit=1` | 同上，先记一次访问再返回（页脚每次加载调一次） |
| `/api/hits?plain=1` | 只返回累计次数的纯文本 |
| `/api/iptv` | 自动抓取聚合的直播源 m3u（免维护，TVBox 当直播地址用） |
| `/api/iptv?format=txt` | 同上，输出 `分组,#genre#` 的 txt 格式 |
| `/api/iptv?format=json` | `{"code":200,"total":528,"groups":[{"name":"央视频道","count":72,"channels":[{"name":"CCTV-1","url":"…"}]}]}` |
| `/api/iptv?group=央视,卫视` | 只保留指定分组 |
| `/api/iptv?ipv6=1` | 额外并入 IPv6 专用源（家里有 IPv6 才用） |
| `/api/iptv?refresh=1` | 跳过缓存立刻回源 |
| `/data/iptv.m3u` | 同一份直播列表的静态文件（每天定时刷新，不经函数） |

旧路径别名已全部删除，现在只保留上表这些新路径；访问已下线的旧地址会直接 404。

所有接口都带 `Access-Control-Allow-Origin: *`，可以直接前端 fetch；随机接口是 `no-store`，不会被 CDN 定死成一张。

## TVBox 内置线路怎么来的

现在是**自带一体包**，不再从上游拉取：`/api/tvbox` 下发的是仓库里 `tvbox/config.json` 的内容，构建时只做一件事——把整个 `tvbox/` 目录拷进 `dist/`。

1. 线路分四层，顺序就是「广告少 → 兜底」：**官源**（`type: 3`，名字带 `[官]`，直接抓央视频 / 优酷 / 芒果 / 360影视 / 腾讯 / 搜狗 / 虎牙等官方站点的免费内容，不经过采集站，没有插播广告，排最前面）→ **采集线路**（`type: 1`，苹果CMS 的 `/api.php/provide/vod`，只留 6 条兜底，广告主要来自这层）→ **其余 drpy 脚本线路**（`type: 3`，走 `https://api.073877.xyz/tvbox/api/drpy2.min.js`，`ext` 指向本站 `tvbox/js/`）→ **csp 线路**（酷狗 / KTV / 音悦台，走 `tvbox/jar/pg.jar`）；
2. 所有路径都是本站绝对地址，客户端不需要再访问 jsDelivr；
3. 源清单做过两轮体检：失效的、成人向的、网盘搜索类的一律剔除；上游整包里有 62 个脚本是「base64 套加密」的死文件（没密钥解不开），对应线路已停用；余下 118 条里 88 条源站首页可达；
4. 配置带 `notice` 免责声明与 38 条广告域名黑名单（`ads` 字段），客户端支持公告的话开屏就会弹。

改线路：直接编辑 `tvbox/config.json`，再 `node build.mjs`。新增脚本就丢进 `tvbox/js/`，配置里按 `https://api.073877.xyz/tvbox/js/xxx.js` 引用。

### 线路怎么做到免维护（跟直播源一套思路）

`scripts/tvbox-lines.mjs` 干三件事，构建时跑一次，GitHub Actions 每天 04:10 再跑一次：

1. **抓源池**：`scripts/fetch-seeds.mjs` 从公开聚合配置（LunaTV 完整版/精简版/禁18版、动态版 `pz.v88.qzz.io`）里取苹果 CMS 采集接口，加上 `scripts/tvbox-lines.mjs` 顶部的 `PRIORITY` 手工优先清单；同一主机只留一个入口（`vod` / `vod/from/xxx/at/json` 视为同一站）。
2. **逐个探活**：`?ac=detail&pg=1` 至少返回 10 条片单才算活，再补一刀 `?ac=detail&wd=斗罗大陆` 看能不能搜到；失败重试一次（采集中转经常抽风），两次都不过才判死。
3. **写快照**：活的按「手工优先 → 搜索命中数 → 片单数」排序，取前 `MAX_CMS`（现在 6）条写进 `data/tvbox-sites.json`，名字用站点本名。同时给 `tvbox/js` 脚本做体检，判死的 key 记进 `dropKeys`。

**drpy 线路怎么判死**（`judgeDrpy`，每天跑）：先读脚本里的 `host` / `url` / `class_url`，拼出「首页第一页」真实地址，然后

- 域名解析不到、连接被拒、首页 5xx → 死；
- 列表页 403 / 404 / 410 → 死（客户端里就是一张 404 图片，点一下还会崩）；
- 列表页 < 500 字节 → 死（点进去没有影片）；
- 列表页和站点首页内容一样 → 死（`fyclass` 被忽略，说明规则地址失效，永远空白）；
- JSON 接口型规则（苹果CMS / 私有 api）单独放行，不参与「和首页比对」。

`dropKeys` 每次重算、不记忆：今天被剔掉的线路，明天体检通了会自动回来。官源 10 条走白名单，不参与这套判断（它们打的是官方 API，形态和采集站不同）。

快照存在时，`scripts/tvbox-source.mjs` 按「官源（`OFFICIAL_ORDER` 里的顺序）→ 采集快照 → 其余 drpy → csp」拼配置，按 `dropKeys` 剔掉死脚本线路，并把**第一条例线的名字改成「拾光影库」**（客户端把首条线路名当标题显示，所以品牌名挂在官源首条上）；快照缺失时回退用 `tvbox/config.json` 里手写的那几条，构建永远不会没线路可用。这次探不到（比如构建机出口 IP 被拒）就沿用上一版快照，够用就不变。

> 广告这件事的实话：**只有央视频（CCTV）是官方流、没有贴片广告**。优酷/腾讯/芒果/360影视 这些「官源」抓的是它们自己的免费片，播放前照样插 15–90 秒贴片，避开不了——除非用户自己有会员 Cookie。采集站广告更多（m3u8 里还插段）。线路名不做广告标注（用户要求去掉），顺序上把央视频系排最前、采集站压到最后兜底。

对应的工作流：`.github/workflows/tvbox-refresh.yml`（每天 04:10 抓一轮，`data/tvbox-sites.json` 有变化才提交，提交触发 EdgeOne 重建，线上 `/api/tvbox` 自动换新）。手动想立刻刷：`node scripts/fetch-seeds.mjs` + `node scripts/tvbox-lines.mjs` + `node build.mjs`。

### 脚本为什么必须明文

上游整包里的 180 个脚本全被压成了 base64 文本：67 个是 base64(gzip(js))，51 个是 base64(js)，另 62 个是 base64(加密密文)、没有密钥无法还原。TVBox 的 drpy 引擎拿到 base64 字符串只会抛语法错误，于是**只有走 pg.jar 的 csp 线路（酷狗、KTV、音悦台）能用，其余 180 条全部打不开**。

现在 `tvbox/js/` 下能解的都解成了明文 JS（gzip 的先解压），62 个解不开的已从 `tvbox/config.json` 停用。以后加脚本务必确认是明文：以 `H4sI` 开头、或整份就是一段纯 base64 的 `.js` 都不能用。

### 什么不能动：`tvbox/api/模板.js`

`tvbox/api/` 下的文件不是「没用到的死文件」，而是引擎的硬依赖：`drpy2.min.js` 开头就 `import` 了 `./模板.js`、`./gbk.js`、`./json5.js`、`./jinja.js`、`./pako.min.js`、`./jsencrypt.js`、`./node-rsa.js`。少任何一个，整个 drpy2 引擎加载失败，**所有 JS 线路会同时报错，只剩走 jar 的 csp 线路（酷狗/KTV/音悦台）能用**。2026-12-24 就踩过这个坑：`模板.js` 被当成死文件删掉，结果全部线路失效。

另外 `drpy2.min.js` 还会 `import cheerio from "assets://js/lib/cheerio.min.js"` 与 `"assets://js/lib/crypto-js.js"`，这两个由客户端（影视仓/CatVod）自带的 assets 提供，不需要我们托管。

线路由第三方维护，**会失效**，这是这类接口的常态。失效换一条即可，或把 `/api/tvbox?mode=repo` 填进支持多仓的客户端。

### 官源脚本的两个坑（2026-12-24 修过）

1. **JS 数组没有 `.append()`**：`央视大全[官]` / `央视大全[优]` 原来的二级解析写了 `playFrom.append(...)`、`playList.append(...)`，一跑就抛异常，用户看到的现象是「详情页只有 1KB / 点开没集数」。已改成 `playUrls.map(...).join('#')`，`vod_play_url` 每项是 `集名$guid`。
2. **别拼死域名**：`hls09.cntv.myhwcdn.cn`、`hls.cntv.myalicdn.com` 两个老 CDN 已经解析不到，原脚本却把播放地址直接写在 `lazy` 里。现在统一走 `https://vdn.apps.cntv.cn/api/getHttpVideoInfo.do?pid=<guid>` 拿官方 `hls_url`（`hls.cntv.lxdns.com` / `newcntv.qcloudcdn.com`，实测 200）。改完的链路实测：分类列表 → 专辑集数 → `hls_url` → m3u8 全部 200。

以后改官源脚本先按这个顺序自查：列表接口 200 → 能出集数（不是 `errcode:1001 url error` 那 36 字节）→ `hls_url` 能 200 → 播放器能放。


## 直播源怎么来的（`/api/iptv`）

TVBox 配置里的 `lives` 只填了一个地址 `https://api.073877.xyz/api/iptv`，剩下全自动：

1. **每天自动刷一次快照**：`.github/workflows/iptv-refresh.yml` 北京时间 03:10 跑 `node scripts/iptv-build.mjs`，把结果写进 `data/iptv.json`（接口用）和 `data/iptv.m3u`（静态地址），有变化才提交，提交即触发 EdgeOne 重新构建；
2. `/api/iptv` 默认读这份快照，**0.1 秒级返回**；快照缺失时才现场抓；
3. 现场抓（`?live=1`）时并行拉 4 个公开源（Guovin/iptv-api 每天自动测活、vbskycn/iptv、YanG-1989/m3u、iptv-org 中国区），单个超时 9 秒、失败跳过，不影响其它源；
4. 抓回来统一解析（m3u 与 `#genre#` txt 都认）、清洗：丢掉内网地址（`127.0.0.1`/`192.168.*`）、录播广告（`.mp4` 结尾）、源作者的「更新时间/公告」占位条；
5. 分组归一到 央视 / 卫视 / 地方 / 专题 / 港澳台 / 国际 / 其他 七类，同名频道最多留 2 个源，每组还有条数上限（合计约 520 条）；
6. 输出 m3u（默认）、txt 或 json，并带 `Cache-Control` 让边缘再缓存 10 分钟。

要加源只改 `functions/api/iptv.js` 顶部的 `SOURCES` 数组，频道清单完全不用维护。IPv6 源（`http://[2409:…]` 这种）默认不并，`?ipv6=1` 才带上。

想自己手动刷一次：`node scripts/iptv-build.mjs`，产物在 `data/iptv.json`、`data/iptv.m3u`。静态直播地址是 `https://api.073877.xyz/data/iptv.m3u`（不经函数，最省事）。

## 稳定性设计

- **图片先验证再返回**：302 之前对该图发一次 HEAD，打不开就换一张（最多两次），避免跳到一个 404。
- **清单三级取数**：KV 缓存 → jsDelivr 实时清单 → 构建快照。任何一层挂了都不影响出图。
- **构建不依赖网络**：拉不到图床清单时用 `manifest-cache/` 里的上一次结果，构建不会失败。
- **页面不依赖接口**：`site.json` 读不到时用内置兜底配置，页面完整可用，只在顶部提示一条。
- **目录没配或里面没图时**，`?type=xxx` 明确 404，不会拿别的尺寸冒充。

## 已知边界

- 单张图建议 20MB 以内（jsDelivr 限制），超过会被清单过滤掉。
- EdgeOne 免费版：单文件 25MB、单项目 20000 文件、总存储 5GB（每次部署都占）、构建 500 次/月、单次 20 分钟。
- 国内访问 jsDelivr 偶尔抖动。若长期不稳，建议把图床绑一个自有域名反代（改 `image.rule` 一行），或换对象存储 + CDN。
- 本仓库的 `manifest-cache/` 是构建时自动更新的，请一并提交，断网构建才有兜底。
