# Facebook 只读接口侦察笔记（research / task-3）

> **更新（2026-12-16 晚）**：本文 §4.4 与 §7 中“搜索翻页不可用/回复正文拿不到”的结论，已被后续真实登录态浏览器网络捕获推翻：搜索、用户/公共主页时间线、顶层评论均可通过持久化 GraphQL 查询翻页，已在 Worker 中实现。详见 [`research/pagination.md`](pagination.md)。本文保留作为早期静态侦察记录。

抓取时间：2026-12-16（Asia/Shanghai），代理 `http://127.0.0.1:7897`，Chrome/131 UA，Cookie 从 `/tmp/fb-cookie.txt` 读取（仅作为 `curl -H "cookie: ..."` 使用，未写入任何文件/日志）。
所有路径均在本次真实抓取的 HTML 中验证过；HTML 是 2026-12 的 logged-in Comet 页面（`__spin_r` 约 10593xxxxx）。
**本文不含任何 Cookie、DTSG/LSD 值**。

> 复跑探针（都在 `research/` 下）：
> - `node research/probe-posts.mjs [url ...] [--json]` 帖子页附件/正文/评论/统计路径
> - `node research/probe-profile.mjs [url ...] [--json]` 公共主页/个人主页/小组（默认各一个）
> - `node research/probe-search.mjs --q=genshin --tabs=posts,people,... [--json]` 搜索 6 个 tab
> - `node research/probe-auth.mjs` 登录态/失效/登录页/404 识别
> - `node research/probe-graphql.mjs` GraphQL 翻页尝试（脱敏输出）
> 公共库：`research/lib/fb.mjs`（抓取/限速/SJS 提取/深查/登录识别），`research/lib/parse.mjs`（原型解析器，可直接看实现思路）。

---

## 0. 一页速查（实现要点）

| 需求 | 结论 |
|---|---|
| HTML 数据在哪 | `<script type="application/json" ... data-sjs>` 块里的 JSON；块编号每次抓取都变，**按特征深查，不要按 `$\.61.require...` 硬编码** |
| 帖子主对象 | 帖子页：`result.data.node_v2`（或 `result.data.node`）；主页：`data.user.timeline_list_feed_units.edges[].node`；搜索：见 §4；记住排除 `data.viewer.news_feed`（相关推荐） |
| 正文 | `comet_sections.content.story.message.text`（少数情况外置 `story.message.text`） |
| 作者头像 | `comet_sections.content.story.actors[0].profile_picture.uri`（外层 `node.actors[0]` 没有头像） |
| 互动数 | 找到含 `adaptive_ufi_action_renderers` 的对象：React→`feedback.reaction_count.count`、Share→`feedback.share_count.count`、Comment→`feedback.comment_rendering_instance.comments.total_count` |
| 反应分布 | `...feedback.top_reactions.edges[] = {node.localized_name, reaction_count}` |
| 图片/相册/视频/外链 | 按 `attachments[i].styles.__typename` 分流，见 §2.3 |
| 评论 | `comment_list_renderer.feedback.comment_rendering_instance_for_feed_location.comments.edges[].node`（10 条顶层评论）；回复正文不在初始 HTML |
| 主页头部 | `data.user.profile_header_renderer.user`；群组 `data.group.profile_header_renderer.group` |
| 粉丝/关注文本 | `profile_social_context.content[].text.text`；群组 `group_member_profiles.formatted_count_text` |
| 搜索 | `result.data.serpResponse.results`，6 个 tab 的 edge 结构不同，见 §4 |
| 搜索翻页 | **SSR 不可翻页；GraphQL 当前不可用**（`error:1357032`）。`SearchPage.cursor` 建议返回 `null` 且页面不显示“加载更多” |
| 登录失效 | 响应头 `set-login: logged-in | logged-out` 最可靠；无 Cookie 搜搜索返回 404 + body "Not Found" |
| Reel 页 | `/reel/<id>/` 初始 HTML 很稀疏（只有 `data.video.creation_story.attachments`），无正文/作者/评论 |

---

## 1. 抓取与数据提取基础

### 1.1 请求

- 必须带完整浏览器导航头，否则 400：`user-agent`（Chrome/131）、`accept`、`accept-language`、`sec-fetch-dest: document`、`sec-fetch-mode: navigate`、`sec-fetch-site: none`、`upgrade-insecure-requests: 1`，以及 `cookie`。见 `research/lib/fb.mjs` 的 `NAV_HEADERS`。
- 搜索（`/search/*`）无 Cookie/坏 Cookie：**HTTP 404，body 恰为 9 字节 "Not Found"**，`set-login: logged-out`。
- 公开帖子/公开主页无 Cookie 仍 200，可解析（但搜索要登录）。
- 限速：探针默认 1500ms 间隔（`FB_MIN_GAP_MS` 可调），没有触发 429/挑战。
- 页面体积（压缩/解压）：普通帖子/主页 ~2–3MB 解压（gzip 0.3–0.5MB）；**`/search/videos` 实测 21.5MB 解压 / 3.4MB gzip、268 个 SJS 块**（视频的 `dash_manifests` 等塞满 JSON）。Worker 端注意：解析前先按子串过滤块（如只解析含 `"comet_sections"`、`"serpResponse"`、`"profile_header_renderer"`、`"node_v2"` 的块），否则 JSON.parse 21MB 很浪费 CPU/内存。

### 1.2 SJS 块

HTML 形如：

```html
<script type="application/json" nonce="..." data-content-len="269933" data-sjs>{"require":[["ScheduledServerJS","handle",null,[{"__bbox":{"require":[["RelayPrefetchedStreamCache","next",[],["adp_xxx",{"__bbox":{"complete":true,"result":{"data":{...}}}}]]}}]]]}</script>
```

提取正则（见 `extractSjs`）：

```js
const re = /<script\b[^>]*type="application\/json"[^>]*data-sjs[^>]*>([\s\S]*?)<\/script>/g;
```

每个块 `JSON.parse` 后是 `{require:[["ScheduledServerJS","handle",null,[{__bbox:{...}}]]]}` 之类。数据 `data` 通常在 `require[...] ... __bbox.result.data`。**路径中的数字编号不可依赖**（不同页面、不同抓取会变），因此：

```js
// research/lib/fb.mjs
deepFind(parsedBlocks, o => o.serpResponse && o.serpResponse.results, {limit: 1})
deepFind(parsedBlocks, o => o.comet_sections && o.comet_sections.content && o.comet_sections.content.story, ...)
```

