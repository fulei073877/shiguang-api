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
│   └── tvbox.json     # TVBox 兜底配置（3 条）；完整版构建时生成
├── functions/api/     # Pages Functions，按文件路径生成路由
│   ├── wallpaper.js   # /api/wallpaper（302 随机图 / ?format=json）
│   ├── quote.js       # /api/quote（纯文本 / ?withAuthor=1 / ?format=json）
│   ├── hits.js        # /api/hits（页脚访问计数，走 KV；没绑 KV 就内存计数）
│   ├── tvbox.js       # /api/tvbox（配置 / ?format=list / ?mode=repo）
│   └── joke.js 等      # /api/joke、/api/humor、/api/tvbox-js（旧路径别名已全部删除）
├── index.html         # 首页：三栏玻璃卡
├── endpoints.html     # 全部接口：左分类 + 右列表（搜索 + 分类筛选）
├── styles/            # tokens · layout · components · endpoints
├── js/app.js          # 渲染、复制、Toast、渐隐展开
├── logo/              # 拾光 logo 与 favicon（内联 SVG，2.6KB，改配色只动 rect 的 gradient）
├── build.mjs          # 构建：静态产物 + 图片清单快照 + TVBox 配置生成
├── scripts/
│   ├── tvbox-source.mjs    # TVBox 配置取数与路径绝对化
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
| 换 TVBox 线路来源 | 改 `scripts/tvbox-source.mjs` 顶部的源地址，重新构建即可 |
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
| `/api/tvbox` | TVBox 配置 JSON（内置 221 条 drpy 线路） |
| `/api/tvbox?format=list` | 线路数组 `[{name, api, type}]` |
| `/api/tvbox?mode=repo` | 备用多仓地址 `{"urls":[…]}` |
| `/api/hits` | 站点访问计数 `{"total":123,"today":9,"date":"2026-12-21","persistent":true}` |
| `/api/hits?hit=1` | 同上，先记一次访问再返回（页脚每次加载调一次） |
| `/api/hits?plain=1` | 只返回累计次数的纯文本 |

旧路径别名已全部删除，现在只保留上表这些新路径；访问已下线的旧地址会直接 404。

所有接口都带 `Access-Control-Allow-Origin: *`，可以直接前端 fetch；随机接口是 `no-store`，不会被 CDN 定死成一张。

## TVBox 内置线路怎么来的

`/api/tvbox` 下发的配置由 `scripts/tvbox-source.mjs` 在**构建时**生成（`build.mjs` 会调它），仓库里 `data/tvbox.json` 只是一份 3 条的兜底：

1. 拉一份公开维护的 TVBox 配置（源地址写在脚本顶部，默认是高天流云的 js 版）；
2. 只保留 **drpy 类** 线路，也就是 `api` 指向 `drpy2.min.js`、`ext` 指向一份 js 脚本的站点——这类线路自己解析、**不需要 spider jar**，也就不受"jar 下不下来"的影响；
3. 把 `./lib/...`、`./js/...` 这类相对路径换成 jsDelivr 绝对地址，客户端直接就能取到脚本；
4. 剔掉几个已知取不到的脚本，输出 221 条线路 + 2 条直播源 + 11 个解析。

构建环境拉不到源时不会失败，直接用手写的那 3 条兜底，站照常起来。

为什么不打包 jar：jsDelivr 会拒 `.jar`（403），其它常见 jar 域名又不通，把 jar 塞进自己仓库既占体积又容易过期；drpy 路线没有这个包袱。

线路由第三方维护，**会失效**，这是这类接口的常态。失效换一条即可，或把 `/api/tvbox?mode=repo` 填进支持多仓的客户端。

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
