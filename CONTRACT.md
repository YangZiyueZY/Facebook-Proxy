# Facebook Proxy · 接口契约（Lead 冻结版 v1）

目标：Cloudflare Worker 版 Facebook 只读代理，参照同级 `../X-Proxy` 的能力与 UX：单帖、媒体、主页时间线、搜索、JSON API、/docs、中英界面。

技术约束：纯 ESM JavaScript，无构建步骤，无第三方运行时依赖（Workers 原生 API + Node 内置模块）。不要 TypeScript，不要引入运行时 npm 依赖。只读，不写 Facebook。

## 环境变量 / secret

- `FB_COOKIE`：浏览器 Cookie 整串（含 c_user、xs、datr、fr、sb 等）。本地放 `.dev.vars`，线上 `wrangler secret put FB_COOKIE`。绝不写进代码、日志、页面、JSON 或仓库。
- `UPSTREAM_RELAY`：可选，形如 `https://relay.example.com/fetch?u={url}`；Cloudflare 出口被 Facebook 拦截时使用。
- `FB_USER_AGENT`：可选覆盖默认浏览器 UA。

## 数据层 `src/fbclient.js`（Lead 负责）

```js
export class FBError extends Error { status; code; authRequired; }
export async function getPost(ctx, input)       // input = { url } 或 { shareCode } -> Post
export async function getProfile(ctx, handle)   // handle 见下 -> Profile
export async function search(ctx, query, opts)  // opts = { tab: 'top'|'posts'|'people'|'pages'|'groups'|'videos' } -> SearchPage
export function proxyMediaUrl(absUrl)           // -> '/media/<base64url(absUrl)>'
export function hasUsableCookie(env)            // -> boolean
```

`ctx = { env, fetchImpl, waitUntil }`。`FBError` 字段：`status`（建议 HTTP 状态）、`code`、`message`、`authRequired`（缺/失效 Cookie 时为 true）。

### 内部路由 / href 规则

- 帖子内部链接：`Post.href = '/post?url=' + encodeURIComponent(Post.url)`；分享短码页面 `/p/<code>`。
- 主页内部链接：`Profile.user.href = '/u/' + handle`；handle 规则：
  - 用户名/主页名：`wongchai.kangkeeree.7`、`Genshinimpact`
  - profile.php：`id:<数字>`（如 `id:61597466106311`）
  - 群组：`groups/<slug>`（如 `groups/genshinimpactofficial`）
- 媒体链接：`proxyMediaUrl(url)` 生成 `/media/<base64url>`，只能代理 `https://*.fbcdn.net/*`。
- 搜索：`/search?q=<query>&tab=top`。

### 数据结构

```js
// Post
{
  id: '2925874727788672',
  href: '/post?url=...',
  url: 'https://www.facebook.com/wongchai.kangkeeree.7/posts/pfbid...', // 规范化后的 FB 链接
  createdAt: '2026-12-10T...' | null, // ISO
  text: '正文纯文本，保留换行',
  author: { id, name, href, avatar, url }, // avatar 已经过 /media 代理；url 为 FB 原始链接
  group: { name, href } | null,
  stats: { reactions: 216|null, comments: 9|null, shares: 13|null },
  reactions: [{ name: '赞', count: 143 }], // 可为 []
  media: [{ type: 'photo'|'video', src: '/media/...', poster: '/media/...'|null,
            width: 1023|null, height: 1537|null, alt: '' }], // 照片 src 为图片；视频 src 为 mp4 代理，poster 为封面图
  link: { url, title, description, image: '/media/...'|null } | null,
  comments: [Comment],
  shared: Post | null, // 转发/引用帖，最多一层
}

// Comment
{ id, author: { name, href, avatar }, text, createdAt: ISO|null, reactions: 0, replies: [Comment] }

// Profile
{
  user: {
    id, name, handle, href, avatar, cover: '/media/...'|null, bio: '',
    category: ''|null, followersText: ''|null, followingText: ''|null,
    verified: false, url: 'FB 原始主页链接'
  },
  posts: [Post],
  photos: [{ id, src: '/media/...', width, height }] // 可为 []
}

// SearchProfile（搜索主页结果）
{ id, name, href, avatar, kind: 'user'|'page'|'group', subtitle: '' }

// SearchPage
{ query, tab, posts: [Post], profiles: [SearchProfile], cursor: null|string }
```