> 一次抓取的 `parsed` 是「所有 SJS 块 JSON.parse 后的数组」，深查时把数组当根即可。块内还可能有大量 `define` 模块（如 `DTSGInitialData`、`LSD`、`SiteData`、`CurrentUserInitialData`），与业务数据混在一起，按谓词区分。

---

## 2. 帖子（Post）

### 2.1 载体页面与目标定位

| 场景 | 主数据位置 | 备注 |
|---|---|---|
| 帖子页（`/X/posts/pfbid...`） | `result.data.node_v2`（一个 Story） | 用 `permalink_url` 与请求 URL 匹配最稳；本次样本都是 `node_v2` |
| 帖子页（`/permalink.php?story_fbid=...&id=...`） | `result.data.node_v2` | 同上；`permalink_url` 就是 permalink.php 形式 |
| `/reel/<id>/` | `result.data.video.creation_story.attachments`（**无 post_id/正文/作者/评论**） | 极稀疏；只有视频附件（含 progressive_urls）。能用 permalink 帖链接时优先用 |
| 主页时间线 | `data.user.timeline_list_feed_units.edges[].node` | 初始 HTML 只有 1 条；Page 与 User 相同结构 |
| 群组时间线 | `data.node`（一个 Story），用 `target_group.id` 在全页 Story 里过滤 | 初始 HTML 只有 1 条 |
| 首屏 feed | `data.viewer.news_feed.edges[].node` | 初始 HTML 只有 1 条 |
| 搜索 posts/videos | 见 §4 | 初始 HTML 每次 5–7 条 |

**排除干扰**：帖子页 HTML 里还加载了 `data.viewer.news_feed.edges[].node` 与若干其他 `result.data.node`（相关推荐/推荐贴，属于别的主页/群组）。必须按 `permalink_url` 或 `data.node_v2` 取目标帖（见 `probe-posts.mjs` 的 `findTargetStory`）。

### 2.2 Story 字段路径（外层 node / story）

设 `story` = 目标 Story（`data.node_v2` 或时间线 edge 的 `node`）：
`inner = story.comet_sections.content.story`（有时为 `story` 自身）。字段：

| 目标字段 | 路径（相对 story） | 说明 |
|---|---|---|
| id | `story.post_id` | 数字字符串，如 `1231422242875376`（外层 `story.id` 是 base64，不要用） |
| url | `story.permalink_url`，回退 `inner.wwwURL` | 群帖如 `https://www.facebook.com/groups/<slug>/posts/<id>/` |
| createdAt | `story.creation_time` | **Unix 秒**（如 1797220803 → 2026-12-14T04:00:03Z），ISO = `new Date(sec*1000).toISOString()` |
| text | `inner.message.text`（回退 `story.message.text`） | `{__typename:"TextWithEntities", text:"..."}`，保留换行；搜索 posts tab 的外层 message 可能为空，务必用 inner |
| author.name/id/url | `inner.actors[0].{name,id,url}`（回退 `story.actors[0]`） | `url` 即 FB 主页链接；page/user/group actor 都在 |
| author.avatar | `inner.actors[0].profile_picture.uri` | 外层 actors 没有 `profile_picture`；深查 `o.actors[0].profile_picture.uri` 兜底 |
| group | `inner.target_group = {id}` | 仅 id；`href` 可由 permalink 的 `/groups/<slug>/` 推出；**JSON 里没有群名** |
| attached_story / work_reposted_story | `inner.attached_story`、`story.attached_story`、`story.work_reposted_story` | 本次约 30 个 story 全为 null（见 §2.6） |

### 2.3 互动统计与反应分布

在 `story` 子树里深查含 `adaptive_ufi_action_renderers` 的 feedback 对象（实测路径前缀，**中间层可能因页面类型略有差异，按谓词找**）：

```
comet_sections.feedback.story.story_ufi_container.story.feedback_context
  .feedback_target_with_context.comet_ufi_summary_and_actions_renderer.feedback
```

`feedback.adaptive_ufi_action_renderers[]` 每项是一个渲染器，按 `__typename` 取数：

| 指标 | 路径 |
|---|---|
| 反应总数 | `adaptive_ufi_action_renderers[i]` 中 `__typename==="UFIStoryReactActionRenderer"` → `feedback.reaction_count.count` |
| 评论总数 | `__typename==="UFICommentActionRenderer"` → `feedback.comment_rendering_instance.comments.total_count`（也可用 `feedback_context.comment_list_renderer.feedback.comment_rendering_instance[_for_feed_location].comments.total_count`） |
| 分享总数 | `__typename==="XFBUFIAdaptiveShareActionRenderer"` → `feedback.share_count.count` |
| 反应分布 | `feedback.top_reactions.edges[] = { node:{id, localized_name}, reaction_count, i18n_reaction_count }`；`localized_name` 是界面语言（本次 zh：赞/大爱/抱抱/哇…） |

兜底：深查 `o.reaction_count.count` / `o.share_count.count` / `comments.total_count`（注意避开 `top_reactions.edges[].reaction_count` 这种数字字段）。实现见 `parse.mjs` 的 `extractStats`。

### 2.4 附件（按 `attachments[i].styles.__typename` 分流）

`story.attachments` 是数组；`att.styles.attachment` 是渲染器数据。实测的 style：
`StoryAttachmentAlbumStyleRenderer`、`StoryAttachmentAlbumFrameStyleRenderer`、`StoryAttachmentPhotoStyleRenderer`、`StoryAttachmentUnifiedLightweightVideoStyleRenderer`、`StoryAttachmentShareStyleRenderer`、（另有）`StoryAttachmentAnimatedImageShareStyleRenderer`。

> 注意：外层 `story.attachments[i].media` 与 inner 中的同一附件可能携带不同数据（如外层 `media:{__typename:"Photo",id}` 只是壳）。**优先用 `comet_sections.content.story.attachments`**；找不到时回退外层。

#### A. 多图/相册 — `StoryAttachmentAlbumStyleRenderer`

```
att.styles.attachment.mediaset_token
att.styles.attachment.url                  // 帖子/相册链接
att.styles.attachment.all_subattachments.count           // 如 3
att.styles.attachment.all_subattachments.nodes[].media   // Photo
    .__typename = "Photo"
    .id
    .image.uri            // 或 .viewer_image.uri（实测两者同 URL，可带不同 stp 参数）
    .image.width / .height
    .accessibility_caption
    .owner.id             // 主页/用户 id
att.styles.attachment.all_subattachments.nodes[].url     // photo.php 链接
```

