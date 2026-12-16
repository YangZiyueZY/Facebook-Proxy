# Facebook 翻页攻坚记录（2026-12-16 晚）

> 结论先行：**搜索、用户/公共主页时间线、顶层评论的“加载更多”都可以翻页**。之前用脚本直接猜 GraphQL 参数一直返回 `error 1357032`，并不是接口关闭，而是缺少真实浏览器里的会话字段（`fb_dtsg`/`LSD`/`jazoest` 等）与完整请求头。用真实登录态 Chromium 捕获前端请求后，已在 Worker 中成功重放。
>
> 仍未接入：评论回复的展开（未捕获到真实展开请求）、群组主页时间线（已捕获可用查询，但尚未实现）、以及所有翻页的自动维护（`doc_id` 失效时需更新）。

## 1. 结论表

| 场景 | 能否翻页 | 查询名 / doc_id | 状态 |
|---|---|---|---|
| 搜索 posts / top / people / pages / groups / videos | ✅ | `SearchCometResultsPaginatedResultsQuery` / `30075047865515231` | 已实现 API + 页面“加载更多” |
| 用户主页 / 公共主页时间线 | ✅ | `ProfileCometTimelineFeedRefetchQuery` / `29561801190145173` | 已实现 API + 页面“加载更多” |
| 帖子顶层评论“加载更多评论” | ✅ | `CommentsListComponentsPaginationQuery` / `28308743072135464` | 已实现 API + 页面“加载更多评论” |
| 评论回复展开 | ❓ 未验证 | 未捕获 | 未实现；初始 SSR/返回里已带的回复仍会显示 |
| 群组主页时间线 | ✅（浏览器中确认） | `GroupsCometFeedRegularStoriesPaginationQuery` / `30160673620183003` | 未接入 Worker/页面 |
| 主页/搜索的任意跳页 | ❌ | — | 仅支持“下一页”游标，不支持跳页 |

## 2. 侦察方法

1. 用真实 Chromium（`--headless=new`、本地代理 127.0.0.1:7897）打开 Facebook，把 `.dev.vars` 里的 `FB_COOKIE` 注入浏览器 Cookie，使用正常 Chrome UA 与中文/英文界面。
2. 通过 CDP（Chrome DevTools Protocol）开启 `Network`，记录 XHR/Fetch 请求的 URL、请求头、POST body、响应体；只保存到 `tmp/` 并去掉 Cookie。
3. 对搜索页执行滚动到底；对主页执行 `window.scrollTo` 到底；对高评论帖用 JS 把评论区滚动容器 `scrollTop = scrollHeight` 并派发 `scroll` 事件（CDP `mouseWheel` 在 headless 下不可靠）。
4. 观察到分页请求后，把请求表单与页面上能提取到的会话参数对齐，用 Node/代理 fetch 重放，确认脱离浏览器也可用。
5. 在数据层实现后，用真实页面调用数据层再验证了：
   - 搜索 posts：初始 7 条 → 第 2 页 5 条 → 第 3 页 6 条；六个 tab 的第 2 页均成功返回；
   - 公共主页：第 1 页 1 条 → 下一页 3 条；
   - 个人主页：第 2 页 3 条；
   - 评论：目标帖 cursor 458 字符，下一页 10 条评论、续页 cursor 继续可用。

## 3. 通用 GraphQL 请求格式

页面 HTML 的 `ScheduledServerJS` 模块中可读取以下会话参数：

- `DTSGInitialData.token` → 表单 `fb_dtsg`（本会话长度 69，形如 `...:14:...`）
- `LSD` 模块的 token（页面里通常出现 3 个不同的 22 字符 token；实测**第一个**可用）→ 表单 `lsd` 与请求头 `x-fb-lsd`
- `jazoest` = `"2" + fb_dtsg 每个字符码点之和`（实测精确匹配）
- `SiteData`：`haste_session` → `__hs`；`hsi` → `__hsi`；`server_revision` → `__rev`/`__spin_r`；`__spin_t`、`__spin_b`
- `ef_page` → `__crn = "comet.fbweb." + ef_page`
- Cookie 中的 `c_user` → `av` 与 `__user`
- 其它动态噪声：`__req`、`__s`、`dpr=3`、`__ccg=EXCELLENT`、`__comet_req=15`