所有字段必须存在；未知的可选值用 `null` / `[]` / `''`，模板里不要依赖可能缺失的字段。

## 页面层 `src/pages/`（子代理 ui 负责）

全部返回完整 HTML 字符串，服务端渲染，无客户端框架，无外部字体/CDN；样式内联；深浅色跟随系统；移动优先；图片 `loading="lazy"`（首图可 eager）。

```js
export function renderHomePage(opts)                       // 搜索框 + 粘贴 FB 链接直达
export function renderPostPage(post, opts)
export function renderProfilePage(profile, opts)
export function renderSearchPage(searchPage, opts)
export function renderDocsPage(opts)
export function renderErrorPage(status, message, extraHtml = '', opts = {})
```

`opts = { lang: 'zh'|'en', hasCookie: boolean, path: string }`（都可缺省，默认 `{lang:'zh',hasCookie:false,path:'/'}`）。

页面要求：
- 顶栏：站名、搜索框、语言切换（中文/English）、GitHub/文档链接（可省）。使用 `/settings?lang=xx&back=<当前地址>` 切换语言。
- 首页：搜索表单 GET `/search`，含 tab 选择或隐藏字段 `tab=top`；粘贴 FB 链接输入框（支持 `/post?url=` 表单提交）；说明搜索需要有效 FB Cookie（`hasCookie=false` 时提示）；“直接在地址栏打开 FB 链接”的兜底。
- 帖子页：作者头像/名字/时间、正文（保留换行，URL 可点击，hashtag 可链接到搜索）、媒体画廊（多图网格 + 点击灯箱大图，纯内联 JS；视频 `<video controls playsinline preload="metadata" poster>`）、链接预览卡、互动统计、反应分布、引用/转发帖、评论区（头像、名字、时间、正文、点赞数、回复，嵌套一层）、原始 FB 链接。分享短码路径 /p/:code 由 Worker 处理。
- 主页页：封面、头像、名字、简介、关注/粉丝文本、分类；背景有时间线帖子列表（复用帖子卡片，可折叠长文）；相册缩略图可选；空状态。
- 搜索页：搜索框保留查询词；tab 导航 top/posts/people/pages/groups/videos（保留 q）；帖子/视频结果列表或人物/主页/群组结果卡片；无结果与需要登录的错误提示；`cursor` 非空时可显示“加载更多”（若后端不支持翻页可不显示）。
- 错误页：状态码、消息、回到首页/重试；401 且 authRequired 时给出可操作说明（配置 FB_COOKIE）；`extraHtml` 原样插入。
- API 文档页 `/docs`：列出端点、参数、响应结构、错误码；中英。
- 导航里所有站内 `href` 用上面数据里的 `href` 字段，不要自拼 Facebook URL。
- 无外部资源；所有静态样式/脚本内联。表单需在无 JS 下可用。
- 页面里的内联 JS 必须谨慎处理引号/反斜杠（X-Proxy 踩过模板字符串吃掉 `\/` 的坑）。

页面只写 `src/pages/**`。可参考 `/home/kingdove/X-Proxy/src/pages/` 的风格与实现，但不要修改 X-Proxy。

## Worker 入口 `src/index.js` 与媒体 `src/media.js`（Lead 负责）

路由：
| 路径 | 说明 |
|---|---|
| `/` | 首页 |
| `/post?url=<FB链接>`、`/p/<shareCode>` | 帖子详情（SSR） |
| `/u/<handle>` | 主页 + 初始时间线 |
| `/search?q=&tab=` | 搜索 |
| `/media/<base64url>` | fbcdn 媒体代理（白名单 *.fbcdn.net，透传 Range） |
| `/api/post?url=`、`/api/p/<code>`、`/api/profile/<handle>`、`/api/search?q=&tab=` | JSON，CORS `*`，OPTIONS 预检 |
| `/docs` | API 文档 |
| `/settings?lang=zh\|en&back=/` | 写 `fbp_lang` Cookie 后 302 回 back（只允许站内相对路径） |
| `/health` | JSON 健康检查（不泄露 Cookie） |

缓存：HTML 120s（Cache API + s-maxage，key 含语言）；媒体 86400s immutable（带 Range 跳过缓存）；API 60s；登录错误/401 不缓存。