#### B. 相册画框/多图拼贴 — `StoryAttachmentAlbumFrameStyleRenderer`

```
att.styles.attachment.frame_sublayout_subattachments.nodes[].media   // count=29 的样本；还有 two_photos_subattachments / three_photos_subattachments / four_photos_subattachments / five_photos_subattachments
```
每个 sub node 结构与相册类似（`media.image.uri`；有的样本 `image` 只有宽高无 uri，要容错）。

#### C. 单图 — `StoryAttachmentPhotoStyleRenderer`

```
att.styles.attachment.media                // Photo
    .photo_image.uri                       // ★ 图片地址（不是 .image.uri）
    .viewer_image.{uri?, width, height}
    .width / .height
    .accessibility_caption
    .id
    .url                                   // photo.php?... 
att.styles.attachment.comet_photo_redirection // bool
att.styles.attachment.story_attachment_link_renderer.attachment.web_link.url  // = photo.php 链接（站内！不是外链）
```
**易踩坑**：单图帖也有 `story_attachment_link_renderer`，其 `web_link.url` 指向 `https://www.facebook.com/photo.php?...`。判断外链预览时必须过滤 `facebook.com` 域名（见 E）。

#### D. 视频 — `StoryAttachmentUnifiedLightweightVideoStyleRenderer`（以及任何 `Video`）

视频对象位置：`att.styles.attachment.media`（`__typename:"Video"`），或 `att.media` / 外层 `att.target = {__typename:"Video", id}`（壳）。实测完整数据在 `styles.attachment.media` / `attachments[].media`（不同页面二者之一可能完整）。

字段（以 `v` 表示 Video 对象）：

| 目标 | 路径 | 说明 |
|---|---|---|
| 视频 id | `v.id` | 如 `1167254859010398` |
| 时长 | `v.length_in_second` | 秒（浮点） |
| 尺寸 | `v.width`, `v.height` | 如 1920×1080 |
| 封面 | `v.preferred_thumbnail.image.uri`，回退 `v.first_frame_thumbnail`（字符串 URL） | 视频封面 jpg |
| 播放链接 | `v.videoDeliveryResponseFragment.videoDeliveryResponseResult.progressive_urls[]` | 每项 `{progressive_url, failure_reason, metadata:{quality:"SD"|"HD"}}`；**2026-12 实测没有 `playable_url`/`browser_native_*`** |
| 旧字段 fallback | `v.videoDeliveryLegacyFields` | 样本里为 `null`，但老页面可能有 `playable_url`、`playable_url_quality_hd`、`browser_native_sd_url`、`browser_native_hd_url`、`browser_native_url` |
| 其他 URL | `videoDeliveryResponseFragment.videoDeliveryResponseResult.dash_manifest_urls / hls_playlist_urls` | 本次 HLS 为 `NotEligibleForHls`，dash 是 debug 链接；不推荐做 mp4 源 |
| 永久链接 | `v.permalink_url` | 如 `https://www.facebook.com/reel/1167254859010398/` |

选择 mp4：优先 `progressive_urls` 中 `metadata.quality === "HD"` 的，其次按 URL 参数 `bitrate=(d+)` 降序（SD 样本 bitrate≈221155，HD≈xxxxxx）。**progressive_url 带 `oe=`/`oh=` 过期参数**，媒体代理需实时从帖子 HTML 取新 URL（不要长期缓存原始 FB URL）；封面图同理。

#### E. 外链预览（贴 URL 的帖子）— `StoryAttachmentShareStyleRenderer`

实测样本（YouTube 链接）：

```
att.styles.attachment.title_with_entities.text                       // "BIGBANG - ‘기립...’"
att.styles.attachment.media.__typename = "GenericAttachmentMedia"
att.styles.attachment.media.large_share_image.uri                    // 预览图（或 flexible_height_share_image.uri）
att.styles.attachment.story_attachment_link_renderer.attachment.web_link.url   // 真实外链 https://youtu.be/...
att.styles.attachment.story_attachment_link_renderer.attachment.url            // l.facebook.com/l.php?u=... 包装（需解码 u=）
```
判定：取上述 `web_link.url`，若 host 不是 facebook.com/fb.com 则为外链；若是 `l.facebook.com/l.php?u=...` 且只是包装，则解出 `u` 再判。**只有站外 URL 才生成 `link`**，否则单图帖会被误判出外链。未在样本中见到 `StoryAttachmentExternalLinkStyleRenderer` / `LinkStyleRenderer`，实现时对任意 style 都做这套判断即可。（描述字段 `description_with_entities.text` 本次样本无，按 `''` 处理。）

#### F. `StoryAttachmentAnimatedImageShareStyleRenderer`

在汇总样本中出现 2 次（未单独展开分析；按 ShareStyle 的外链逻辑 + 图片媒体兜底处理即可）。

### 2.5 转发/引用（shared）—— 未取得实样

字段存在但本次抓取的约 30 个 Story（主页/搜索/群组/首页）中恒为 `null`：
`story.attached_story`、`inner.attached_story`、`story.work_reposted_story`、`story.comet_sections.attached_story`。
推荐 defensive 实现（一层）：若 inner 或 outer 的 `attached_story` 是对象且含 `comet_sections` / `attachments` / `post_id`，则递归 `storyToPost(attached_story, {depth+1, withComments:false})` 作为 `shared`；外层 message 为转发者写的文字（通常仍取 `inner.message.text`）。**上线前建议找一条真实转发帖再验证字段**（见 §7 未解项）。

### 2.6 评论与回复

评论列表（帖子页初始 HTML 含顶层评论）：

```
story.comet_sections.feedback.story.story_ufi_container.story.feedback_context
  .feedback_target_with_context.comment_list_renderer.feedback
  .comment_rendering_instance_for_feed_location.comments          // 也有 .comment_rendering_instance.comments
      .total_count          // 评论总数（如 569，与 UFI 的 total_count 一致）
      .edges[].node         // Comment（本次 10 条，深度均为 0）
```

Comment 节点字段（实测）：