请求：

```http
POST https://www.facebook.com/api/graphql/
content-type: application/x-www-form-urlencoded
origin: https://www.facebook.com
referer: <当前页面 URL>
x-fb-lsd: <lsd>
x-asbd-id: 359341
x-fb-friendly-name: <查询名>
cookie: <FB_COOKIE>
```

表单主要字段：`av`、`__user`、`__a=1`、`__req`、`__hs`、`dpr`、`__ccg`、`__rev`、`__s`、`__hsi`、`__comet_req=15`、`fb_dtsg`、`jazoest`、`lsd`、`__spin_r`、`__spin_b`、`__spin_t`、`__crn`、`fb_api_caller_class=RelayModern`、`fb_api_req_friendly_name`、`server_timestamps=true`、`variables=<JSON>`、`doc_id=<数字>`。

**最小化实验**：从浏览器捕获的完整表单中删掉 `__dyn`、`__csr`、`__hsdp`、`__hblp`、`__sjsp` 仍返回 200 和数据；再分别删 `__hsi` / `__hs` / `__spin_*` / `__crn` 也都能返回 200。关键的是 `fb_dtsg`、`lsd`+请求头、`jazoest`、`variables`、`doc_id` 以及正确的 `c_user`。实测失败时返回：

```json
{"error":1357032,"errorSummary":"出错了","errorDescription":"请刷新页面，或关闭浏览窗口再重新打开。"}
```

这通常意味着会话参数缺失/不匹配（例如误把 `c_user` 取成空串），而不是查询本身不可用。响应可能是多个 JSON 对象（流式 NDJSON/拼接 JSON），需要逐个解析并把 `data`/`page_info` 合并。

## 4. 搜索翻页

- 查询：`SearchCometResultsPaginatedResultsQuery`；`doc_id=30075047865515231`
- 页面 HTML 的 `expectedPreloaders` 里有初始查询 `SearchCometResultsInitialResultsQuery` 的 `variables`（含 `args.callsite/config/context/experience/filters/text`、`count`、`feedbackSource`、`fetch_filters`、`renderLocation` 等）。翻页时沿用这份 `args`（它决定 tab 与关键词），并补上翻页查询额外需要的 5 个字段：
  `feedLocation: "SEARCH"`、`focusCommentID: null`、`locale: null`、`privacySelectorRenderLocation: "COMET_STREAM"`、`referringStoryRenderLocation: null`
- 初始游标：搜索结果 `serpResponse.results.page_info.end_cursor`（是 page_number=0 的序列化 JSON，约 4–6KB）；之后每次响应的 `page_info.end_cursor` 递增 page_number
- 响应：`data.serpResponse.results.edges[]`，与 SSR 搜索结构相同，可直接复用 `parseSearchHtml` 的卡片解析
- 实测六个 tab 都能用同一 `doc_id` 翻页：top（4 帖+1 主页 → 5 帖+3 主页）、posts、people/pages/groups（各 6 → 8 条）、videos（7 → 7 条）；每个 tab 的 `variables.args` 由对应页面 HTML 的初始预取器提供
- 注意：结果顺序/集合非确定；一次响应 `count=5` 但实际返回 5–8 条

## 5. 主页时间线翻页

- 查询：`ProfileCometTimelineFeedRefetchQuery`；`doc_id=29561801190145173`（用户主页与公共主页共用）
- 变量关键字段：`id=<主页数字 ID>`、`cursor=<上一页 cursor>`、`count=3`、`feedLocation="TIMELINE"`、`renderLocation="timeline"`、`omitPinnedPost=true`、`run_with_continuation_key=true`、`stream_count=1`、`scale=3`；其余 GK 布尔值从页面初始 `ProfileCometTimelineFeedQuery` 预取器的变量里复制（工作正常）
- 初始游标：主页 HTML 中 `page_info.end_cursor`，前缀为 `Cg8Ob3JnYW5pY19jdXJzb3I`（"organic_cursor" 的 base64 开头），长度约 888–916 字符；取带 `has_next_page=true` 的那一个
- 响应：**流式多 JSON 块**：
  1. `data.node.timeline_list_feed_units.edges[]`（首批额外帖子）
  2. `data.node`（另一条 story，带 `post_id`/`comet_sections`）与 `data.cursor`
  3. `data.page_info = {has_next_page, end_cursor}`（下一页游标）
  解析器需要遍历所有块，收集 edges 与 story node，并用最后出现的 `page_info.end_cursor` 作为下一页游标。