## 本地开发 `scripts/`（子代理 dev 负责）

- `scripts/dev.mjs`：`node:http` 起本地服务器（默认 8787，`PORT` 可改），包装 `src/index.js` 的 default.fetch；读取 `.dev.vars`（KEY=VALUE，可带引号）注入 env；`ctx.waitUntil` 收集 pending promise；提供 `caches.default` 内存垫片；日志 方法/路径/状态/耗时。
- `scripts/proxy-fetch.mjs`：让 Worker 内 `fetchImpl` 的出站请求走本机 HTTP 代理 `http://127.0.0.1:7897`（Clash），支持 HTTPS CONNECT、压缩响应、重定向、流/二进制、AbortSignal；`FB_PROXY_DISABLE=1` 关闭。可参考并复用 `/home/kingdove/X-Proxy/scripts/`。
- `test/proxy-fetch.test.mjs`：node:test 验证代理通道（可连本地测试 HTTP 服务，避免依赖外网）与 dev server 基本行为。

---

---

## 翻译扩展（v1.2，2026-12-17 实现）

- 数据层模块：`src/translate.js`
  - `translateText(ctx, text, { to, from })` → `{ translation, from, to, same, engine: "sogou" }`
  - 默认目标语言 `zh-CHS`（简体中文），源语言 `auto`；支持目标：`zh-CHS`、`en`、`ja`、`ko`、`fr`、`de`、`ru`、`es`。
  - 翻译走搜狗网页翻译接口（页面 Cookie + `secretCode`/`uuid` + `md5(from+to+text+secretCode)` 签名）；结果缓存 24h。
- Worker 端点：`GET /api/translate?text=&to=&from=`、`POST /api/translate`（JSON `{text,to?,from?}`），默认 `to=zh-CHS`；不需要 `FB_COOKIE`；CORS 允许 POST。
  - 成功响应：`{ ok:true, data:{ translation, from, to, same, engine } }`。
  - 400 参数/文本/语言错误；429 搜狗限流；502 搜狗上游错误。
- 页面层（src/pages/**）：帖子详情页主帖/引用帖自动翻译、目标语言选择（默认简体中文）、显示/隐藏译文与失败重试；评论区按需翻译按钮。
- 逆向细节与限制见 `research/sogou-translate.md`。

## 翻页扩展（v1.1，2026-12-16 实现）

- 数据层新增导出：`getProfilePosts(ctx, handle, { cursor })` → `{ posts, cursor }`；`getPostComments(ctx, input, { cursor })` → `{ comments, cursor, feedbackId }`。
- 数据层原始游标：`SearchPage.cursor`、`Profile.cursor`、`Post.commentsCursor`（均为 GraphQL 原始游标字符串或 null）。Worker 层会把它换成不透明的 `c_<24hex>` token（Cache API 保存原始游标，TTL 1 小时），对浏览器/API 只暴露 token。
- 新增字段（可选、向后兼容）：`Profile.cursor`、`SearchPage.cursor`、`Post.feedbackId`、`Post.commentsCursor`。
- Worker 新增/扩展路由：
  - `GET /api/search?q=&tab=&cursor=<token>`、`GET /api/profile/<handle>?cursor=<token>`
  - `GET /api/post/comments?cursor=<token>` 或 `?url=<FB链接>` → `{ ok:true, data:{ comments, cursor } }`
  - HTML 片段（响应头 `X-FB-Next-Cursor`）：`/search?...&cursor=<token>&fragment=1`、`/u/<handle>?cursor=<token>&fragment=1`、`/post?...&comments_after=<token>&fragment=1`、`/post/comments?cursor=<token>&fragment=1`
- 页面层新增导出：`renderSearchResultsFragment(searchPage, opts)`、`renderProfilePostsFragment(posts, opts)`、`renderCommentItems(comments, opts)`。
- GraphQL 查询名/持久化 ID 与变量说明见 `research/pagination.md`。

## 验证与上线（Lead 负责）

- 本地：`npm test` 全绿；通过 127.0.0.1:7897 真实抓取目标帖子、搜索、主页；浏览器截图自查。
- 线上：`wrangler deploy` 到 `facebook.ailian.kdns.fr`，`FB_COOKIE` 作为 Worker secret 写入；curl 冒烟帖子/搜索/媒体/API。