| 目标 | 路径 | 说明 |
|---|---|---|
| id | `legacy_fbid`（数字字符串，回退 `id`=base64） | 评论链接如 `...posts/pfbid...?comment_id=1672534574331282` |
| author.name/id/url | `author.{name,id,url}` | `url` 是评论者主页链接 |
| author.avatar | `author.profile_picture_depth_0.uri` | 另有 depth_0_increased/depth_1 |
| text | `body.text`（`preferred_body.text` 同） | 保留换行 |
| createdAt | `created_time`（Unix 秒） | |
| 评论点赞数 | `feedback.reactors.count_reduced`（字符串数字，如 "74"） | 另有 `feedback.react_or_contributors` 之类未展开，按 `count_reduced` 解析 |
| 回复数 | `feedback.replies_fields.total_count` | 如 2 |
| 回复正文 | `feedback.replies_connection.edges[]` | **初始 HTML 为空数组**（回复要展开才加载；本次 4 个帖子样本、40 条评论均无 depth>0 评论） |
| 其他 | `depth`、`comment_direct_parent`、`attachments`（评论图/贴纸）、`feedback.id` | 顶层评论 `depth=0` |

- `replies`：契约允许空数组。实现返回 `[]`；可选把 `replyCount` 放进额外字段供 UI 显示“N 条回复”。若某天 HTML 里出现 `depth>0` 评论，可按 `comment_direct_parent.legacy_fbid` 挂到父评论（`parse.mjs` 已做此逻辑）。
- 评论总数用 UFI 的 `total_count`（即使只渲染 10 条）。
- 首页/搜索/主页时间线的 story **不加载评论**（`comment_rendering_instance` 只有 `total_count`，无 edges），只有帖子详情页才有评论列表 → `getPost` 走帖子页才有评论；主页/搜索的 Post.comments 为 `[]`。

### 2.7 探针实测摘要（2026-12-16，均 HTTP 200、set-login: logged-in）

| URL 类型 | 主路径 | 附件/统计（探针输出） |
|---|---|---|
| Genshin 3 图相册帖 | `...result.data.node_v2 #1231422242875376` | media: 3×photo(1200×675)，style=Album；stats reactions 24999/25006、comments 569、shares 2485；comments 10 条；第一条评论 reactions 74、replyCount 2 |
| Genshin 单图帖 | `...result.data.node_v2 #1219467047404229` | media: 1×photo(1200×675)，style=Photo（`photo_image.uri`）；stats 5331/471/307；comments 10 |
| permalink.php 帖 | `...result.data.node_v2 #122099216739585455` | 1×photo(231×232)，stats 全 0；comments 0 |
| Paimon2Quotes 长文帖 | `...result.data.node_v2 #1766510488810048` | 1×photo(2048×1152)，text 2932 字符；stats 3748/443/487；comments 10 |
| 首页视频（reel 链接） | `data.viewer.news_feed.edges[0].node` | Video 1920×1080、progressive_urls SD+HD、封面 preferred_thumbnail；stats 283/19/4 |
| `/reel/2386272728790123/` | 无 Story；`data.video.creation_story.attachments[0].media` | 视频 1440×2560、duration 20.633s、src/poster 有；无 post_id/正文/作者/评论 |

### 2.8 Post 映射建议（对应 CONTRACT.md）

- `url`：`permalink_url`；缺省时 `wwwURL`；再缺省 `https://www.facebook.com/${post_id}`。
- `text`：`inner.message.text || story.message.text || ''`（确保返回字符串，没有则 `''`）。
- `author`：`{id,name,href,avatar,url}`，其中 `avatar` 由 Worker 再包 `/media/...`，`url` 是 FB 链接；`href` 由上层决定（本站 `/u/<handle>` 或 FB 链接）。
- `stats` 三项缺失时填 `null`（不要填 0）；`reactions` 缺失填 `[]`。
- `media`：photo `{type:'photo', src, poster:null, width,height, alt}`；video `{type:'video', src, poster, width,height, alt}`（src 代理 mp4，poster 代理封面）。
- `link`：只有站外链接才有，否则 `null`。
- `comments`：见 §2.6；`replies` 默认 `[]`。
- `shared`：默认 `null`；见 §2.5。

---

## 3. 主页（Page / User / Group）

### 3.1 个人 / 公共主页头部

路径：`data.user.profile_header_renderer.user`（实测位于 `...result.data.user`，但请深查 `profile_header_renderer.user`）。

| 目标 | 路径 | 实测/Genshin 示例 |
|---|---|---|
| name | `user.name` | "Genshin Impact" / "Wongchai Kangkeeree" |
| id | `user.id` | "100080228354781" |
| url | `user.url` | `https://www.facebook.com/Genshinimpact` |
| 头像 | `user.profilePicLarge.uri`（回退 `profile_picture_for_sticky_bar.uri`、`profilePicMedium.uri`） | 各尺寸都有；图片域名 `scontent-*.fbcdn.net` |
| 封面 | `user.cover_photo.photo.image.uri`（回退 `cover_photo.photo.viewer_image.uri`） | 如 1640×624 的 png/jpg |
| 认证 | `user.show_verified_badge_on_profile` | Genshin true；个人号 false |
| 粉丝/关注文本 | `user.profile_social_context.content[].text.text` | 按 `content[].uri` 区分：含 `/followers/` → 粉丝（"415 万位粉丝"）；含 `/following/` → 关注（"关注 2,791 人"）。Page 只有 followers；User 两个都有 |
| 分类 | `...data.user.delegate_page.category_name`（深查 `delegate_page.category_name`） | Genshin "电子游戏"；个人号也可能有（如 "数字内容创作者"），所以没该字段时返回 null |
| 简介 bio | `data.user.profile_tile_sections.edges[]` 中 `profile_tile_section_type==="INTRO"` 的 `profile_tile_views.nodes[].view_style_renderer.view.profile_tile_items.nodes[].node`，取 `__typename==="ProfileStatus"` 的 `profile_status_text.text` | Genshin 159 字符；个人号 52 字符；多个 node 用 `\n` 连接 |
| 主页类型 | 不需要强判；`delegate_page.is_business_page_active`、`is_additional_profile_plus` 等存在 | CONTRACT 的 Profile 无 kind |

### 3.2 时间线、置顶、游标

