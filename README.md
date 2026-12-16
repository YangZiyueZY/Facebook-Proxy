# Facebook Proxy · Cloudflare Worker 只读代理

**线上地址：[https://facebook.ailian.kdns.fr](https://facebook.ailian.kdns.fr)**（Worker `facebook-proxy` 已部署；`FB_COOKIE` 已写入 Worker secret）

把 Cloudflare Worker 变成轻量的 Facebook 阅读器：**帖子详情（正文、多图/视频、外链预览、互动统计、评论）、主页初始时间线、六类搜索、媒体代理与 JSON API**。
纯 ESM JavaScript、无构建步骤、无运行时依赖，全部页面服务端渲染，自带中英双语与深浅色主题。仅只读访问，不发布、不点赞、不评论、不写入任何 Facebook 数据。

> 自定义域名配置在 `wrangler.toml`：`facebook.ailian.kdns.fr`；备用地址为 `https://facebook-proxy.anxueshan2022.workers.dev`。
> 示例帖子：[https://www.facebook.com/share/p/1Sfy2Rmk47/](https://www.facebook.com/share/p/1Sfy2Rmk47/) → 站内打开 [https://facebook.ailian.kdns.fr/p/1Sfy2Rmk47](https://facebook.ailian.kdns.fr/p/1Sfy2Rmk47) 或首页粘贴链接。

---

## 1. 能力矩阵

| 能力 | 需要 FB_COOKIE | 说明 | 数据来源 |
|---|---|---|---|
| 帖子详情（正文/作者/时间/图片/视频） | 公开帖不需要；私密内容需要 | 分享短链、`/posts/...`、`/share/p/<code>`；相册多图按原图展示，视频可直接播放 | 帖子页内嵌 Relay JSON |
| 评论与互动统计 | 公开帖不需要 | 反应总数/评论总数/分享数、反应分布、顶层评论（回复正文通常不在首屏 HTML 中） | 同上 UFI 数据 |
| 外链预览 / 引用转发 | 视帖子 | 外链标题、描述、缩略图；`attached_story` 等字段存在时解析一层引用 | 同上 |
| 主页（用户 / 公共主页 / 群组） | 公开主页不需要 | 头像/封面/简介/分类/粉丝文本、首页时间线帖子、照片墙（最多 12 张） | 主页页内嵌 JSON |
| 搜索（综合/帖子/用户/主页/群组/视频） | **必须** | 每个 tab 取首屏结果；不提供「加载更多」 | 搜索页内嵌 `serpResponse` |
| 图片 / 视频 / 头像代理 | 不需要 | 白名单 `*.fbcdn.net`，视频透传 Range（可拖动进度条） | CDN 直连 |
| JSON API + CORS | 同上 | 统一信封，支持 OPTIONS 预检 | 同数据层 |
| 界面语言（中 / English） | 不需要 | Cookie `fbp_lang`，`/settings` 写入 | 页面设置 |
| /docs API 文档、/health 健康检查 | 不需要 | 中英双语、示例与错误码 | 内置 |
| Reels / 视频页 | 公开内容通常不需要 | 单独解析 Watch/Reel 数据并与视频投递片段合并；**互动数通常为空** | Reel 页内嵌数据 |

**只读**：没有 POST 到 Facebook 的业务请求；只支持 GET/HEAD/OPTIONS 访问本 Worker。

---

## 2. 架构

```
浏览器
  │
  ▼
Cloudflare Worker（src/index.js）
  ├─ /                         首页（搜索 + 粘贴 Facebook 链接）
  ├─ /post?url=<FB链接>        帖子详情（SSR）
  ├─ /p/<shareCode>            分享短码帖子（分享短链自动解析）
  ├─ /u/<handle>               主页 + 初始时间线（/u/wongchai.kangkeeree.7、/u/id:123、/u/groups/slug）
  ├─ /search?q=&tab=           搜索（top/posts/people/pages/groups/videos）
  ├─ /media/<base64url>        fbcdn 媒体代理（仅 *.fbcdn.net；Cache API + Range）
  ├─ /api/{post,p,profile,search}  JSON（CORS *）
  ├─ /docs、/settings、/health、/robots.txt、/favicon.ico
  │
  ├─ src/fbclient.js           抓取（浏览器导航头 + Cookie）→ 内嵌 JSON 深查 → 统一数据模型
  ├─ src/media.js              媒体白名单、Range、缓存
  └─ src/pages/**              SSR 页面（内联 CSS/JS，无外部资源）
         │
         ▼
   www.facebook.com / *.fbcdn.net
   （本地开发经 127.0.0.1:7897；线上如出口被拦可配置 UPSTREAM_RELAY）
```

### 数据通道

1. **HTML 抓取**：带完整浏览器导航头（UA、Accept、sec-fetch 等）。研究记录表明缺这些头时 Facebook 常返回 HTTP 400。
2. **重定向**：手动跟随，只允许跳转到 Facebook 域名；跳转到站外立即报错，避免把 Cookie 带到第三方。
3. **数据提取**：解析 `<script type="application/json">` 内的 Relay 数据块，按对象特征深查，不依赖块编号（每次抓取块编号会变）。
4. **候选选择**：帖子页可能内嵌推荐/相关帖子，按 `video id`、`pfbid`、帖子 ID 和字段完整度筛选目标帖。
5. **媒体代理**：数据层只输出 `/media/<base64url(原始 fbcdn URL)>`，浏览器不直接访问 Facebook CDN。
6. **缓存**：页面 HTML 120s（Cache API，key 含语言与 Cookie 配置状态），搜索首屏 60s，首页/文档 300s，API 响应头 60s，媒体 86400s。

---

## 3. 凭据与配置

| 变量 | 位置 | 说明 |
|---|---|---|
| `FB_COOKIE` | 线上 secret / 本地 `.dev.vars` | Facebook 登录 Cookie 整串（至少包含 `c_user` 与 `xs`）。**不要写进代码或提交仓库**。 |
| `UPSTREAM_RELAY` | 可选 | 形如 `https://relay.example.com/fetch?u={url}`（也兼容 `?u=` 拼接）。Cloudflare 出口被 Facebook 拦截时，让 Worker 通过你自己的中继取数据。 |
| `FB_USER_AGENT` | 可选 | 覆盖默认浏览器 UA。 |
| `FB_PROXY_URL` / `FB_PROXY_DISABLE` | 仅本地开发 | 默认代理 `http://127.0.0.1:7897`；`FB_PROXY_DISABLE=1` 时不走代理（直连对照）。 |

- 本地：`.dev.vars`（已 gitignore，权限 600），模板见 `.dev.vars.example`。
- 线上：`wrangler secret put FB_COOKIE`。秘密值不会出现在页面、JSON、日志或 /health 中；/health 只返回 `cookieConfigured`。
- 当前本地 Cookie 由用户在本会话中提供，仅写入被忽略的 `.dev.vars`；**不要把 `.dev.vars` 分享或提交**。
- 登录态失效时搜索会返回 401 并提示更新 `FB_COOKIE`；公开帖与公开主页仍可浏览。

> ⚠️ 公开部署提示：Worker 会把你的 FB_COOKIE 用于所有访问者的上游请求。任何知道站点地址的人都能通过该 Worker 以你的登录态读取公开内容，搜索功能也会消耗你的会话配额。
> 强烈建议用 **Cloudflare Access**（Zero Trust）保护整个站点，或只在自己可信的网络中访问；不要公开宣传该地址。

---

## 4. 本地运行

本机需要能访问 Facebook：默认走 Clash 的 `http://127.0.0.1:7897`。workerd 不识别 `HTTPS_PROXY`，因此本地用 Node 包装 Worker 的 `fetch` 并注入代理版 `fetch`。

```bash
npm install                     # 仅 wrangler（devDependency）
cp .dev.vars.example .dev.vars  # 填入 FB_COOKIE；本仓库已有本地 .dev.vars（被忽略）
npm run dev                     # http://localhost:8787，出站走 127.0.0.1:7897
PORT=8788 npm run dev           # 8787 被占用时换端口
FB_PROXY_DISABLE=1 npm run dev  # 直连对照（本机通常不可用）
npm test                        # 32 个用例：18 个代理通道/垫片 + 14 个解析/路由/缓存/媒体
```

- `scripts/proxy-fetch.mjs`：实现 fetch 兼容的 HTTP/HTTPS 代理客户端（CONNECT 隧道、gzip/br/deflate 解压、重定向、流/二进制、AbortSignal）。
- `scripts/dev.mjs`：读取 `.dev.vars`（不打印值）、提供内存版 `caches.default`、收集 `waitUntil`、逐请求日志（方法/路径/状态/耗时，不记录 Cookie 或请求头）。
- dev server 只用于本地调试，生产由 Cloudflare 直接运行 `src/index.js`。

常用冒烟：

```bash
curl -i http://127.0.0.1:8787/health
curl -s 'http://127.0.0.1:8787/post?url=https%3A%2F%2Fwww.facebook.com%2Fshare%2Fp%2F1Sfy2Rmk47%2F' | grep -o '<title>[^<]*'
curl -s 'http://127.0.0.1:8787/api/search?q=genshin%20impact&tab=posts' | head -c 300
```

---

## 5. 部署到 Cloudflare

```bash
# 1) 写入登录 Cookie（整串 Cookie 请求头；通过 stdin 传入，避免进入 shell 历史）
printf '%s' 'c_user=...; xs=...; datr=...; fr=...; sb=...; ps_l=1; ps_n=1' | npx wrangler secret put FB_COOKIE

# 2) 部署（首次会在账号下创建 worker；wrangler.toml 已配置 facebook.ailian.kdns.fr 自定义域名）
CLOUDFLARE_API_TOKEN=... npx wrangler deploy

# 3) 验证
curl -s https://facebook.ailian.kdns.fr/health
curl -s 'https://facebook.ailian.kdns.fr/post?url=https%3A%2F%2Fwww.facebook.com%2Fshare%2Fp%2F1Sfy2Rmk47%2F' | grep -o '<title>[^<]*'
```

- 若不需要自定义域名，删除 `wrangler.toml` 的 `routes` 一行，使用默认的 `facebook-proxy.<子域>.workers.dev`。
- **若 Cloudflare 出口访问 Facebook 被拦（400/403/429）**：部署一个转发服务 `GET /fetch?u=<encodeURIComponent(url)>`（原样透传状态码、Content-Type、二进制与 HTML，并使用请求中携带的 Cookie/UA 等头），然后：

```bash
npx wrangler secret put UPSTREAM_RELAY   # 例如 https://relay.example.com/fetch?u={url}
npx wrangler deploy
```

- 媒体请求同样会经过中继（用于 fbcdn），请确保中继支持二进制与 Range 头透传。
- **更新 Cookie**：重新执行 `wrangler secret put FB_COOKIE` 即可，无需重新部署代码（Worker 下次请求生效）。

---

## 6. 路由一览

| 路径 | 类型 | 说明 |
|---|---|---|
| `/` | HTML | 首页：搜索框、六类 tab 入口、粘贴 Facebook 链接直达、中英切换 |
| `/post?url=<FB链接>` | HTML | 帖子详情；`url` 支持完整链接、`/share/p/<code>`、`/reel/<id>`、`/videos/<id>` |
| `/p/<shareCode>` | HTML | 分享短码（如 `/p/1Sfy2Rmk47`） |
| `/u/<handle>` | HTML | 主页：`wongchai.kangkeeree.7`、`Genshinimpact`、`id:61597466106311`、`groups/genshinimpactofficial` |
| `/search?q=&tab=top|posts|people|pages|groups|videos` | HTML | 搜索首屏结果；空查询显示搜索页 |
| `/media/<base64url>` | 二进制 | 仅允许 `https://*.fbcdn.net/*`；支持 `Range` 返回 206；完整响应缓存 86400s（≤20MB） |
| `/api/post?url=...`、`/api/p/<code>` | JSON | `{ok:true,data:Post}` |
| `/api/profile/<handle>` | JSON | `{ok:true,data:Profile}`（group handle 含斜杠：`/api/profile/groups/<slug>`） |
| `/api/search?q=&tab=` | JSON | `{ok:true,data:SearchPage}` |
| `/docs` | HTML | 中英 API 文档（字段表、错误码、示例） |
| `/settings?lang=zh|en&back=/` | 302 | 写 `fbp_lang` Cookie 后跳回站内 `back`（拒绝站外/协议相对地址） |
| `/health` | JSON | `{ok,service,cookieConfigured,relayConfigured,ts}`，不包含 Cookie 值 |
| `/robots.txt`、`/favicon.ico` | - | 禁止索引 / 内联 SVG 图标 |

### 错误信封

```json
{
  "ok": false,
  "error": {
    "status": 401,
    "code": "AUTH_REQUIRED",
    "message": "搜索需要配置有效的 Facebook 登录 Cookie（FB_COOKIE）",
    "authRequired": true
  }
}
```

错误码：`AUTH_REQUIRED`、`BAD_REQUEST`、`NOT_FOUND`、`METHOD_NOT_ALLOWED`、`RATE_LIMITED`、`UPSTREAM_TIMEOUT`、`UPSTREAM_ERROR`、`INTERNAL_ERROR`。
HTML 页面错误时会渲染对应状态码的错误页；401 且在英文界面时提示信息会被翻译为英文。

### JSON 示例

```bash
curl -s 'https://facebook.ailian.kdns.fr/api/post?url=https%3A%2F%2Fwww.facebook.com%2Fshare%2Fp%2F1Sfy2Rmk47%2F' > post.json
curl -s 'https://facebook.ailian.kdns.fr/api/search?q=genshin%20impact&tab=posts' > search.json
curl -s 'https://facebook.ailian.kdns.fr/api/profile/wongchai.kangkeeree.7' > profile.json
```

`Post.media[].src` 已是相对媒体路径 `/media/...`；如需绝对地址请拼接站点 origin。媒体令牌会过期，请重新请求帖子/API 获取新的链接，不要长期保存。

---

## 7. 解析要点（实现摘要）

- **帖子**：外层 Story（`node_v2` / 时间线 edge.node / 搜索 `view_model.*.story`）+ `comet_sections.content.story` 内层正文；作者头像常只在内层 `actors[].profile_picture`。
- **相册**：`styles.attachment.all_subattachments.nodes[].media`（以及 `*_subattachments` 兜底）；单图用 `photo_image.uri` 优先于 `image.uri`；按媒体 id/路径去重。
- **视频**：`Video` 附件中的 `videoDeliveryResponseFragment.videoDeliveryResponseResult.progressive_urls`（按 HD/码率优先选一个 mp4），封面优先 `preferred_thumbnail.image.uri` 或 `first_frame_thumbnail`。
- **Reel 两段式解析**：`/reel/<id>/` 首屏 JSON 里的主的 Story 可能只有稀疏视频对象；解析器会扫描同一 HTML 中其它 JSON 的完整视频投递片段并按视频 id 合并，同时从 `media.owner.displayPicture` 补作者头像。
- **外链**：识别 `title_with_entities`、`web_link.url`、`large_share_image` 等字段；`l.facebook.com/l.php?u=...` 会解包为真实外链；站内 `photo.php` 链接不会误判为外链。
- **主页**：用户/公共主页从 `profile_header_renderer.user` 读头部；群组从 `profile_header_renderer.group`，封面兼容 `cover_renderer.cover_photo_content`；粉丝/成员文本按 URI 或 `group_member_profiles.formatted_count_text`；照片墙取 `PHOTOS` tile 的 Photo 节点。
- **搜索**：`serpResponse.results.edges[].rendering_strategy` 递归取 `SearchPostViewModel` / `SearchNativeVideoViewModel` / `SearchProfileViewModel`；`top` 的 `result_rendering_strategies` 也会展开；`profiles[].kind` 由 `__typename`、URL 与 role 综合判断。
- **登录识别**：优先使用响应头 `set-login: logged-out`；其次登录页特征（`login_form`、邮箱/密码表单等）。无 Cookie 或 Cookie 失效时搜索接口返回 404，本 Worker 转成 401 并提示。

更详细的接口侦察（含字段路径、样本、GraphQL 翻页失败记录）见 [`research/fb-api.md`](research/fb-api.md)。

---

## 8. 已知限制

1. **主页时间线只有首屏**：主页 SSR 通常只带 1–2 条帖子（公共主页/群组 1 条）。FB 的加载更多需要 GraphQL，当前会话下不可用；因此不做时间线翻页。
2. **搜索不能翻页**：`cursor` 固定为 `null`，页面不显示「加载更多」。每个 tab 初始仅 5–7 条，且同一关键词每次抓取顺序/集合可能变化（已用 60s 缓存降低抖动）。
3. **评论回复**：首屏 HTML 仅含顶层评论；回复正文通常需要额外展开接口。SSR 里带出 `replies_connection` 时会展示一层回复，否则只有评论总数。
4. **Reel/视频详情的互动数**：Reel 页首屏缺少 UFI 汇总，`stats` 可能全为 `null`；视频本身与正文/作者可正常解析。普通帖子页中的视频有完整统计。
5. **转发/引用帖**：解析器防御性支持 `attached_story` / `work_reposted_story` / 相关 comet section，但本次未能抓到真实样本验证字段细节。
6. **群组帖子**：单独拿到群帖时，JSON 只有 `target_group.id`，`group.name` 可能解析不到；群组主页本身可正常读取。
7. **媒体 URL 带签名与过期时间**：不要长期缓存原始 URL；URL 过期后重新打开页面/API 即可获得新链接。
8. **Facebook 页面结构随时变化**：解析器尽量多级兜底；若某天全部失效，优先检查 `research/` 探针并更新字段选择逻辑。
9. **大页面 CPU/内存**：`/search/videos` HTML 解压后可达数十 MB（内嵌 DASH manifest）；Worker 的 CPU/内存限制下可能较慢。普通帖子/主页 1–3.5MB，页面缓存后命中很快。
10. **只读与合规**：仅供个人阅读学习；不要用于批量抓取、自动互动或再分发内容；遵守 Facebook 服务条款和当地法律。

---

## 9. 目录结构

```
src/index.js          Worker 入口：路由、SSR、API、缓存、设置、错误处理
src/fbclient.js       数据层：抓取、重定向校验、Relay JSON 深查与统一模型
src/media.js          媒体代理：白名单、Range、Cache API
src/pages/            SSR 页面：index(compose)/layout/post/docs/i18n/client
scripts/dev.mjs       本地 dev server（读取 .dev.vars、内存 caches、代理出站 fetch）
scripts/proxy-fetch.mjs  fetch 兼容的 HTTP/HTTPS 代理客户端
test/fb-fixtures.mjs  合成的 Relay HTML 夹具（无真实账号信息）
test/fbproxy.test.mjs 解析、路由、API、缓存、媒体、设置、错误共 14 例
test/proxy-fetch.test.mjs  代理通道与 dev 基础设施共 18 例
research/fb-api.md    接口侦察笔记与探针用法
research/probe-*.mjs  可复跑探针（帖子/主页/搜索/认证/GraphQL）
CONTRACT.md           接口契约（冻结版 v1）
wrangler.toml         Worker 名称、入口、兼容日期、自定义域名与 vars
.dev.vars.example     本地环境变量模板（真实 .dev.vars 已忽略）
```

---

## 10. 运维笔记

- **搜索返回 401**：检查 `FB_COOKIE` 是否包含 `c_user` 与 `xs`，是否过期，或是否把整串 Cookie 错写成了文件名（curl 的 `-b file` 需要 Netscape 格式；本项目直接读取请求头字符串）。更新 secret 后立即生效。
- **HTTP 400（Sorry, something went wrong）**：多为上游请求缺少浏览器导航头被拒；请通过 Worker 访问，不要直接用普通 curl 验证 Facebook。
- **错误页/API 返回 `UPSTREAM_TIMEOUT`**：本地检查 7897 代理是否在线；线上检查 `UPSTREAM_RELAY` 是否可用。
- **Cache API 头部只读**：命中缓存后必须重建 `Response` 再改响应头（`src/index.js`、`src/media.js` 已处理，否则线上会出现 error 1101）。
- **HTML 缓存键**：包含 `__lang`（zh/en）与 `__hc`（是否配置可用 Cookie），所以切换语言/配置 Cookie 后不会命中旧页面。
- **响应头 `x-proxy-cache`**：`HIT` 表示命中 Cache API；`x-proxy-ms` 是 Worker 侧耗时。
- **部署凭据**：`CLOUDFLARE_API_TOKEN` 需具备 Workers Scripts 编辑与对应 zone 的 DNS/Workers 自定义域名权限。若 `wrangler whoami` 提示 invalid access token，请更新 token 或先 `wrangler login`。

---

## 11. 合规声明

本项目仅提供只读的页面解析与媒体代理，不绕过登录验证，不提供自动登录、批量抓取、发布、点赞、评论或私信功能。使用前请确认你拥有所访问内容的查看权限，并遵守 Facebook 服务条款；因使用不当造成的账号限制或法律风险由使用者自行承担。