- 群组主页不共用该查询：见 §7。

## 6. 评论翻页

- 查询：`CommentsListComponentsPaginationQuery`；`doc_id=28308743072135464`
- 变量关键字段：
  - `id` = 帖子 feedback id（`ZmVlZGJhY2s6...`，108 字符；从主帖 `outer.feedback.id` 或反馈区读取）
  - `commentsAfterCursor` = 顶层评论 `page_info.end_cursor`（示例 458 字符，以 `MTox...` 开头）
  - `commentsAfterCount=-1`，`commentsBeforeCount/Cursor=null`，`commentsIntentToken=null`，`focusCommentID=null`
  - `feedLocation="POST_PERMALINK_DIALOG"`，`scale=3`，`targetDialect=null`，`useDefaultActor=false`
  - 其余 6 个 `__relay_internal__pv__...Comment...` GK 布尔值见 `src/fbclient.js` 中 `commentsPaginationVariables()`
- 初始游标：帖子 SSR HTML 中主帖评论区的 `comment_rendering_instance_for_feed_location.comments.page_info.end_cursor`，或 `top_level_comments.page_info.end_cursor`
- 触发方式：真实浏览器中滚动评论区到底会自动请求；高评论帖（>5000 评论）连续翻页，每页约 10 条评论、响应 250KB 左右，含完整评论数据
- 响应：`data.node.comment_rendering_instance_for_feed_location.comments`（`edges`、`page_info`、`total_count`）；流式情况下也按多个块处理
- 回复：评论里的 `feedback.replies_connection` 是回复列表；初始 HTML 中通常只有已内嵌的 1 条回复；未捕获到“View N replies”的 GraphQL 展开请求。数据层 `replies` 只解析已有 `replies_connection.edges`。

## 7. 群组主页（已确认可翻，未接入）

- 查询：`GroupsCometFeedRegularStoriesPaginationQuery`；`doc_id=30160673620183003`
- 变量：`id=<群组数字 ID>`、`cursor=<上一页 cursor>`、`count=3`、`feedLocation="GROUP"`、`feedType="DISCUSSION"`、`renderLocation="group"`、`sortingSetting="TOP_POSTS"`、`stream_initial_count=1`、`youthIntegrityHostID=<群组 ID>`、`scale=3` + GK 布尔值
- 初始游标前缀：`Cg8TZXhpc3RpbmdfdW5pdF9jb3VudAIC`，长度约 548 字符
- 响应流式多块，帖子在 `data.node.group_feed`，下一页游标在后续块 `data.page_info.end_cursor`
- 因为需要另一套变量模板、初始游标与帖子解析路径，本次未接入；已确认不是不可行。

## 8. 当前实现（Worker）

- `src/fbclient.js`：新增 `extractPageAuth`、`postFacebookGraphql`、`search()` 的 `cursor` 模式、`getProfilePosts()`、`getPostComments()`；解析器额外返回 `SearchPage.cursor`、`Profile.cursor`、`Post.commentsCursor` / `Post.feedbackId`
- `src/index.js`：把原始游标存入 Cache API（key `https://fb-cursor.internal/<token>`，TTL 1 小时），对外只暴露 `c_<24 hex>` 短 token；支持：
  - `/api/search?q=&tab=&cursor=token`
  - `/api/profile/<handle>?cursor=token`
  - `/api/post/comments?cursor=token` 或 `?url=<fb-url>`
  - `/search?q=&tab=&cursor=token[&fragment=1]`
  - `/u/<handle>?cursor=token[&fragment=1]`
  - `/post?url=...&comments_after=token[&fragment=1]`、`/post/comments?cursor=token&fragment=1`
  - 片段响应头 `X-FB-Next-Cursor`