- 时间线：`data.user.timeline_list_feed_units.edges[].node`（每个 node 是 Story，结构同 §2.2）。**初始 HTML 只有 1 条**（Page/User 一样）。
- 置顶帖：`data.user.profile_pinned_post.pinned_post_story`（一个 Story）。
  - 个人主页 `wongchai.kangkeeree.7`：有（post_id 2751570758552404），且它也会出现在 timeline edges 里 → 去重。
  - Genshin Page：`profile_pinned_post = null`（样本里没有置顶，或 Page 置顶不在此字段）。
  - 实现：先取 pinned 再取 timeline，按 `post_id` 去重；可选标记 `_pinned`。
- 时间线游标：另一查询结果 `result.data.page_info = {has_next_page, end_cursor}`（`end_cursor` 为长字符串，前缀 `Cg8O...`，长度约 888–916）。CONTRACT 未要求主页翻页；即便要翻也建议先验证 GraphQL（同 §4 不可用结论）。**别把这个 page_info 与搜索的 page_info 混淆**。
- 主页贴文在时间线里**含评论总数但没有评论正文**（`commentsLoaded: 0`）。

### 3.3 照片墙

`data.user.profile_tile_sections` 中 `profile_tile_section_type==="PHOTOS"` 的 tile：
`profile_tile_views.nodes[].view_style_renderer.view.profile_tile_items.nodes[].node`
= Photo：`{id, viewer_image:{uri,width,height}, __typename:"Photo"}`（item 上还有 `image`）。
本次 Genshin 与个人主页各 9 张。Page `profile_tile_sections.page_info = {has_next_page:false, end_cursor:"photos"}`。
INTRO tile 的 `profile_tile_views.nodes` 还有 `ProfileTileViewIntroBioRenderer`（bio）与 `ProfileTileViewContextListRenderer`（工作/地区等，未展开）；深查时别把非 ProfileStatus 的文本当 bio。

### 3.4 公共主页额外字段

- 公共主页与个人主页共用 `profile_header_renderer.user`，字段完全一致（分类在 `delegate_page.category_name`）。
- `profile_tile_sections` 的 INTRO/PHOTOS 在 Page/User 都有。
- 实测 Genshin Page 主页 HTML 不包含 full timeline 多条，只有 1 条，另外 `profile_tile_sections` 的 `page_info` 与 timeline 的 page_info 位置不同。

### 3.5 小组（Group）

头部：`data.group.profile_header_renderer.group`（深查 `profile_header_renderer.group`；另有另一查询的 `data.group` 含近似字段，两者任选，推荐前者）：

| 目标 | 路径 | 实测 |
|---|---|---|
| name | `group.name` | "Genshin Impact Official Fan Group" |
| id | `group.id` | "570260580084079" |
| url | `group.url` | `https://www.facebook.com/groups/genshinimpactofficial/` |
| 头像 | `group.profile_picture_for_sticky_bar.uri`（回退 `group.profile_picture.uri`？本次 header 内是 `profile_picture_for_sticky_bar`） | 同封面图的裁剪（168×128） |
| 封面 | `group.cover_renderer.cover_photo_content.photo.image.uri` | 如 720×274 的图 |
| 成员文本 | `group.group_member_profiles.formatted_count_text` | "46.0 万位成员" |
| 隐私 | `group.privacy_info.title.text` | "公开小组"；icon_name: globe-americas |
| 分类/认证 | 无 category_name；verified 恒 false | |
| 时间线 | 全页深查 Story（`__typename==="Story" && post_id && comet_sections`），用 `target_group.id === group.id` 或 permalink 含 `/groups/<slug>/` 过滤；初始 HTML 只有 1 篇（实测 `result.data.node`） | 群帖的 `group` 可直接填 `{name: group.name, href:'/groups/<slug>'}`（因为主页上下文知道群名） |
| 置顶 | 未在群组头部样本找到 `profile_pinned_post`；页面可能有 highlight units（`data.group.if_viewer_can_see_highlight_units...`），本次未展开 | |

群组主页 **没有** `data.user.profile_tile_sections` 照片墙（所以 `photos: []`）。

### 3.6 Profile 映射建议

- `user.avatar`/`cover` 需要 Worker 代理为 `/media/<b64>`；`url` 保留 FB 原始主页链接。
- `user.handle`/`href` 由路由层按输入 handle 生成（`/u/<handle>`）；`id` 用数字 id。
- `bio` 无则 `''`；`category`、`followersText`、`followingText` 无则 `null`。
- 群组的 followersText 使用 `formatted_count_text`，followingText `null`。
- `posts` 至少 1 条；`photos` 无则 `[]`。
- 主页里的 story 结构同 §2，直接复用 `storyToPost`。

---

## 4. 搜索（6 个 tab）

### 4.1 URL 与响应

URL：`https://www.facebook.com/search/<tab>?q=<query>`，tab ∈ `top | posts | people | pages | groups | videos`。
需要登录 Cookie（无 Cookie → 404 "Not Found"）。标题例如 `<title>genshin - 搜索结果</title>`。

serp 数据（全部 tab 同）：深查含 `serpResponse.results` 的 `data`，即：

```
result.data.serpResponse.results = {
  edges: [ ... ],
  filters: [ ... ],
  has_iem_triggered: false,
  has_hcm: false,
  logging_unit_id: "browse_serp:...",
  page_info: { has_next_page: true, end_cursor: "<序列化 JSON 字符串>" }
}
```
（本次 `has_hcm` 一直 false；没有 `hcm` 对象。`filters` 是筛选器（如 "近期帖子"），未展开解析。）

### 4.2 各 tab 的 edge 结构（决定怎么取结果）

每个 edge：`{node:{typename:"SearchRenderable", role}, debug_overlay_info, logging_unit_id, is_child_rendering_strategy, rendering_strategy, cursor: null}`。
**`edge.cursor` 实测恒为 null**；真正的 cursor 只在 `results.page_info.end_cursor`（一个 4–5KB 的序列化 JSON 字符串，含 `page_number`、`flow_cursors_serialized.POSTS_TAB` 内的 `browse_cursor_serialized`、`processed_unicorn_ids`、`result_ids_shown` 等）。

