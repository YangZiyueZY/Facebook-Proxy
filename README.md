# Facebook Proxy · Cloudflare Worker 只读代理

**线上地址：[https://facebook.ailian.kdns.fr](https://facebook.ailian.kdns.fr)**（Worker `facebook-proxy` 已部署；`FB_COOKIE` 已写入 Worker secret）

把 Cloudflare Worker 变成轻量的 Facebook 阅读器：**帖子详情（正文、多图/视频、外链预览、互动统计、评论加载更多）、帖子/评论翻译（搜狗网页翻译，默认简体中文）、主页时间线（用户/公共主页可加载更多）、六类搜索（均可加载更多）、媒体代理与 JSON API**。
纯 ESM JavaScript、无构建步骤、无运行时依赖，全部页面服务端渲染，自带中英双语与深浅色主题。仅只读访问，不发布、不点赞、不评论、不写入任何 Facebook 数据。

> 自定义域名配置在 `wrangler.toml`：`facebook.ailian.kdns.fr`；备用地址为 `https://facebook-proxy.anxueshan2022.workers.dev`。
> 示例帖子：[https://www.facebook.com/share/p/1Sfy2Rmk47/](https://www.facebook.com/share/p/1Sfy2Rmk47/) → 站内打开 [https://facebook.ailian.kdns.fr/p/1Sfy2Rmk47](https://facebook.ailian.kdns.fr/p/1Sfy2Rmk47) 或首页粘贴链接。

---

## 1. 能力矩阵

| 能力 | 需要 FB_COOKIE | 说明 | 数据来源 |
|---|---|---|---|
| 帖子详情（正文/作者/时间/图片/视频） | 公开帖不需要；私密内容需要 | 分享短链、`/posts/...`、`/share/p/<code>`；相册多图按原图展示，视频可直接播放 | 帖子页内嵌 Relay JSON |
| 评论与互动统计 | 公开帖不需要 | 反应总数/评论总数/分享数、反应分布、顶层评论；支持「加载更多评论」翻页（GraphQL） | 同上 UFI 数据 + `CommentsListComponentsPaginationQuery` |
| 外链预览 / 引用转发 | 视帖子 | 外链标题、描述、缩略图；`attached_story` 等字段存在时解析一层引用 | 同上 |
| 主页（用户 / 公共主页 / 群组） | 公开主页不需要 | 头像/封面/简介/分类/粉丝文本、时间线帖子（用户/公共主页支持加载更多）、照片墙（最多 12 张） | 主页页内嵌 JSON + `ProfileCometTimelineFeedRefetchQuery` |
| 搜索（综合/帖子/用户/主页/群组/视频） | **必须** | 六个 tab 均支持「加载更多」（真实 GraphQL 翻页，游标为不透明 token） | 搜索页内嵌 `serpResponse` + `SearchCometResultsPaginatedResultsQuery` |
| 帖子/评论翻译（搜狗） | 不需要 | 帖子详情页自动翻译主帖与引用帖，评论按需翻译；默认简体中文（zh-CHS），可选 en/ja/ko/fr/de/ru/es；结果缓存 24h | 搜狗网页翻译 API（非官方，逆向） |
| 图片 / 视频 / 头像代理 | 不需要 | 白名单 `*.fbcdn.net`，视频透传 Range（可拖动进度条） | CDN 直连 |
| JSON API + CORS | 同上 | 统一信封，支持 OPTIONS 预检 | 同数据层 |
| 界面语言（中 / English） | 不需要 | Cookie `fbp_lang`，`/settings` 写入 | 页面设置 |
| /docs API 文档、/health 健康检查 | 不需要 | 中英双语、示例与错误码 | 内置 |
| Reels / 视频页 | 公开内容通常不需要 | 单独解析 Watch/Reel 数据并与视频投递片段合并；**互动数通常为空** | Reel 页内嵌数据 |

**只读**：对 Facebook 只发 GET 页面请求和只读 GraphQL 查询（`POST /api/graphql/` 的查询操作），不执行发帖、点赞、评论、私信等写操作；本 Worker 对外只支持 GET/HEAD/OPTIONS。

---

## 2. 架构

```
浏览器
  │
  ▼
Cloudflare Worker（src/index.js）
  ├─ /                         首页（搜索 + 粘贴 Facebook 链接）
  ├─ /post?url=<FB链接>        帖子详情（SSR；?comments_after=token 加载更多评论）
  ├─ /p/<shareCode>            分享短码帖子（分享短链自动解析）
  ├─ /u/<handle>               主页（/u/wongchai.kangkeeree.7、/u/id:123、/u/groups/slug；?cursor=token 翻页）
  ├─ /search?q=&tab=           搜索（top/posts/people/pages/groups/videos；?cursor=token 翻页）
  ├─ /post/comments?cursor=..  评论翻页 HTML 片段（供前端追加）
  ├─ /media/<base64url>        fbcdn 媒体代理（仅 *.fbcdn.net；Cache API + Range）
  ├─ /api/{post,p,profile,search,post/comments}  JSON（CORS *；cursor=<token> 翻页）
  ├─ /api/translate           搜狗翻译代理（GET/POST；默认目标 zh-CHS）
  ├─ /docs、/settings、/health、/robots.txt、/favicon.ico
  │
  ├─ src/fbclient.js           抓取（浏览器导航头 + Cookie）→ 内嵌 JSON 深查 → 统一数据模型
  ├─ src/translate.js          搜狗网页翻译：页面会话/cookie + MD5 签名 + 分块 + 缓存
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
6. **缓存**：页面 HTML 120s（Cache API，key 含语言与 Cookie 配置状态），搜索 60s，首页/文档 300s，API 响应头 60s，媒体 86400s。
7. **翻页（GraphQL）**：从页面 HTML 提取 `fb_dtsg`、`LSD`、`jazoest`、`__hs`、`__hsi`、`__spin_*` 等运行时会话参数，POST 到 Facebook 的持久化查询 `/api/graphql/`；原始游标存放在 Cache API，浏览器只拿到短 token（`c_` + 24 位 hex，TTL 1 小时）。
8. **翻译（搜狗网页接口）**：`src/translate.js` 先 GET `https://fanyi.sogou.com/text?keyword=&transfrom=auto&transto=zh-CHS&model=general` 获取页面 Cookie、`secretCode`、`uuid`，再 POST `https://fanyi.sogou.com/api/transpc/text/result`；请求体含 `from`/`to`/`text`/`client`/`fr`/`needQc`/`uuid`，签名 `s = md5(from + to + text + secretCode)`。长文本按 1800 字符分块；译文写入 Cache API 24h；同一 Worker isolate 内复用搜狗会话约 5 分钟（失效时自动刷新重试）。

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
npm test                        # 46 个用例：18 个代理通道/垫片 + 20 个解析/路由/缓存/媒体/翻页/翻译 + 8 个搜狗翻译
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

线上验收（顺序请求、间隔约 1.6s，避免触发风控）：

```bash
npm run verify:live                 # 默认验证 https://facebook.ailian.kdns.fr
VERIFY_BASE=http://localhost:8788 VERIFY_PROXY_DISABLE=1 npm run verify:live
```

脚本会依次验证 /health、翻译接口、搜索第 2 页 + 片段、主页第 2 页、评论第 2 页 + 片段。退出码：0 全部通过；2 表示 FB_COOKIE 缺失或失效（需要更新 secret，翻译检查仍会先执行）；1 其他失败。

如果自定义域名启用了地域访问限制（例如仅中国大陆 IP 可访问），本机不在大陆时可改用同一 Worker 的备用地址：

```bash
VERIFY_BASE=https://facebook-proxy.anxueshan2022.workers.dev npm run verify:live
```


---

## 6. 路由一览

| 路径 | 类型 | 说明 |
|---|---|---|
| `/` | HTML | 首页：搜索框、六类 tab 入口、粘贴 Facebook 链接直达、中英切换 |
| `/post?url=<FB链接>` | HTML | 帖子详情；`url` 支持完整链接、`/share/p/<code>`、`/reel/<id>`、`/videos/<id>`；`comments_after=<token>` 加载下一批评论，`fragment=1` 只返回评论片段 |
| `/post/comments?cursor=<token>&fragment=1` | HTML 片段 | 评论翻页片段，`X-FB-Next-Cursor` 响应头返回下一页 token |
| `/p/<shareCode>` | HTML | 分享短码（如 `/p/1Sfy2Rmk47`） |
| `/u/<handle>` | HTML | 主页：`wongchai.kangkeeree.7`、`Genshinimpact`、`id:61597466106311`、`groups/genshinimpactofficial`；`cursor=<token>` 加载下一页帖子，`fragment=1` 只返回帖子卡片片段 |
| `/search?q=&tab=top|posts|people|pages|groups|videos` | HTML | 搜索；`cursor=<token>` 加载下一页，`fragment=1` 只返回结果卡片片段；空查询显示搜索页 |
| `/media/<base64url>` | 二进制 | 仅允许 `https://*.fbcdn.net/*`；支持 `Range` 返回 206；完整响应缓存 86400s（≤20MB） |
| `/api/post?url=...`、`/api/p/<code>` | JSON | `{ok:true,data:Post}`；`commentsCursor` 为加载更多评论的 token |
| `/api/post/comments?cursor=<token>`（或 `?url=<FB链接>`） | JSON | `{ok:true,data:{comments,cursor}}`；`cursor` 为下一页 token；传 `url` 时从首批 SSR 评论之后开始 |
| `/api/profile/<handle>`（`?cursor=<token>`） | JSON | `{ok:true,data:Profile}`（group handle 含斜杠：`/api/profile/groups/<slug>`）；`cursor` 翻页；主页 `cursor` 字段在用户/公共主页上非空 |
| `/api/search?q=&tab=`（`?cursor=<token>`） | JSON | `{ok:true,data:SearchPage}`；`cursor` 翻页 |
| `/api/translate` | JSON | GET `?text=&to=&from=` 或 POST JSON `{text,to?,from?}`；默认 `to=zh-CHS`；返回 `{ok:true,data:{translation,from,to,same,engine}}`；不需要 `FB_COOKIE` |
| `/docs` | HTML | 中英 API 文档（字段表、错误码、示例；含翻译 API 与目标语言） |
| `/settings?lang=zh|en&back=/` | 302 | 写 `fbp_lang` Cookie 后跳回站内 `back`（拒绝站外/协议相对地址） |
| `/health` | JSON | `{ok,service,cookieConfigured,relayConfigured,ts}`，不包含 Cookie 值 |
| `/robots.txt`、`/favicon.ico` | - | 禁止索引 / 内联 SVG 图标 |

**翻页 token 约定**：所有 `cursor`（搜索 / 主页 / 评论）均为不透明短 token（`c_` + 24 位十六进制），不是 Facebook 原始游标。原始游标保存在 Worker 的 Cache API 中，TTL 1 小时、按数据中心隔离；token 失效或跨数据中心无法找到时返回 `400 BAD_REQUEST`（提示重新加载）。翻页片段接口的响应头 `X-FB-Next-Cursor` 给出下一页 token（空串表示没有更多）。页面在无 JS 时仍可回退到带 `cursor` / `comments_after` 的整页加载。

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

翻页示例：

```bash
# 搜索：初始响应给出 cursor，再次请求带上它
curl -s 'https://facebook.ailian.kdns.fr/api/search?q=genshin%20impact&tab=posts' > s1.json
CURSOR=$(node -p "require('./s1.json').data.cursor")
curl -s "https://facebook.ailian.kdns.fr/api/search?q=genshin%20impact&tab=posts&cursor=$CURSOR" > s2.json

# 主页：主页初始 cursor 仅对用户/公共主页非空（群组暂不支持加载更多）
curl -s 'https://facebook.ailian.kdns.fr/api/profile/wongchai.kangkeeree.7' > p1.json
PC=$(node -p "require('./p1.json').data.cursor")
curl -s "https://facebook.ailian.kdns.fr/api/profile/wongchai.kangkeeree.7?cursor=$PC" > p2.json

# 评论：从 /api/post 或 /api/post/comments?url= 开始
curl -s 'https://facebook.ailian.kdns.fr/api/post/comments?url=https%3A%2F%2Fwww.facebook.com%2F...' > c1.json
CC=$(node -p "require('./c1.json').data.cursor")
curl -s "https://facebook.ailian.kdns.fr/api/post/comments?cursor=$CC" > c2.json
```

翻译示例（默认简体中文；不需要 FB_COOKIE）：

```bash
# 默认 to=zh-CHS
curl -s -X POST 'https://facebook.ailian.kdns.fr/api/translate' \
  -H 'content-type: application/json' \
  --data '{"text":"Hello world"}'

# 指定目标语言
curl -s -X POST 'https://facebook.ailian.kdns.fr/api/translate' \
  -H 'content-type: application/json' \
  --data '{"text":"你好，世界。","to":"en"}'

# GET 方式（适合短文本/调试）
curl -s 'https://facebook.ailian.kdns.fr/api/translate?text=Good%20morning&to=ja'
```

响应：`{"ok":true,"data":{"translation":"...","from":"en","to":"zh-CHS","same":false,"engine":"sogou"}}`。`same=true` 表示译文与原文相同（源语言已是目标语言）。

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
- **翻译（搜狗）**：`GET https://fanyi.sogou.com/text?keyword=&transfrom=auto&transto=zh-CHS&model=general` 获取 `secretCode`/`uuid` 和页面 Cookie；`POST https://fanyi.sogou.com/api/transpc/text/result`，请求体 `{from,to,text,client:"pc",fr:"browser_pc",needQc:1,s,uuid,exchange:false}`，其中 `s = md5(from + to + text + secretCode)`；响应译文在 `data.translate.dit`。Worker 用纯 JS MD5 实现签名，分块翻译长文并缓存译文；搜狗会话 Cookie 复用约 5 分钟，遇 `s10` 自动刷新一次。

- **翻页（攻坚结论）**：通过真实登录态 Chromium 网络捕获发现，此前用脚本猜 GraphQL 参数报 `error 1357032` 是因为缺少完整的会话字段/请求头，并非接口不可用。Worker 现在复用页面 HTML 中的 `fb_dtsg` / `LSD` / `jazoest` 等参数，成功重放三个持久化查询：
  - 搜索：`SearchCometResultsPaginatedResultsQuery`，`doc_id=30075047865515231`；变量沿用页面初始预取器的 `args`，把 `cursor` 设为上一页 `serpResponse.results.page_info.end_cursor`。六个 tab 均实测可用。
  - 主页（用户/公共主页）：`ProfileCometTimelineFeedRefetchQuery`，`doc_id=29561801190145173`；`variables.id` 为主页数字 ID，`cursor` 来自主页 HTML 的 timeline `page_info.end_cursor`；响应是流式多 JSON 块，需从后续块提取 `data.page_info.end_cursor`。
  - 评论：`CommentsListComponentsPaginationQuery`，`doc_id=28308743072135464`；`variables.id` 为帖子 feedback id，`commentsAfterCursor` 为顶层评论 `page_info.end_cursor`，响应为 `data.node.comment_rendering_instance_for_feed_location.comments`。
  - 详情与请求格式见 [`research/pagination.md`](research/pagination.md)；早期侦察笔记 [`research/fb-api.md`](research/fb-api.md) 中“翻页不可用”的结论后来被上述真实浏览器捕获推翻。

---

## 8. 已知限制

1. **群组主页时间线暂不支持加载更多**：用户主页与公共主页使用 `ProfileCometTimelineFeedRefetchQuery` 已实现翻页；群组主页使用另一条查询 `GroupsCometFeedRegularStoriesPaginationQuery`（`doc_id=30160673620183003`，`data.node.group_feed` / `data.page_info`），已在真实浏览器中确认可翻页，但尚未接入 Worker 与页面。
2. **搜索翻页**：六个 tab 的「加载更多」均可用了；仍非确定性排序（同关键词每次抓取结果顺序/集合会变，已用 60s 缓存降低抖动）。翻页 token 存在 Cache API 中，TTL 1 小时且按数据中心隔离，过期/跨区会返回 `400 BAD_REQUEST` 并要求重新加载；不支持跳页。
3. **评论与回复**：顶层评论支持「加载更多评论」翻页；回复展开请求尚未实测（未在真实页面抓到带 `View N replies` 的样本），因此 `replies` 仍只展示 SSR/GraphQL 返回中已内嵌的回复，不能主动展开更多回复。
4. **翻页依赖真实浏览器观测到的持久化查询 ID 与变量结构**：`doc_id` 或 GK 开关变化时需更新常量（可用环境变量 `FB_SEARCH_DOC_ID` / `FB_PROFILE_DOC_ID` / `FB_COMMENTS_DOC_ID` 临时覆盖）。`UPSTREAM_RELAY` 仅覆盖页面 GET 抓取，GraphQL 翻页会直接连接 Facebook，若 Cloudflare 出口被限流则翻页不可用。
5. **翻页请求量**：加载更多评论每次会重新抓一次帖子 HTML 以提取会话参数（较慢，约数秒），未复用首屏 HTML；后续可优化为缓存 HTML/参数。
6. **Reel/视频详情的互动数**：Reel 页首屏缺少 UFI 汇总，`stats` 可能全为 `null`；视频本身与正文/作者可正常解析。普通帖子页中的视频有完整统计。
7. **转发/引用帖**：解析器防御性支持 `attached_story` / `work_reposted_story` / 相关 comet section，但本次未能抓到真实样本验证字段细节。
8. **群组帖子**：单独拿到群帖时，JSON 只有 `target_group.id`，`group.name` 可能解析不到；群组主页本身可正常读取，但暂不能翻页。
9. **媒体 URL 带签名与过期时间**：不要长期缓存原始 URL；URL 过期后重新打开页面/API 即可获得新链接。
10. **Facebook 页面结构随时变化**：解析器尽量多级兜底；若某天全部失效，优先检查 `research/` 探针并更新字段选择逻辑。
11. **大页面 CPU/内存**：`/search/videos` HTML 解压后可达数十 MB（内嵌 DASH manifest）；Worker 的 CPU/内存限制下可能较慢。普通帖子/主页 1–3.5MB，页面缓存后命中很快。
12. **会话风控**：短时间大量并发抓取（尤其同时多个浏览器/脚本共用同一 Cookie）可能触发 Facebook 将 Cookie 标记为 `logged-out`。如搜索返回 401/404 且页面变为登录页，请重新登录并更新 `FB_COOKIE`，并降低抓取频率。
13. **只读与合规**：仅供个人阅读学习；不要用于批量抓取、自动互动或再分发内容；遵守 Facebook 服务条款和当地法律。
14. **翻译（搜狗）限制**：走的是搜狗翻译网页的非官方接口，不是正式开放 API；若搜狗改版（页面字段、签名、接口路径变化）翻译会返回 `502 UPSTREAM_ERROR`，需要更新 `src/translate.js`。自动翻译目前只发生在帖子详情页的主帖/引用帖，评论需逐条点击；目标语言支持 `zh-CHS`（默认）、`en`、`ja`、`ko`、`fr`、`de`、`ru`、`es`，暂不支持简体↔繁体转换（实测搜狗对 `zh-CHT` 不转换）。单次请求文本上限 20000 字符，长文按 1800 字符分块；译文缓存 24h；翻译请求直接访问搜狗，不经过 `UPSTREAM_RELAY`；搜狗也可能对高频请求限流（返回 `429 RATE_LIMITED`）。
15. **翻译不依赖 Facebook Cookie**：`/api/translate` 是独立公开端点，会消耗服务器出口请求搜狗；请不要用它批量翻译或刷接口。

---

## 9. 目录结构

```
src/index.js          Worker 入口：路由、SSR、API、缓存、设置、错误处理
src/fbclient.js       数据层：抓取、重定向校验、Relay JSON 深查与统一模型
src/translate.js      搜狗翻译：会话获取、MD5 签名、分块、缓存、错误映射
src/media.js          媒体代理：白名单、Range、Cache API
src/pages/            SSR 页面：index(compose)/layout/post/docs/i18n/client
scripts/dev.mjs       本地 dev server（读取 .dev.vars、内存 caches、代理出站 fetch）
scripts/proxy-fetch.mjs  fetch 兼容的 HTTP/HTTPS 代理客户端
test/fb-fixtures.mjs  合成的 Relay HTML 夹具（无真实账号信息）
test/fbproxy.test.mjs 解析、路由、API、缓存、媒体、设置、错误、翻页与翻译端点共 20 例
test/translate.test.mjs 搜狗翻译：MD5/签名、语言、分块、缓存、会话刷新共 8 例
test/proxy-fetch.test.mjs  代理通道与 dev 基础设施共 18 例
research/fb-api.md    早期接口侦察笔记（翻页结论已被 pagination.md 更新）
research/pagination.md 翻页攻坚：真实浏览器捕获、GraphQL 请求/变量/游标、结论与限制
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
- **响应头 `x-proxy-cache`**：`HIT` 表示命中 Cache API；`x-proxy-ms` 是 Worker 侧耗时；翻页片段响应头 `X-FB-Next-Cursor` 是下一页 token。
- **翻页返回 400 / “翻页状态已过期”**：token 只在 Cache API 中保留 1 小时且按数据中心隔离；刷新页面重新加载即可。若页面本身登录态失效，先更新 `FB_COOKIE`。
- **翻页返回 502 且 GraphQL error 1357032**：多为 Cookie 已失效或页面 HTML 中未取到有效 `fb_dtsg`/`LSD`；刷新 Cookie 后重试。若 `doc_id` 失效，可用 `FB_SEARCH_DOC_ID` / `FB_PROFILE_DOC_ID` / `FB_COMMENTS_DOC_ID` 临时覆盖。
- **会话被登出（set-login: logged-out）**：重新登录 Facebook，重新导出 Cookie 并 `wrangler secret put FB_COOKIE`；避免多个脚本/浏览器同时大量抓取。
- **部署凭据**：`CLOUDFLARE_API_TOKEN` 需具备 Workers Scripts 编辑与对应 zone 的 DNS/Workers 自定义域名权限。若 `wrangler whoami` 提示 invalid access token，请更新 token 或先 `wrangler login`。
- **翻译返回 502**：先直接验证 `curl -X POST 'https://<站点>/api/translate' -H 'content-type: application/json' -d '{"text":"hello"}'`。若搜狗页面结构变化或出口被限流，检查 `src/translate.js` 中的 `PAGE_URL`/`API_URL`、`secretCode`/`uuid` 解析与 MD5 签名；`errorCode=s10` 通常是搜狗会话/Cookie 失效，Worker 会自动刷新一次。
- **翻译请求变慢**：首次翻译需先抓搜狗页面（约 0.5–1s）再调接口，译文缓存 24h、会话缓存 5 分钟；连续翻译同一内容会很快。

---

## 11. 合规声明

本项目仅提供只读的页面解析与媒体代理，不绕过登录验证，不提供自动登录、批量抓取、发布、点赞、评论或私信功能。使用前请确认你拥有所访问内容的查看权限，并遵守 Facebook 服务条款；因使用不当造成的账号限制或法律风险由使用者自行承担。


---

## 12. 开源协议

本项目以 **GNU Affero General Public License v3.0（AGPL-3.0-only）** 发布。

- 完整许可条款见 [LICENSE](LICENSE)（英文原文，具有法律效力）：<https://www.gnu.org/licenses/agpl-3.0.html>。
- 你可以自由使用、修改和分发本项目，包括商业用途；分发时须保留版权与许可声明。
- **AGPL 的网络使用条款**：如果你修改了本项目，并通过网络向用户提供修改后的版本（例如部署为公开的 Worker 服务），必须向这些用户提供对应的完整源代码。
- 衍生作品须以相同协议开放；本项目不提供任何担保，完整免责声明以 LICENSE 为准。

Copyright (C) 2026 Facebook-Proxy contributors.