- `src/pages/`：搜索/主页/评论的“加载更多”按钮 JS 渐进增强（fetch 片段并追加）；无 JS 时搜索/主页回退为整页下一页
- 测试：`test/fbproxy.test.mjs` 新增 4 个翻页测试，用合成 HTML + 模拟 GraphQL 响应覆盖 token 存取、查询名/doc_id/变量、片段输出与过期错误；不依赖真实 Facebook
- 运行限制：翻页 token 在 Cache API 中，按数据中心隔离且 1 小时过期；过期或换机房后需重新加载列表。GraphQL 翻页直接访问 Facebook，不经过 `UPSTREAM_RELAY`（该中继按 GET `?u=` 设计，不支持 POST body）
- 生产验证：用一个临时 Worker 在 Cloudflare 上验证了 `caches.default.put/match` 使用 `https://fb-cursor.internal/<token>` 作为 cache key 的跨请求存取（同 colo `SIN`，连续 3 次 put→get 均 200，临时 Worker 随后已删除）。这排除了“自定义 cache key 在线上不可用”的风险；剩余未验证项只是带有效 `FB_COOKIE` 的 Facebook GraphQL 请求。

## 9. 会话失效事件（重要）

在完成上述捕获并验证后端翻页后，测试期间同时运行了多个浏览器/脚本探针并频繁请求，随后该 `FB_COOKIE` 被 Facebook 标记为 `logged-out`（搜索 404、主页登录页、`set-login: logged-out`）。这不是翻页接口本身的错误；需要重新登录获取新 Cookie 并更新 `FB_COOKIE`。经验：

- 不要并发运行多个浏览器/抓取脚本共享同一 Cookie；
- 翻页/搜索请求间隔保持在数秒级；
- 生产 Worker 的缓存能让正常使用远低于触发风控的请求量，但仍不要公开站点或做批量抓取。

## 10. 复现与后续

- 真实抓包文件在开发机的 `tmp/pagination/captures/`（未提交）：`search-posts.json`、`profile-genshin.json`、`comments-pagination.json`、`edge-final.json` 等，包含脱敏后的请求头与完整响应体。
- 合成回归测试：`node --test test/fbproxy.test.mjs`（fixtures 在 `test/fb-fixtures.mjs`）。
- 仍需后续验证：带“View N replies”的帖子上的回复展开 query；群组主页翻页接入；`doc_id`/GK 变化后的自动发现（目前通过环境变量 `FB_SEARCH_DOC_ID` / `FB_PROFILE_DOC_ID` / `FB_COMMENTS_DOC_ID` 覆盖或更新常量）。

## 11. 线上验收（2026-12-16 晚，最终）

重新登录并更新 `FB_COOKIE` 后，运行 `npm run verify:live`（顺序请求、约 1.6s 间隔）对生产 Worker `https://facebook.ailian.kdns.fr` 验收，全部通过：

```text
PASS health — cookieConfigured=true
PASS search initial — posts=5 cursor=true
PASS search page 2 (GraphQL) — posts=6 next=true
PASS search fragment — HTTP 200 next=true
PASS profile initial — posts=1 cursor=true
PASS profile page 2 (GraphQL) — posts=3 next=true
PASS post initial — comments=5 commentsCursor=true
PASS comments page 2 (GraphQL) — comments=10 next=true
PASS comments fragment — HTTP 200 next=true
RESULT ALL PASS
```

- 生产环境 Cloudflare Worker 直接请求 Facebook GraphQL 成功；Cache API 短 token 在“首屏 → 下一页”的跨请求中生效。
- 线上 Worker Version：`1e671d7f-2a11-4276-a7ea-995fff97d101`（自定义域名 `facebook.ailian.kdns.fr`）。
- 复跑命令：`npm run verify:live`（退出码 0=全部通过，2=Cookie 失效，1=其他失败）。