| tab | edge.node.role | `edge.rendering_strategy` 取结果路径 |
|---|---|---|
| posts | `TOP_PUBLIC_POSTS` | `view_model.click_model.story`（Story，5 条） |
| videos | `VIDEOS_MBR_ENGAGEMENT` | `view_model.story`（Story，7 条；含 comet_sections 与视频附件） |
| people | `ENTITY_USER` | `view_model.profile`（SearchProfileViewModel，6 条） |
| pages | `ENTITY_PAGES` | `view_model.profile`（6 条） |
| groups | `ENTITY_GROUPS` | `view_model.profile`（6 条） |
| top | 模块（实测出现过 `EXPLORE_PAGES_VLIST`、`EXPLORE_GROUPS_VLIST`、`HCM_QUERY_RECENT_TOP_POSTS`） | 模块自身 `view_model = SearchSimpleModuleViewModel {title:"公共主页"/"小组", see_more_model, ...}`；条目在 **`rendering_strategy.result_rendering_strategies[].view_model`**（与 view_model 平级！），每个条目是 `SearchProfileViewModel`（`profile`）或帖子（`story`）。第二次抓取时 top 变成了 4 条 `HCM_QUERY_RECENT_TOP_POSTS` 帖子（可直接用 `story` 路径取到）；两次抓取模块不同 → 说明 **top tab 的模块组合/数量会随查询与时间变化** |

- posts tab 的 Story：`post_id, creation_time, permalink_url, actors, attachments, comet_sections` 齐全；**正文在外层 story.message 里为空，要取 `comet_sections.content.story.message.text`**；附件解析同 §2.4；评论不加载（`comments: []`）。
- videos tab 同 posts，只是 `view_model.story` 且 `view_model.video_click_model` 等字段在旁边。
- **搜索结果包含群组帖**（posts tab 本次 5 条里有 2 条是 `/groups/<slug>/posts/<id>`），`group` 由 `target_group.id` + permalink 路径得到。
- **不要依赖 `edge.node.role` 字符串**：同一个 tab 两次抓取的 role 会变（videos：先 `VIDEOS_MBR_ENGAGEMENT` 后 `VIDEOS`；top：先两个 VList 模块后 `HCM_QUERY_RECENT_TOP_POSTS`）。通用做法：遍历 `edge.rendering_strategy`，依次看 `view_model.click_model.story`、`view_model.story`、`view_model.profile`，再看 `result_rendering_strategies[].view_model` 里的 `story`/`profile`（参考 `parse.mjs` 的 `searchFromSjs`）。

### 4.3 SearchProfile 字段（people/pages/groups 与 top 条目共用）

```
vm.profile = {
  __typename: "User" | "Group",
  id, name,
  url, profile_url,                         // 本次两者相同：www.facebook.com/<vanity> 或 /profile.php?id=... 或 /groups/<slug>/
  profile_picture: {uri, width, height, scale},
  is_verified: bool,
  friendship_closeness: "NOT_FRIENDED",     // User 上有
}
vm.primary_snippet_text_with_entities = {text:"电子游戏 · 415 万位粉丝"}  // page 的副标题（分类+粉丝）
                                     或 {text:"公开 · 61 万位成员 · 90+ 篇帖子/天"} // group
                                     或 null（people 多为 null）
vm.profile_name_with_possible_nickname
vm.profile_name_with_nickname_or_location_descriptor   // 如 "Genshin Impact（@GenshinImpact.vi）"
vm.description_snippets_text_with_entities = []
```
- `kind`（契约 `'user'|'page'|'group'`）：`vm.profile.__typename === "Group"` 或 URL 含 `/groups/` → group；否则按 tab 提示（people→user、pages→page）或 `primary_snippet` 有内容→page；top tab 用 URL/模块标题推断。
- `subtitle`：`primary_snippet_text_with_entities.text`（没有则 `description_snippets...` 连接，或 `''`）。
- `avatar`：`profile.profile_picture.uri`；`url`：`profile.url || profile.profile_url`；`href` 由 Worker 按 handle 规则生成。
- 注意 people tab 里结果全是个人号（`profile.php?id=...`），pages tab 是主页，groups tab 是群组；top 的两个模块标题分别是 "公共主页"（用户可见其实是 page）与 "小组"。

### 4.4 搜索翻页实验（结论：不可用）

**实验 1：URL 参数**
- 同一 URL（`/search/posts?q=genshin`）连续两次抓取，结果集就会变化（5 条里换了 3 条）。搜索结果排序本身是非确定的（每次刷新重新排序）。
- 在 URL 上加 `&cursor=<end_cursor>`（对 4–5KB 的 end_cursor 做 `encodeURIComponent`）或 `&page=2`：均返回 200，但 `page_info.end_cursor` 解析后的 `page_number` 仍为 0，结果与「同刻重新抓一次」几乎相同 → **URL 游标/页码被忽略**，不是真翻页。
- 因此：`SearchPage.cursor` 建议 **`null`**（或者返回原始 `end_cursor` 但 UI 不启用“加载更多”，否则点下一页只是刷新重排）。

**实验 2：GraphQL**
- 搜索 HTML 里可见：
  - `expectedPreloaders[]` 里每个查询有 `{actorID, preloaderID:"adp_<QueryName>RelayPreloader_...", queryID:"<数字 doc_id>", variables:{...}, queryName}`。本次 posts tab：
    - `SearchCometResultsInitialResultsQuery` → queryID `29691286247194321`，variables 含 `{count:5, allow_streaming:false, args:{callsite:"COMET_GLOBAL_SEARCH", config:{...}, context:{bsid:"<serp session id>",tsid:null}, experience:{client_defined_experiences:["ADS_PARALLEL_FETCH"], encoded_server_defined_params:null, fbid:null, type:"POSTS_TAB"}, filters:[], text:"genshin"}, cursor:null, feedbackSource:23, fetch_filters:true, renderLocation:"search_results_page", scale:3, stream_initial_count:0, useDefaultActor:false, __relay_internal__pv__...}`
    - `SearchCometResultsInitialResultsParallelFetchQuery` → queryID `29153416334301970`，variables 含 `serp_session_id`、`params{...type:"POSTS_TAB"}` 等。
  - `edge.rendering_strategy.__module_operation_SearchCometResultsPaginatedResults_searchQuery` 只给出模块引用（`__dr: "SearchCometResultsRichPost_renderingStrategy$normalization.graphql"`），**HTML 中没有分页 query 的 doc_id**（搜 `SearchCometResultsPaginatedResultsQuery` 无结果；doc_id 只可能从 JS bundle 里找，成本高且易失效）。
- 用页面 token 尝试 POST `https://www.facebook.com/api/graphql/`（`doc_id=29691286247194321`, `fb_api_req_friendly_name=SearchCometResultsInitialResultsQuery`, body 含完整浏览器参数：av、__user、__a、__req、__hs、dpr、__ccg、__rev、__s、__hsi、__comet_req=15、fb_dtsg、lsd、jazoest、__spin_r/b/t、variables、server_timestamps；header 含 `origin`、`referer`、`x-fb-lsd`、`x-fb-friendly-name`）：
  - HTTP 200，content-type `application/x-javascript`，body：`for (;;);{"__ar":1,"error":1357032,"errorSummary":"出错了","errorDescription":"请刷新页面，或关闭浏览窗口再重新打开。","isNotCritical":1,"rid":"...","payload":null,...}`
  - 对照实验：同一请求不带 dtsg/lsd 时是 `error:1357054`（"无法处理你的请求"）；把 doc_id 换成 `1` 还是 1357032；换成另一个已知查询 `CometSettingsBadgeQuery`（queryID `24509960031928090`，variables=[]）也同样 1357032；换 `/graphql/` 路径、`web.facebook.com`、GET 均失败。**说明不是 doc_id 问题，而是该 Cookie/请求方式过不了 GraphQL 的 CSRF/会话校验（可能需要真实浏览器的 `__dyn`/`__csr` 或其它前端生成参数）**。
  - 所以：用当前 curl/Worker 方式 **GraphQL 不可用**；翻页/评论回复/“加载更多”都做不了。如果后续想要，可尝试用无头浏览器捕获真实 GraphQL 请求（本文未做）。
- 复现脚本：`node research/probe-graphql.mjs --q=genshin`（脱敏输出）。

### 4.5 Search 映射建议

- `SearchPage.posts`：posts/videos tab 的 story 直接 `storyToPost`（withComments:false）；top tab 的 story 条目（若有）同样。
- `SearchPage.profiles`：取 `SearchProfile` 字段；`kind` 推断见 §4.3；`subtitle` 用 `primary_snippet_text_with_entities.text`。
- `cursor`：返回 `null`，`hasNextPage` 不用于 UI。若必须保留原始 cursor，建议 **不要** 直接放给前端启用翻页（避免用户点“加载更多”却只得到重排结果）。
- `tab=top` 可能同时/交替包含主页、小组和帖子模块（两次抓取已分别见到 VList 模块与 `HCM_QUERY_RECENT_TOP_POSTS` 帖子）；实现应对 top tab 同时支持模块内 profile 与 story 两种条目（`parse.mjs` 已覆盖）。

---

## 5. 登录失效 / 挑战页识别

### 5.1 识别表（`probe-auth.mjs` 实测，2026-12-16）

| 请求 | Cookie | HTTP | `set-login` 响应头 | `<title>` | body 特征 |
|---|---|---|---|---|---|
| `/` | 有效 | 200 | `logged-in` | Facebook | 正常 feed（无 login_form） |
| `/search/posts?q=...` | 有效 | 200 | `logged-in` | genshin - 搜索结果 | 正常 serp |
| `/` | 无 | 200 | `logged-out` | `Facebook – log in or sign up` | `<form id="login_form">`（2 处 login_form），`loginform` |
| `/search/posts?q=...` | 无 | **404** | `logged-out` | （空） | body = 9 字节 `Not Found` |
| 公开主页/公开帖 | 无 | 200 | `logged-out` | 正常主页/帖标题 | 页面仍可解析 |
| `/` | 伪造 `c_user=0; xs=invalid; datr=invalid` | 200 | `logged-out` | log in or sign up | 登录页 |
| `/search/posts?q=...` | 伪造 | 404 | `logged-out` | 空 | `Not Found` |

### 5.2 建议实现（`detectAuth` 逻辑，见 `research/lib/fb.mjs`）

1. **首选响应头**：`res.headers.get('set-login')` 包含 `logged-in` → 已登录；包含 `logged-out` → 未登录。HTML 与 GraphQL 响应都带这个头。
2. 没有该头时兜底：
   - 200 且 `<title>` 匹配 `log in or sign up|登录或注册|登入或註冊`，或 body 中有 `<form ... id="login_form"` / `name="login_form"` → 登录页（401 `authRequired=true`）。
   - 注意：**不要**用单纯包含 `/login/?next=`、`loginform` 子串判断（已登录页面 JS 配置里也可能出现）。
3. 搜索特例：`/search/*` 在 logged-out 时返回 **404 + body "Not Found"**。实现层收到 404 时应结合 `set-login: logged-out` 归为登录缺失（401/authRequired），而不是普通 404。
4. 公开帖子/主页在 logged-out 时仍可解析；是否强制要求登录由产品决定（CONTRACT 只要求搜索需要有效 Cookie）。
5. 挑战/验证页：本次未触发，无法给真实样本；防御性判断：最终 URL 包含 `/checkpoint/`、`/login/`，或 `<title>` 含 `Security Check`、`安全检查`、`安全验证`、`验证你的身份`、`Checkpoint` 时，视为需要验证（返回 403/401 且不重试）。已登录页面的 JS 配置里会出现 "checkpoint" 字符串（直接子串匹配会误报），所以用 URL/title 判定。
6. 403：本次未触发 403（仅 400 无浏览器头、404 无 Cookie 搜索）。若收到 403，同样检查 set-login 与标题，优先按 authRequired 处理并提示配置/更新 FB_COOKIE。
7. Cookie 缺失/为空：不必发请求，直接 `hasUsableCookie(env)` false → 401 authRequired。

---

## 6. 探针脚本用法

```bash
cd /home/kingdove/Facebook-Proxy
# 帖子页（默认 5 个样本 URL：相册/单图/reel/permalink/长文）
node research/probe-posts.mjs
node research/probe-posts.mjs "https://www.facebook.com/..." --json
# 主页（page/user/group；默认三个）
node research/probe-profile.mjs
node research/probe-profile.mjs "https://www.facebook.com/groups/genshinimpactofficial" --json
# 搜索（6 tab 或子集）
node research/probe-search.mjs --q=genshin --tabs=top,posts,people,pages,groups,videos
# 登录态/失效
node research/probe-auth.mjs
# GraphQL 尝试
node research/probe-graphql.mjs --q=genshin
```
环境变量：`FB_COOKIE` 或 `FB_COOKIE_FILE`（默认 `/tmp/fb-cookie.txt`）；`FB_PROXY`（默认 `http://127.0.0.1:7897`）、`FB_PROXY_DISABLE=1`；`FB_MIN_GAP_MS`（默认 1500）。
脚本只写 stdout，不落盘 HTML；只有 `curl -D/-o` 的临时文件在系统临时目录、请求结束即删。绝不输出 Cookie/token 值。

---

## 7. 未解问题与风险

1. **转发/引用帖子实样未抓到**：`attached_story`/`work_reposted_story` 字段存在但在本次约 30 个 story（首页、主页、群组、搜索多个关键词）中全为 null。建议 defensive 递归解析；上线前争取补一条真实转发帖验证（尤其确认外层正文、inner 的 `attached_story` 与 `message` 关系）。
2. **评论回复正文**：初始 HTML 只有顶层 10 条评论和每条的 `replies_fields.total_count`，`replies_connection.edges` 为空；获取回复需要 GraphQL 展开（当前不可用）。契约 `replies: []` 可满足，但“嵌套一层回复”的 UI 在本方案下拿不到数据。
3. **Search 翻页**：不可用（见 §4.4）。`cursor` 返回 null；结果顺序每次抓取会变（缓存 60s 可降低抖动，但缓存命中前后顺序可能不同）。
4. **搜索结果量**：每个 tab 初始仅 4–7 条；不能“加载更多”。`top` tab 的模块/结果类型随抓取变化（主页/小组/近期帖子），且 Search 每个 tab 的 role 字符串不稳定（见 §4.2），需按结构而非 role 解析。
5. **Group 名称**：群帖 Story JSON 只有 `target_group.id`（无 name）；从群组主页上下文可补 name，从搜索/首页单独拿到群帖时 `Post.group.name` 只能留空/用 id。契约要求 `group: {name, href} | null`，若必须有 name，可再抓一次 group 主页（成本高）或允许 name 为空字符串。
6. **页面结构漂移**：FB 的 SJS 块编号、字段名（如 UFI / photo_image / progressive_urls）可能变；实现全部按谓词深查 + 多级回退（`parse.mjs` 是参考）。特别是 `post.attachments` 在 outer/inner 都有副本且内容略有差异，务必二选一回退而不是假设同一位置。
7. **媒体 URL 过期**：图片/视频 URL 带 `oe=`（过期时间）等参数；Worker 媒体代理应每次从帖子 HTML 解析最新 URL（配合 60s API 缓存），不要缓存原始 URL 超过其有效期。`progressive_urls` 的 mp4 也带 `_nc_enc`、`oh`、`oe`。
8. **性能**：`/search/videos` HTML 解压 21.5MB（dash_manifests 等），Worker 解析前务必按子串过滤 SJS 块，只 parse 含关键标记的块；普通页面 1.5–3.5MB 也建议同样过滤。
9. **Reel 页**：`/reel/<id>/` 的初始 HTML 没有正文/作者/评论，不建议作为主入口；如果用户贴的是 reel 链接，能拿到视频 mp4 但其它字段只能为空，或尝试通过 `https://www.facebook.com/watch/?v=<id>` 等其它入口（未验证）。
10. **未触发但需防御**：403、`/checkpoint/` 验证页（本次未出现）。

---

## 8. 附录

### A. 本次抓取的样本（均为 logged-in，200）

- 帖子：
  - 多图相册：`https://www.facebook.com/Genshinimpact/posts/pfbid027HSwuddvsSp4QMfUMcSKM7erDmfTc2iDWqk3sAiBb638uHt8F5KxeWjY51AgSg5Tl`
  - 单图：`https://www.facebook.com/Genshinimpact/posts/pfbid02YA7YksgkdiYfSpQXKBNSRVfaTESmHaaSyecR2PKYwziE9Yw7GBSvcSU2MwTDUBu1l`
  - 长文+图：`https://www.facebook.com/Paimon2Quotes/posts/pfbid027n2PyBchTVBwrZrNPQUzck9C8L1V9AQQWTMXLPf4hGeGMyKpige4AJ4TnL5pCpal`
  - permalink：`https://www.facebook.com/permalink.php?story_fbid=pfbid02v2hUrJKvR3nckS5x1u77Yn6mV8q2gyxR8SYAgCmMQJTripqpm2HgHBToHJc4Dn9Sl&id=61597563653524`
  - Reel：`https://www.facebook.com/reel/2386272728790123/`
- 主页：`https://www.facebook.com/Genshinimpact`、`https://www.facebook.com/wongchai.kangkeeree.7`、`https://www.facebook.com/groups/genshinimpactofficial`
- 搜索：q=genshin 的 6 个 tab；另试过 openai/github/youtube/shared a post/repost/via facebook/happy birthday/news/cute/viral/motivation 的 posts tab（用于找外链/转发样本，外链样本来自 youtube 查询第 4 条 `1740913820727339`，`StoryAttachmentShareStyleRenderer`）。

### B. GraphQL 尝试参数清单（无 token）

- 端点：`POST https://www.facebook.com/api/graphql/`，`content-type: application/x-www-form-urlencoded`
- header：`origin`, `referer`（搜索页 URL）, `x-fb-lsd`, `x-fb-friendly-name: SearchCometResultsInitialResultsQuery`（以及 UA/cookie）
- body 参数：`av=<c_user>`, `__user=0`, `__a=1`, `__req=1`, `__hs=<haste_session>`, `dpr=1`, `__ccg=UNKNOWN`, `__rev=<server_revision>`, `__s=::`, `__hsi=<hsi>`, `__comet_req=15`, `fb_dtsg=<DTSGInitialData.token>`, `lsd=<LSD.token>`, `jazoest=<页面 __eqmc 的 jazoest，等于 "2"+DTSG 各字符码之和>`, `__spin_r`, `__spin_b=trunk`, `__spin_t`, `fb_api_caller_class=RelayModern`, `fb_api_req_friendly_name`, `variables=<preloader variables JSON>`, `server_timestamps=true`, `doc_id=<preloader queryID>`
- 结果：`error 1357032`（even for `CometSettingsBadgeQuery`）；无 token 时 `error 1357054`。
- 页面内 token 来源（供参考，不输出值）：`["DTSGInitialData",[],{"token":"..."}]`（与 `DTSGInitData.token` 本次相同）、`["LSD",[],{"token":"..."}]`、`["CurrentUserInitialData",[],{"ACCOUNT_ID":"..."}]`、`__eqmc` 的 `jazoest`。
