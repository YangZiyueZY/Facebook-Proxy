/**
 * src/pages/docs.js
 * API 文档页（/docs）：端点、参数、响应结构、错误码、缓存与语言设置，中英双语。
 * 示例域名取 opts.origin（默认 https://facebook.ailian.kdns.fr），所有示例中的域名/参数都经过转义。
 *
 * 说明：JSON 响应统一信封由 Lead 冻结：
 *   成功 { "ok": true, "data": ... }
 *   失败 { "ok": false, "error": { "status", "code", "message", "authRequired" } }
 *   错误码大写：AUTH_REQUIRED / BAD_REQUEST / NOT_FOUND / METHOD_NOT_ALLOWED /
 *               RATE_LIMITED / UPSTREAM_ERROR / UPSTREAM_TIMEOUT / INTERNAL_ERROR
 */

import { escapeHtml, icon, normalizeOpts, renderLayout } from "./layout.js";
import { normalizeUiLang, t } from "./i18n.js";

const DEFAULT_ORIGIN = "https://facebook.ailian.kdns.fr";

function pick(lang, zh, en) {
  return lang === "en" ? en : zh;
}

function codeHtml(text) {
  return "<code>" + escapeHtml(text) + "</code>";
}

function codeBlock(text) {
  return '<pre class="docs-code" tabindex="0"><code>' + escapeHtml(text) + "</code></pre>";
}

/**
 * 表格：headers 为纯文本；单元格为字符串（自动转义）或 { html }（已确认安全的 HTML）。
 */
function table(headers, rows) {
  const head = "<thead><tr>" +
    headers.map(function (h) {
      return "<th>" + escapeHtml(h) + "</th>";
    }).join("") + "</tr></thead>";
  const body = "<tbody>" +
    rows.map(function (row) {
      return "<tr>" +
        row.map(function (cell) {
          if (cell && typeof cell === "object" && typeof cell.html === "string") {
            return "<td>" + cell.html + "</td>";
          }
          return "<td>" + escapeHtml(cell === null || cell === undefined ? "" : cell) + "</td>";
        }).join("") + "</tr>";
    }).join("") + "</tbody>";
  return '<div class="card table-wrap"><table class="docs-table">' + head + body + "</table></div>";
}

function paramsList(items, lang) {
  return (
    '<ul class="docs-params">' +
    items.map(function (it) {
      return (
        "<li>" + codeHtml(it.name) +
        (it.required ? ' <span class="docs-pill">' + escapeHtml(pick(lang, "必填", "required")) + "</span>" : "") +
        " — " + escapeHtml(it.desc) + "</li>"
      );
    }).join("") +
    "</ul>"
  );
}

function fieldTable(lang, rows) {
  return table(
    [pick(lang, "字段", "Field"), pick(lang, "类型", "Type"), pick(lang, "说明", "Description")],
    rows.map(function (r) {
      return [{ html: codeHtml(r[0]) }, { html: codeHtml(r[1]) }, r[2]];
    })
  );
}

function section(title, inner) {
  return '<section class="docs-section"><h2>' + escapeHtml(title) + "</h2>" + inner + "</section>";
}

function endpointCell(value) {
  return { html: codeHtml(value) };
}

/**
 * @param {{lang?: 'zh'|'en', hasCookie?: boolean, path?: string, origin?: string}} [options]
 * @returns {string} 完整 HTML
 */
export function renderDocsPage(options = {}) {
  const o = normalizeOpts(options);
  const lang = normalizeUiLang(o.lang);
  const L = function (zh, en) {
    return pick(lang, zh, en);
  };
  const base = (o.origin || DEFAULT_ORIGIN).replace(/\/+$/, "");
  const baseUrl = escapeHtml(base);
  const baseNote =
    L("以下示例使用 ", "Examples below use ") + "<code>" + baseUrl + "</code>" +
    L("，请替换为你的 Worker 地址。", "; replace it with your Worker origin.");
  const authText = L(
    "所有上游请求使用 Worker 环境变量 FB_COOKIE（浏览器 Cookie 整串）。Cookie 不会出现在任何页面、JSON 响应或日志中。缺失或失效时，需要登录的请求返回 401 AUTH_REQUIRED。翻译接口（/api/translate）不需要 FB_COOKIE。",
    "Upstream requests use the Worker environment variable FB_COOKIE (the full browser cookie string). The cookie never appears in any page, JSON response or log. When it is missing or expired, authenticated requests return 401 AUTH_REQUIRED. The translation endpoint (/api/translate) does not require FB_COOKIE."
  );

  /* ---------- 概览 ---------- */
  const htmlRoutes = [
    ["GET /", L("首页：搜索与粘贴链接直达（HTML）", "Home: search and open by link (HTML)")],
    ["GET /post?url=<fb>&comments_after=<token>[&fragment=1]", L("帖子详情页（SSR：多图/视频/评论/引用帖/外链卡）；comments_after 为评论游标，fragment=1 时仅返回评论条目片段", "Post detail page (SSR: photos/video/comments/shared post/link card); comments_after is the comments cursor; with fragment=1 returns only comment item fragments")],
    ["GET /p/<code>", L("分享短码对应的帖子页", "Post page for a share code")],
    ["GET /post/comments?cursor=<token>&fragment=1", L("评论条目片段（追加到评论区，不返回完整页面）", "Comment item fragment (appended to the comments list; not a full page)")],
    ["GET /u/<handle>[?cursor=<token>&fragment=1]", L("主页头部、相册与时间线；cursor 加载下一页，fragment=1 仅返回帖子卡片片段", "Profile header, photos and timeline; cursor loads the next page, fragment=1 returns only post card fragments")],
    ["GET /search?q=&tab=[&cursor=<token>][&fragment=1]", L("搜索结果页；tab 取 top / posts / people / pages / groups / videos；cursor 翻页，fragment=1 仅返回结果卡片/人物条目片段", "Search results; tab is top / posts / people / pages / groups / videos; cursor paginates, fragment=1 returns only result card / people item fragments")],
    ["GET /docs", L("本文档", "This documentation")],
    ["GET /settings?lang=zh|en&back=/…", L("写入语言 Cookie fbp_lang 后 302 回到站内 back", "Set the fbp_lang cookie and 302 back to a site-relative path")],
  ];
  const dataRoutes = [
    ["GET /api/post?url=", L("帖子 JSON（data 为 Post，含 commentsCursor 与 feedbackId）", "Post JSON (data is a Post, including commentsCursor and feedbackId)")],
    ["GET /api/p/<code>", L("分享短码帖子 JSON（data 为 Post）", "Share-code post JSON (data is a Post)")],
    ["GET /api/post/comments?cursor=<token>", L("评论分页 JSON（也支持 ?url=<fb> 取首批评论）；data 为 { comments, cursor }", "Comment pagination JSON (also supports ?url=<fb> for the first batch); data is { comments, cursor }")],
    ["GET /api/profile/<handle>[&cursor=<token>]", L("主页 JSON（data 为 Profile；cursor 加载下一页时间线）", "Profile JSON (data is a Profile; cursor loads the next timeline page)")],
    ["GET /api/search?q=&tab=[&cursor=<token>]", L("搜索 JSON（data 为 SearchPage；cursor 加载下一页）", "Search JSON (data is a SearchPage; cursor loads the next page)")],
    ["POST /api/translate", L("文本翻译（搜狗）；JSON body { text, to, from }，默认 to=zh-CHS、from=auto；无需 FB_COOKIE", "Text translation (Sogou); JSON body { text, to, from }, defaults to=zh-CHS, from=auto; no FB_COOKIE required")],
    ["GET /api/translate?text=&to=&from=", L("翻译调试接口（GET 查询参数；文本放 query 受 URL 长度限制）", "Translation debug endpoint (GET query params; text in the query is limited by URL length)")],
    ["GET /media/<base64url>", L("fbcdn 媒体代理（仅 *.fbcdn.net，透传 Range；非 JSON）", "fbcdn media proxy (only *.fbcdn.net, passes Range through; not JSON)")],
    ["GET /health", L("健康检查 JSON（不包含 Cookie 内容）", "Health check JSON (never includes cookie values)")],
    ["OPTIONS /api/*", L("CORS 预检；API 响应带 Access-Control-Allow-Origin: *", "CORS preflight; API responses carry Access-Control-Allow-Origin: *")],
  ];
  const overviewHtml =
    '<p class="section-desc">' +
    L(
      "HTML 页面由服务端渲染，无需 JavaScript 即可浏览；JSON API 与 HTML 页面共用同一数据层。",
      "HTML pages are server-rendered and work without JavaScript; the JSON API shares the same data layer."
    ) +
    "</p>" +
    "<h3>" + L("HTML 页面", "HTML pages") + "</h3>" +
    table([L("端点", "Endpoint"), L("说明", "Description")], htmlRoutes.map(function (r) {
      return [endpointCell(r[0]), r[1]];
    })) +
    "<h3>" + L("JSON API 与媒体", "JSON API & media") + "</h3>" +
    table([L("端点", "Endpoint"), L("说明", "Description")], dataRoutes.map(function (r) {
      return [endpointCell(r[0]), r[1]];
    })) +
    '<p class="docs-note">' + escapeHtml(authText) + "</p>";

  /* ---------- 快速开始 ---------- */
  const quickHtml =
    '<p class="section-desc">' +
    L("所有 JSON 响应使用统一信封：成功为 {ok:true,data:...}，失败为 {ok:false,error:{status,code,message,authRequired}}。",
      "Every JSON response uses a uniform envelope: success is {ok:true,data:...}; failure is {ok:false,error:{status,code,message,authRequired}}.") +
    "</p>" +
    codeBlock(
      "curl '" + base + "/api/post?url=https%3A%2F%2Fwww.facebook.com%2Fexample%2Fposts%2Fpfbid...'\n" +
      "curl '" + base + "/api/search?q=%E5%8E%9F%E7%A5%9E&tab=top'\n" +
      "curl '" + base + "/api/profile/Genshinimpact'"
    ) +
    codeBlock(
      "const res = await fetch('" + base + "/api/search?q=' + encodeURIComponent('原神') + '&tab=top');\n" +
      "const body = await res.json();\n" +
      "if (!body.ok) {\n" +
      "  console.error(body.error.status, body.error.code, body.error.message);\n" +
      "} else {\n" +
      "  console.log(body.data.query, body.data.posts.length, body.data.profiles.length);\n" +
      "}"
    ) +
    '<p class="docs-note">' + baseNote + "</p>";

  /* ---------- 帖子 ---------- */
  const postSample = JSON.stringify({
    ok: true,
    data: {
      id: "2925874727788672",
      href: "/post?url=https%3A%2F%2Fwww.facebook.com%2Fwongchai.kangkeeree.7%2Fposts%2Fpfbid...",
      url: "https://www.facebook.com/wongchai.kangkeeree.7/posts/pfbid...",
      createdAt: "2026-12-10T08:30:00.000Z",
      text: "正文纯文本，保留换行。\n#hashtag https://example.com",
      author: {
        id: "61597466106311",
        name: "Wongchai Kangkeeree",
        href: "/u/wongchai.kangkeeree.7",
        avatar: "/media/...",
        url: "https://www.facebook.com/wongchai.kangkeeree.7",
      },
      group: null,
      stats: { reactions: 216, comments: 9, shares: 13 },
      reactions: [
        { name: "赞", count: 143 },
        { name: "爱心", count: 73 },
      ],
      media: [
        { type: "photo", src: "/media/...", poster: null, width: 1023, height: 1537, alt: "" },
        { type: "video", src: "/media/...", poster: "/media/...", width: 1280, height: 720, alt: "" },
      ],
      link: {
        url: "https://example.com/article",
        title: "文章标题",
        description: "摘要文本",
        image: "/media/...",
      },
      comments: [
        {
          id: "1234567890",
          author: { name: "Alice", href: "/u/alice", avatar: "/media/..." },
          text: "评论正文",
          createdAt: "2026-12-10T09:00:00.000Z",
          reactions: 3,
          replies: [
            {
              id: "1234567891",
              author: { name: "Bob", href: "/u/bob", avatar: "/media/..." },
              text: "回复内容",
              createdAt: "2026-12-10T09:05:00.000Z",
              reactions: 0,
              replies: [],
            },
          ],
        },
      ],
      feedbackId: "123456789012345",
      commentsCursor: "c_4f1a2b3c4d5e6f708192a3b4",
      shared: null,
    },
  }, null, 2);

  const postFields = [
    ["id", "string", L("帖子 ID。", "Post ID.")],
    ["href", "string", L("站内帖子路径，形如 /post?url=<编码后的 url>。", "Internal post path, e.g. /post?url=<encoded url>.")],
    ["url", "string", L("规范化后的 Facebook 原始链接。", "Normalized original Facebook URL.")],
    ["createdAt", "string|null", L("ISO 8601 发布时间；未知为 null。", "ISO 8601 publish time; null when unknown.")],
    ["text", "string", L("正文纯文本，保留换行。", "Plain-text body, newlines preserved.")],
    ["author", "object", L("作者：id、name、href（站内主页）、avatar（已代理）、url（FB 原始链接）。", "Author: id, name, href (internal profile), avatar (proxied), url (original Facebook link).")],
    ["group", "object|null", L("所在群组：name、href；不在群组时为 null。", "Group: name, href; null when not in a group.")],
    ["stats", "object", L("互动统计：reactions、comments、shares，未知为 null。", "Engagement: reactions, comments, shares; null when unknown.")],
    ["reactions", "Array<{name,count}>", L("回应分布（如 赞/爱心/笑），可为空数组。", "Reaction breakdown (e.g. Like/Love/Haha); may be empty.")],
    ["media", "Array<Media>", L("媒体：type 为 photo 或 video；photo 的 src 为图片代理地址；video 的 src 为 mp4 代理、poster 为封面；width/height/alt 可为空。", "Media: type is photo or video; photo src is a proxied image; video src is proxied mp4 and poster is the cover; width/height/alt may be null/empty.")],
    ["link", "object|null", L("外链预览：url、title、description、image（代理后的图片或 null）。", "Link preview: url, title, description, image (proxied image or null).")],
    ["comments", "Comment[]", L("评论列表，回复嵌套在 replies 中（一层）。", "Comments; replies are nested in replies (one level).")],
    ["feedbackId", "string|null", L("评论反馈 ID（评论分页与展开定位使用）；无法定位时为 null。", "Feedback ID used to locate comments for pagination/expansion; null when unavailable.")],
    ["commentsCursor", "string|null", L("下一批顶层评论的不透明 token（c_ 开头）；没有更多评论或未包含评论时为 null。", "Opaque token (starts with c_) for the next batch of top-level comments; null when there are no more comments or comments were not included.")],
    ["shared", "Post|null", L("转发/引用帖，结构同 Post，最多一层。", "Shared/quoted post with the same structure as Post, at most one level.")],
  ];
  const commentFields = [
    ["id", "string", L("评论 ID。", "Comment ID.")],
    ["author", "object", L("评论者：name、href（站内主页）、avatar（已代理）。", "Commenter: name, href (internal profile), avatar (proxied).")],
    ["text", "string", L("评论正文纯文本。", "Plain-text comment body.")],
    ["createdAt", "string|null", L("ISO 8601 时间；未知为 null。", "ISO 8601 time; null when unknown.")],
    ["reactions", "number", L("点赞数，0 表示没有或未知。", "Like count; 0 means none or unknown.")],
    ["replies", "Comment[]", L("回复列表（一层）。", "Replies (one level).")],
  ];

  const postHtml =
    '<p class="section-desc">' +
    L("按 Facebook 帖子链接或分享短码读取单条帖子。", "Read a single post by Facebook URL or share code.") +
    "</p>" +
    "<h3>" + L("参数", "Parameters") + "</h3>" +
    paramsList([
      { name: "url", required: true, desc: L("完整 Facebook 帖子链接（含视频、分享链接等），需 URL 编码；/api/p/<code> 改用路径参数 code。", "Full Facebook post URL (video or share links included), URL-encoded; /api/p/<code> takes a path parameter instead.") },
    ], lang) +
    codeBlock(
      "curl '" + base + "/api/post?url=https%3A%2F%2Fwww.facebook.com%2Fexample%2Fposts%2Fpfbid...'\n" +
      "curl '" + base + "/api/p/1AbCdEfGh'"
    ) +
    "<h3>" + L("评论分页（JSON）", "Comments pagination (JSON)") + "</h3>" +
    paramsList([
      { name: "cursor", desc: L("Post.commentsCursor 返回的 token（c_ 开头）；与 url 二选一。返回 data: { comments: Comment[], cursor: string|null }。", "Token (starts with c_) from Post.commentsCursor; use either cursor or url. Returns data: { comments: Comment[], cursor: string|null }.") },
      { name: "url", desc: L("帖子链接（没有 token 时取首批评论）；与 cursor 二选一。", "Post URL (fetches the first batch when no token is available); use either url or cursor.") },
    ], lang) +
    codeBlock(
      "curl '" + base + "/api/post/comments?url=https%3A%2F%2Fwww.facebook.com%2Fexample%2Fposts%2Fpfbid...'\n" +
      "curl '" + base + "/api/post/comments?cursor=c_4f1a2b3c4d5e6f708192a3b4'"
    ) +
    "<h3>" + L("响应示例", "Response example") + "</h3>" +
    codeBlock(postSample) +
    "<h3>" + L("Post 字段", "Post fields") + "</h3>" +
    fieldTable(lang, postFields) +
    "<h3>" + L("Comment 字段", "Comment fields") + "</h3>" +
    fieldTable(lang, commentFields) +
    '<p class="docs-note">' +
    L("所有可选字段都保证存在：未知值为 null、空数组 [] 或空字符串。页面里的媒体均为站内 /media/ 代理地址。",
      "Every declared field is always present: unknown values are null, [] or an empty string. All media on pages use internal /media/ proxy URLs.") +
    "</p>";

  /* ---------- 主页 ---------- */
  const profileSample = [
    "{",
    '  "ok": true,',
    '  "data": {',
    '    "user": {',
    '      "id": "100001234567890",',
    '      "name": "Genshin Impact",',
    '      "handle": "Genshinimpact",',
    '      "href": "/u/Genshinimpact",',
    '      "avatar": "/media/...",',
    '      "cover": "/media/...",',
    '      "bio": "简介文本",',
    '      "category": "游戏/玩具",',
    '      "followersText": "1.2万位粉丝",',
    '      "followingText": null,',
    '      "verified": true,',
    '      "url": "https://www.facebook.com/Genshinimpact"',
    "    },",
    '    "posts": [',
    '      { "id": "2925874727788672", "href": "/post?url=...", "text": "正文…", "media": [], "comments": [] }',
    "    ],",
    '    "photos": [',
    '      { "id": "9876543210", "src": "/media/...", "width": 1080, "height": 1080 }',
    "    ],",
    '    "cursor": "c_4f1a2b3c4d5e6f708192a3b4"',
    "  }",
    "}",
  ].join("\n");
  const profileFields = [
    ["user.id", "string", L("主页/用户 ID。", "Profile/user ID.")],
    ["user.name", "string", L("显示名称。", "Display name.")],
    ["user.handle", "string", L("主页 handle（用户名、id:<数字> 或 groups/<slug>）。", "Profile handle (username, id:<digits>, or groups/<slug>).")],
    ["user.href", "string", L("站内主页路径，形如 /u/<handle>。", "Internal profile path, e.g. /u/<handle>.")],
    ["user.avatar", "string", L("头像代理地址。", "Proxied avatar URL.")],
    ["user.cover", "string|null", L("封面代理地址，可为 null。", "Proxied cover URL or null.")],
    ["user.bio", "string", L("简介纯文本，可为空串。", "Plain-text bio, may be empty.")],
    ["user.category", "string|null", L("主页分类（Page 常见）。", "Page category (common on Pages).")],
    ["user.followersText", "string|null", L("粉丝数展示文本（由 Facebook 给出，如“1.2万位粉丝”）。", "Follower display text as provided by Facebook.")],
    ["user.followingText", "string|null", L("关注数展示文本。", "Following display text.")],
    ["user.verified", "boolean", L("是否认证主页。", "Whether the profile is verified.")],
    ["user.url", "string", L("Facebook 原始主页链接。", "Original Facebook profile URL.")],
    ["posts", "Post[]", L("时间线帖子，结构同帖子接口的 data。", "Timeline posts; each item matches the Post structure.")],
    ["photos", "Array<{id,src,width,height}>", L("相册图片（已代理），可为空数组。", "Album photos (proxied); may be empty.")],
    ["cursor", "string|null", L("下一页时间线的不透明 token（c_ 开头 + 24 位十六进制）；没有更多帖子为 null。", "Opaque token (c_ plus 24 hex digits) for the next timeline page; null when there are no more posts.")],
  ];
  const profileHtml =
    '<p class="section-desc">' +
    L("读取用户、主页（Page）或群组（Group）的头部信息与初始时间线。", "Read the header and initial timeline of a user, Page or Group.") +
    "</p>" +
    "<h3>" + L("handle 规则", "Handle rules") + "</h3>" +
    '<ul class="docs-params">' +
    "<li>" + L("用户名 / 主页名：", "Username / page name: ") + codeHtml("wongchai.kangkeeree.7") + "、" + codeHtml("Genshinimpact") + "</li>" +
    "<li>" + L("profile.php 主页：", "profile.php profiles: ") + codeHtml(L("id:<数字>", "id:<digits>")) + L("，例如 ", ", e.g. ") + codeHtml("id:61597466106311") + "</li>" +
    "<li>" + L("群组：", "Groups: ") + codeHtml("groups/<slug>") + L("，例如 ", ", e.g. ") + codeHtml("groups/genshinimpactofficial") + "</li>" +
    "</ul>" +
    "<h3>" + L("参数", "Parameters") + "</h3>" +
    paramsList([
      { name: "cursor", desc: L("上一页 Profile.cursor 返回的 token（c_ 开头）；仅加载下一页时间线。HTML 页面还接受 fragment=1 只返回帖子卡片片段。", "Token (starts with c_) from the previous Profile.cursor; loads the next timeline page only. HTML pages also accept fragment=1 to return only post card fragments.") },
    ], lang) +
    codeBlock(
      "curl '" + base + "/api/profile/Genshinimpact'\n" +
      "curl '" + base + "/api/profile/Genshinimpact?cursor=c_4f1a2b3c4d5e6f708192a3b4'\n" +
      "curl '" + base + "/api/profile/id%3A61597466106311'\n" +
      "curl '" + base + "/api/profile/groups%2Fgenshinimpactofficial'"
    ) +
    "<h3>" + L("响应示例", "Response example") + "</h3>" +
    codeBlock(profileSample) +
    "<h3>" + L("Profile 字段", "Profile fields") + "</h3>" +
    fieldTable(lang, profileFields) +
    '<p class="docs-note">' +
    escapeHtml(L("示例中 posts 仅列出部分字段；实际每项都包含完整的 Post 字段。HTML 页面为 /u/<handle>。",
      "The sample lists only some post fields; each real item contains the full Post structure. The HTML page is /u/<handle>.")) +
    "</p>";

  /* ---------- 搜索 ---------- */
  const searchSample = [
    "{",
    '  "ok": true,',
    '  "data": {',
    '    "query": "原神",',
    '    "tab": "top",',
    '    "posts": [',
    '      { "id": "2925874727788672", "href": "/post?url=...", "text": "正文…", "media": [], "comments": [] }',
    "    ],",
    '    "profiles": [',
    "      {",
    '        "id": "100001234567890",',
    '        "name": "Genshin Impact",',
    '        "href": "/u/Genshinimpact",',
    '        "avatar": "/media/...",',
    '        "kind": "page",',
    '        "subtitle": "游戏/玩具 · 1.2万位粉丝"',
    "      }",
    "    ],",
    '    "cursor": "c_4f1a2b3c4d5e6f708192a3b4"',
    "  }",
    "}",
  ].join("\n");
  const searchPageFields = [
    ["query", "string", L("搜索关键词。", "Search keyword.")],
    ["tab", "string", L("当前分类：top / posts / people / pages / groups / videos。", "Active tab: top / posts / people / pages / groups / videos.")],
    ["posts", "Post[]", L("帖子或视频结果，结构同 Post。", "Post or video results; same structure as Post.")],
    ["profiles", "SearchProfile[]", L("用户、主页或群组结果。", "People, Page or Group results.")],
    ["cursor", "string|null", L("下一页的不透明 token（c_ 开头 + 24 位十六进制，原始游标由 Worker 在 Cache API 保存约 1 小时）；没有更多结果为 null。", "Opaque token for the next page (c_ plus 24 hex digits; the real cursor is stored by the Worker in Cache API for about one hour); null when there are no more results.")],
  ];
  const searchProfileFields = [
    ["id", "string", L("结果 ID。", "Result ID.")],
    ["name", "string", L("显示名称。", "Display name.")],
    ["href", "string", L("站内主页路径（/u/...）。", "Internal profile path (/u/...).")],
    ["avatar", "string", L("头像代理地址。", "Proxied avatar URL.")],
    ["kind", "string", L("类型：user / page / group。", "Kind: user / page / group.")],
    ["subtitle", "string", L("副标题（分类、粉丝数等），可为空串。", "Subtitle (category, follower count, etc.), may be empty.")],
  ];
  const searchHtml =
    '<p class="section-desc">' +
    L("按关键词搜索帖子、用户、主页、群组与视频。搜索需要有效 FB Cookie。", "Search posts, people, pages, groups and videos by keyword. Search requires a valid FB Cookie.") +
    "</p>" +
    "<h3>" + L("参数", "Parameters") + "</h3>" +
    paramsList([
      { name: "q", required: true, desc: L("搜索关键词。", "Search keyword.") },
      { name: "tab", desc: L("top（默认）、posts、people、pages、groups、videos。", "top (default), posts, people, pages, groups, videos.") },
      { name: "cursor", desc: L("上一页返回的 c_ 开头不透明 token，需与相同 q/tab 搭配；无效、过期或与查询不匹配返回 400 BAD_REQUEST。HTML 页面还支持 fragment=1 只返回结果卡片/人物条目片段。", "Opaque token (starts with c_) returned by the previous page; must match the same q/tab. Invalid, expired or mismatched tokens return 400 BAD_REQUEST. HTML pages also support fragment=1 to return only result card / people item fragments.") },
    ], lang) +
    codeBlock(
      "curl '" + base + "/api/search?q=%E5%8E%9F%E7%A5%9E&tab=top'\n" +
      "curl '" + base + "/api/search?q=%E5%8E%9F%E7%A5%9E&tab=top&cursor=c_4f1a2b3c4d5e6f708192a3b4'"
    ) +
    "<h3>" + L("响应示例", "Response example") + "</h3>" +
    codeBlock(searchSample) +
    "<h3>" + L("SearchPage 字段", "SearchPage fields") + "</h3>" +
    fieldTable(lang, searchPageFields) +
    "<h3>" + L("SearchProfile 字段", "SearchProfile fields") + "</h3>" +
    fieldTable(lang, searchProfileFields) +
    '<p class="docs-note">' +
    L("缺少或失效的 FB Cookie 会返回 401 AUTH_REQUIRED（authRequired: true）；帖子直链和主页在部分情况下仍可读取。",
      "A missing or expired FB Cookie returns 401 AUTH_REQUIRED (authRequired: true); direct post links and profiles may still work in some cases.") +
    "</p>";

  /* ---------- 媒体 ---------- */
  const mediaUrl = "https://scontent.xx.fbcdn.net/v/t1.0-9/sample.jpg";
  const videoUrl = "https://video.xx.fbcdn.net/v/t42.1790-2/sample.mp4";
  const mediaB64 = "aHR0cHM6Ly9zY29udGVudC54eC5mYmNkbi5uZXQvdi90MS4wLTkvc2FtcGxlLmpwZw";
  const videoB64 = "aHR0cHM6Ly92aWRlby54eC5mYmNkbi5uZXQvdi90NDIuMTc5MC0yL3NhbXBsZS5tcDQ";
  const mediaHtml =
    '<p class="section-desc">' +
    escapeHtml(L(
      "所有图片、视频封面与视频流都经站内 /media/<base64url> 代理，浏览器不会直接访问 Facebook CDN。base64url 为原始 https 地址的 URL-safe Base64 编码（去掉末尾 =）。",
      "All images, video posters and video streams are proxied via /media/<base64url>; the browser never talks to Facebook CDN directly. base64url is the URL-safe Base64 (padding removed) of the original https URL."
    )) +
    "</p>" +
    "<h3>" + L("示例", "Examples") + "</h3>" +
    codeBlock(
      "# " + L("原始地址", "Original URL") + ": " + mediaUrl + "\n" +
      "curl -o photo.jpg '" + base + "/media/" + mediaB64 + "'\n\n" +
      "# " + L("原始地址", "Original URL") + ": " + videoUrl + "\n" +
      "# " + L("Range 透传（视频拖动进度条）", "Range passthrough (video seeking)") + "\n" +
      "curl -r 0-1048575 -o part.mp4 '" + base + "/media/" + videoB64 + "'"
    ) +
    paramsList([
      { name: "base64url", required: true, desc: L("原始资源 https 地址的 base64url 编码，解码后主机必须匹配 *.fbcdn.net，否则返回 400 BAD_REQUEST。", "base64url of the original https asset URL; after decoding, the host must match *.fbcdn.net, otherwise 400 BAD_REQUEST.") },
    ], lang) +
    '<p class="docs-note">' +
    L("仅允许 https 且域名为 *.fbcdn.net 的资源；支持 Range 请求并透传 206；非 Range 响应缓存 86400 秒并标记 immutable。",
      "Only https assets on *.fbcdn.net are allowed. Range requests are passed through with 206; non-Range responses are cached for 86400s as immutable.") +
    "</p>";

  /* ---------- 错误码 ---------- */
  const errorRows = [
    ["400", "BAD_REQUEST", L("参数缺失或无效（非 Facebook 链接、无效 handle、不在白名单的媒体地址、无效/过期或与查询不匹配的翻页 token、翻译文本缺失/过长/目标语言不支持等）。", "Missing or invalid parameter (non-Facebook link, invalid handle, non-whitelisted media URL, invalid/expired or mismatched pagination token, missing/too-long translation text, unsupported target language, etc.).")],
    ["401", "AUTH_REQUIRED", L("FB_COOKIE 缺失或已失效（authRequired 为 true）。配置后重试。", "FB_COOKIE is missing or expired (authRequired is true). Configure it and retry.")],
    ["404", "NOT_FOUND", L("帖子、主页或分享短码不存在、不可见或无法解析。", "Post, profile or share code does not exist, is not visible, or could not be parsed.")],
    ["405", "METHOD_NOT_ALLOWED", L("该路径不支持此 HTTP 方法（页面与 /api 仅支持 GET，/api 额外支持 OPTIONS；/api/translate 另支持 POST）。", "HTTP method not supported (pages and /api use GET; /api also allows OPTIONS; /api/translate also supports POST).")],
    ["429", "RATE_LIMITED", L("请求 Facebook 过于频繁，请稍后重试。", "Too many requests to Facebook; retry later.")],
    ["502", "UPSTREAM_ERROR", L("上游返回异常、页面无法解析，或搜狗翻译服务失败。", "Upstream returned an unexpected response, the page could not be parsed, or the Sogou translation service failed.")],
    ["504", "UPSTREAM_TIMEOUT", L("上游超时或网络不可达。", "Upstream timed out or is unreachable.")],
    ["500", "INTERNAL_ERROR", L("Worker 内部未预期错误。", "Unexpected internal Worker error.")],
  ];
  const errorSample = JSON.stringify({
    ok: false,
    error: {
      status: 401,
      code: "AUTH_REQUIRED",
      message: "Facebook Cookie 缺失或已失效",
      authRequired: true,
    },
  }, null, 2);
  const errorsHtml =
    '<p class="section-desc">' +
    L("JSON API 失败时统一返回以下信封；HTML 页面则渲染对应的错误页。", "Failed JSON API calls return the envelope below; HTML pages render an error page instead.") +
    "</p>" +
    codeBlock(errorSample) +
    "<h3>" + L("错误码", "Error codes") + "</h3>" +
    table(
      ["HTTP", L("错误码", "Code"), L("含义", "Meaning")],
      errorRows.map(function (r) {
        return [{ html: codeHtml(r[0]) }, { html: codeHtml(r[1]) }, r[2]];
      })
    ) +
    '<p class="docs-note">' +
    L("401 且 authRequired 为 true 时：在本地把 Cookie 写入 .dev.vars 的 FB_COOKIE，线上执行 wrangler secret put FB_COOKIE，然后重试。页面与日志都不会输出 Cookie 值。",
      "On 401 with authRequired: put the cookie into FB_COOKIE in local .dev.vars, or run wrangler secret put FB_COOKIE in production, then retry. Pages and logs never print cookie values.") +
    "</p>";

  /* ---------- 设置 / 缓存 / 限制 ---------- */
  const settingsHtml =
    paramsList([
      { name: "lang", required: true, desc: L("界面语言：zh 或 en。", "UI language: zh or en.") },
      { name: "back", desc: L("跳转回的目标，仅接受站内相对路径（以单个 / 开头）；否则回落到 /。", "Redirect target; only a site-relative path (single leading /) is accepted, otherwise falls back to /.") },
    ], lang) +
    codeBlock(
      "curl -i '" + base + "/settings?lang=en&back=%2Fdocs'\n" +
      "# 302 Location: /docs\n" +
      "# Set-Cookie: fbp_lang=en; Path=/; SameSite=Lax"
    ) +
    "<h3>" + L("健康检查", "Health check") + "</h3>" +
    codeBlock(
      "curl '" + base + "/health'\n" +
      "# => { \"ok\": true, \"service\": \"facebook-proxy\", \"cookieConfigured\": true, \"relayConfigured\": false, \"ts\": \"...\" }"
    ) +
    '<p class="docs-note">' +
    L("健康检查只返回配置状态与时间戳，不包含 Cookie 值或任何密钥。",
      "The health check only reports configuration status and a timestamp; it never includes cookie values or secrets.") +
    "</p>" +
    "<h3>" + L("缓存与限制", "Caching & limits") + "</h3>" +
    '<ul class="docs-params">' +
    "<li>" + L("HTML 页面缓存 120 秒（缓存键包含界面语言）；401 与登录错误不缓存。", "HTML pages are cached for 120s (cache key includes UI language); 401 and login errors are not cached.") + "</li>" +
    "<li>" + L("媒体代理缓存 86400 秒（immutable）；带 Range 的请求跳过缓存并透传 206。", "Media proxy responses are cached for 86400s (immutable); Range requests bypass the cache and pass 206 through.") + "</li>" +
    "<li>" + L("JSON API 缓存 60 秒。", "JSON API responses are cached for 60s.") + "</li>" +
    "<li>" + L("只读代理：不写入 Facebook，不提供发布、点赞或评论接口。", "Read-only proxy: never writes to Facebook and provides no publish, like or comment endpoints.") + "</li>" +
    "<li>" + L("所有上游请求使用 FB_COOKIE，可通过 UPSTREAM_RELAY 与 FB_USER_AGENT 调整出口；这些值不会出现在响应中。", "Upstream requests use FB_COOKIE and can be tuned with UPSTREAM_RELAY and FB_USER_AGENT; none of these values appear in responses.") + "</li>" +
    "</ul>";

  /* ---------- 翻页（Pagination） ---------- */
  const paginationHtml =
    '<p class="section-desc">' +
    escapeHtml(L(
      "搜索、主页时间线与顶层评论采用不透明游标分页：完整页面、JSON 与 HTML 片段响应都会给出以 c_ 开头、后接 24 位十六进制的 token（即 cursor）。真实的 Facebook 游标保存在 Worker 的 Cache API 中（约 1 小时，按数据中心隔离），Worker 同时校验 token 与本次查询条件（q/tab、handle 或帖子地址）是否匹配。",
      "Search, profile timelines and top-level comments use opaque cursor pagination: full pages, JSON responses and HTML fragments all return a token (cursor) starting with c_ followed by 24 hex digits. The real Facebook cursor is stored in the Worker's Cache API (about one hour, isolated per data center), and the Worker verifies that the token matches the query (q/tab, handle or post URL)."
    )) +
    "</p>" +
    "<h3>" + L("支持范围", "Supported") + "</h3>" +
    '<ul class="docs-params">' +
    "<li>" + escapeHtml(L("搜索页全部 6 个 tab：top / posts / people / pages / groups / videos。", "All 6 search tabs: top / posts / people / pages / groups / videos.")) + "</li>" +
    "<li>" + escapeHtml(L("用户与公共主页（Page）的时间线。", "Timelines of users and public Pages.")) + "</li>" +
    "<li>" + escapeHtml(L("顶层评论（帖子页“加载更多评论”、/post/comments 与 /api/post/comments）。", "Top-level comments (the post page's “Load more comments”, /post/comments and /api/post/comments).")) + "</li>" +
    "</ul>" +
    "<h3>" + L("限制", "Limitations") + "</h3>" +
    '<ul class="docs-params">' +
    "<li>" + escapeHtml(L("只能按顺序加载下一页，不能跳到指定页或回退；需要从头开始请重新加载列表首页。", "Only the next page can be loaded in order; jumping to a specific page or going back is not supported. Reload the first page to start over.")) + "</li>" +
    "<li>" + escapeHtml(L("群组（Group）主页的时间线暂不支持翻页。", "Group profiles' timelines do not support pagination yet.")) + "</li>" +
    "<li>" + escapeHtml(L("评论回复（replies）的展开与翻页暂不支持。", "Expanding or paginating comment replies is not supported yet.")) + "</li>" +
    "<li>" + escapeHtml(L("翻页由 Worker 直接向 Facebook 发起 GraphQL 请求，不经过 UPSTREAM_RELAY。", "Pagination sends GraphQL requests directly to Facebook and does not go through UPSTREAM_RELAY.")) + "</li>" +
    "<li>" + escapeHtml(L("token 约 1 小时后过期；过期、无效或与查询不匹配时返回 400 BAD_REQUEST，需要重新加载列表获取新 token。", "Tokens expire after about one hour; expired, invalid or mismatched tokens return 400 BAD_REQUEST, so reload the list to obtain a fresh token.")) + "</li>" +
    "</ul>" +
    "<h3>" + L("cursor 字段与响应头", "Cursor fields & headers") + "</h3>" +
    '<ul class="docs-params">' +
    "<li>" + escapeHtml(L("JSON 初始响应中：SearchPage.cursor、Profile.cursor、Post.commentsCursor 为 token 或 null（null 表示没有更多）。", "In initial JSON responses, SearchPage.cursor, Profile.cursor and Post.commentsCursor are tokens or null (null means no more).")) + "</li>" +
    "<li>" + escapeHtml(L("JSON 评论分页响应 /api/post/comments 的 data 为 { comments, cursor }，其中 cursor 同样是 token 或 null。", "The /api/post/comments JSON pagination response has data = { comments, cursor }, where cursor is also a token or null.")) + "</li>" +
    "<li>" + escapeHtml(L("HTML 片段响应（fragment=1）通过响应头 X-FB-Next-Cursor 返回下一个 token；空串表示没有更多。", "HTML fragment responses (fragment=1) return the next token in the X-FB-Next-Cursor response header; an empty string means no more.")) + "</li>" +
    "</ul>" +
    "<h3>" + L("JSON 翻页示例", "JSON pagination example") + "</h3>" +
    codeBlock(
      "# " + L("1) 首次请求，取 data.cursor", "1) First request: read data.cursor") + "\n" +
      "curl '" + base + "/api/search?q=%E5%8E%9F%E7%A5%9E&tab=top'\n" +
      '# => { "ok": true, "data": { "query": "原神", "tab": "top", "posts": [...], "profiles": [...], "cursor": "c_4f1a2b3c4d5e6f708192a3b4" } }\n\n' +
      "# " + L("2) 带上 cursor 获取下一批（q/tab 保持一致），响应含下一批数据与新的 cursor", "2) Pass cursor to fetch the next batch (keep q/tab unchanged); the response carries the next batch and a new cursor") + "\n" +
      "curl '" + base + "/api/search?q=%E5%8E%9F%E7%A5%9E&tab=top&cursor=c_4f1a2b3c4d5e6f708192a3b4'\n" +
      '# => { "ok": true, "data": { "query": "原神", "tab": "top", "posts": [...], "profiles": [...], "cursor": "c_9a8b7c6d5e4f30211203f4a5" } }\n\n' +
      "# " + L("3) 没有更多时 cursor 为 null；token 过期或无效返回 400 BAD_REQUEST", "3) cursor is null when there is no more; expired or invalid tokens return 400 BAD_REQUEST")
    ) +
    "<h3>" + L("HTML 渐进增强与回退", "HTML progressive enhancement & fallback") + "</h3>" +
    '<ul class="docs-params">' +
    "<li>" + escapeHtml(L("搜索页的加载更多链接形如 /search?q=<q>&tab=<tab>&cursor=<token>，主页时间线为 /u/<handle>?cursor=<token>；无 JS 时直接打开下一页完整页面。", "The search load-more link is /search?q=<q>&tab=<tab>&cursor=<token> and profile timelines use /u/<handle>?cursor=<token>; without JavaScript these open the full next page.")) + "</li>" +
    "<li>" + escapeHtml(L("页面内联 JS 会在同一 URL 后追加 &fragment=1 并 fetch：搜索返回结果卡片/人物条目片段，主页返回帖子卡片片段；评论按钮请求 /post/comments?cursor=<token>&fragment=1。", "Inline page JavaScript appends &fragment=1 to the same URL and fetches it: search returns result card / people item fragments, profiles return post card fragments, and the comments button requests /post/comments?cursor=<token>&fragment=1.")) + "</li>" +
    "<li>" + escapeHtml(L("片段会被追加到现有列表末尾；页面根据 X-FB-Next-Cursor 更新下一次请求的 cursor，若为空则隐藏加载更多区域。失败时保留按钮/链接并显示重试提示。", "Fragments are appended to the end of the existing list; the page updates the cursor for the next request from X-FB-Next-Cursor, or hides the load-more area when it is empty. On failure the button/link stays available with a retry message.")) + "</li>" +
    "<li>" + escapeHtml(L("/post?url=<fb>&comments_after=<token>&fragment=1 同样返回评论条目片段（fragment=1 时不返回完整页面）。", "/post?url=<fb>&comments_after=<token>&fragment=1 also returns comment item fragments (fragment=1 never returns a full page).")) + "</li>" +
    "</ul>" +
    '<p class="docs-note">' +
    escapeHtml(L("fragment=1 只返回列表/评论 HTML 片段，不包含 <html>/<head>/<body> 等页面框架；请由页面内联 JS 或 XHR/fetch 使用。无 JS 回退请使用不带 fragment 的完整页面链接。", "fragment=1 returns only list/comment HTML fragments without the <html>/<head>/<body> page frame; use it from the page's inline JavaScript or XHR/fetch. For the no-JavaScript fallback use the full-page link without fragment.")) +
    "</p>";

  /* ---------- 翻译（搜狗） ---------- */
  const translateFields = [
    ["translation", "string", L("译文纯文本（保留换行）。", "Translated plain text (newlines preserved).")],
    ["from", "string", L("检测/归一化后的源语言代码。", "Detected or normalized source language code.")],
    ["to", "string", L("实际使用的目标语言代码。", "Target language code actually used.")],
    ["same", "boolean", L("译文与原文相同或原文已是目标语言时为 true。", "True when the translation equals the original or the text is already in the target language.")],
    ["engine", "string", L("可选；当前实现附带 \"sogou\"。", "Optional; the current implementation includes \"sogou\".")],
  ];
  const translateHtml =
    '<p class="section-desc">' +
    escapeHtml(L(
      "帖子页的机器翻译由搜狗翻译提供：POST /api/translate 把文本翻译为目标语言，默认目标为简体中文（zh-CHS）；接口不需要 FB_COOKIE。",
      "Machine translation on the post page is provided by Sogou Translate: POST /api/translate translates text into the target language, defaulting to Simplified Chinese (zh-CHS); the endpoint does not require FB_COOKIE."
    )) +
    "</p>" +
    "<h3>" + L("参数", "Parameters") + "</h3>" +
    paramsList([
      { name: "text", required: true, desc: L("要翻译的文本；不能为空，最长 20000 字符，否则返回 400 BAD_REQUEST。", "Text to translate; must be non-empty and at most 20000 characters, otherwise 400 BAD_REQUEST.") },
      { name: "to", desc: L("目标语言代码，默认 zh-CHS。支持 zh-CHS、en、ja、ko、fr、de、ru、es；不支持 zh-CHT。常见别名（zh、zh-CN、en-US 等）会归一化；不支持的代码返回 400 BAD_REQUEST。", "Target language code, default zh-CHS. Supports zh-CHS, en, ja, ko, fr, de, ru, es; zh-CHT is not supported. Common aliases (zh, zh-CN, en-US, etc.) are normalized; unsupported codes return 400 BAD_REQUEST.") },
      { name: "from", desc: L("源语言提示，默认 auto（自动检测）；无法识别的值按 auto 处理。", "Source language hint, default auto (auto-detect); unrecognized values fall back to auto.") },
    ], lang) +
    '<p class="docs-note">' +
    escapeHtml(L("POST 必须带 Content-Type: application/json，请求体为 JSON 对象（如 {\"text\":\"Hello\",\"to\":\"zh-CHS\",\"from\":\"auto\"}）；GET /api/translate?text=&to=&from= 仅用于调试，文本放在 query 中会受 URL 长度限制。", "POST requires Content-Type: application/json and a JSON object body (e.g. {\"text\":\"Hello\",\"to\":\"zh-CHS\",\"from\":\"auto\"}); GET /api/translate?text=&to=&from= is for debugging only, and text in the query string is limited by URL length.")) +
    "</p>" +
    "<h3>" + L("请求示例", "Examples") + "</h3>" +
    codeBlock(
      "curl -X POST '" + base + "/api/translate' \\\n" +
      "  -H 'content-type: application/json' \\\n" +
      "  -d '{\"text\":\"Hello world\",\"to\":\"zh-CHS\",\"from\":\"auto\"}'\n" +
      '# => { "ok": true, "data": { "translation": "你好，世界", "from": "en", "to": "zh-CHS", "same": false, "engine": "sogou" } }\n\n' +
      "# " + L("GET 调试（文本放 query，受 URL 长度限制）", "GET debug (text in query, limited by URL length)") + "\n" +
      "curl '" + base + "/api/translate?text=Hello%20world&to=ja'"
    ) +
    "<h3>" + L("响应字段（data）", "Response fields (data)") + "</h3>" +
    fieldTable(lang, translateFields) +
    "<h3>" + L("错误", "Errors") + "</h3>" +
    '<ul class="docs-params">' +
    "<li>" + escapeHtml(L("400 BAD_REQUEST：text 缺失/空白、超过 20000 字符、to 不支持、请求体不是 JSON 或 POST 缺少 application/json。", "400 BAD_REQUEST: missing/blank text, more than 20000 characters, unsupported to, non-JSON body, or POST without application/json.")) + "</li>" +
    "<li>" + escapeHtml(L("502 UPSTREAM_ERROR：搜狗翻译不可用、会话初始化失败或响应无法解析。", "502 UPSTREAM_ERROR: Sogou Translate unavailable, session initialization failed, or the response could not be parsed.")) + "</li>" +
    "<li>" + escapeHtml(L("其余错误沿用统一错误信封；翻译接口不需要 FB_COOKIE，也不会返回 Cookie 内容。", "Other errors use the standard error envelope; the translation endpoint requires no FB_COOKIE and never returns cookie values.")) + "</li>" +
    "</ul>" +
    "<h3>" + L("帖子页翻译 UI", "Post page translation UI") + "</h3>" +
    '<ul class="docs-params">' +
    "<li>" + escapeHtml(L("帖子详情页加载后自动翻译主帖与引用/转发帖正文到当前目标语言（默认 zh-CHS）；原文始终保留，译文显示在原文下方并标注“搜狗翻译”，支持隐藏/显示与失败重试。", "After a post detail page loads, the main post and any quoted/shared post text are automatically translated into the current target language (default zh-CHS). The original text stays visible; translations appear below it with a “Sogou Translate” label and support hide/show and retry on failure.")) + "</li>" +
    "<li>" + escapeHtml(L("目标语言选择（8 种）位于主帖正文下方；切换后会重新翻译本页已翻译内容（主帖、引用帖以及已请求过的评论译文）。选择保存在浏览器 localStorage 的 fbp_translate_to 键，无效值回退 zh-CHS。", "A target language selector (8 languages) sits below the main post text; changing it re-translates everything already translated on the page (main post, quoted post and any requested comment translations). The choice is stored in browser localStorage under fbp_translate_to; invalid values fall back to zh-CHS.")) + "</li>" +
    "<li>" + escapeHtml(L("评论区每条评论（含回复）都有“翻译”按钮，点击后才请求译文，不会自动翻译全部评论；译文可隐藏/显示。", "Every comment (including replies) has a “Translate” button; translation is requested only on click and comments are never auto-translated; translations can be hidden/shown.")) + "</li>" +
    "<li>" + escapeHtml(L("目标为 zh-CHS 且原文明显以中文为主（CJK 字符占非空白字符 50% 以上）时不自动请求，仍可用“翻译”按钮手动触发；浏览器按相同 text+to 缓存结果，避免重复请求。", "When the target is zh-CHS and the source is clearly mostly Chinese (CJK characters make up at least 50% of non-whitespace characters), auto-translation is skipped but the “Translate” button still works. The browser caches results per identical text+to to avoid duplicate requests.")) + "</li>" +
    "<li>" + escapeHtml(L("译文以纯文本插入并保留换行，不执行 HTML；接口或网络失败只在翻译区域提示并可重试，不会插入错误页 HTML，也不影响原文。", "Translations are inserted as plain text with newlines preserved and never execute HTML. API or network failures only show a retryable message in the translation area; error-page HTML is never inserted and the original text is unaffected.")) + "</li>" +
    "</ul>" +
    '<p class="docs-note">' +
    escapeHtml(L("限制：仅翻译文本（图片、视频、外链卡不翻译）；仅支持上述 8 种目标语言（不支持 zh-CHT）；机器翻译仅供参考；Worker 可能缓存相同文本的翻译结果以减少上游请求；超过 20000 字符的正文自动翻译会失败并显示重试。", "Limitations: text only (images, video and link cards are not translated); only the 8 target languages above (no zh-CHT); machine translation is for reference only; the Worker may cache translations of identical text to reduce upstream requests; post text longer than 20000 characters fails auto-translation with a retry option.")) +
    "</p>";

  const body =
    '<div class="page-top"><a class="back-link" href="/">' + icon("arrowLeft") + escapeHtml(t(lang, "nav.home")) + "</a></div>" +
    '<div class="card card--pad">' +
    '<h1 style="margin:0;font-size:22px;letter-spacing:-.02em">Facebook Proxy API</h1>' +
    '<p class="docs-hero">' +
    L(
      "Facebook 只读代理的 HTTP 接口文档：支持帖子、主页时间线、搜索与媒体代理，统一 JSON 信封，中英界面与深浅色。",
      "HTTP API reference for the read-only Facebook proxy: posts, profile timelines, search and media proxying, with a uniform JSON envelope, bilingual UI and light/dark themes."
    ) +
    "</p>" +
    "</div>" +
    section(L("概览与认证", "Overview & authentication"), overviewHtml) +
    section(L("快速开始", "Quick start"), quickHtml) +
    section(L("帖子 / Posts", "Posts"), postHtml) +
    section(L("主页 / Profiles", "Profiles"), profileHtml) +
    section(L("搜索 / Search", "Search"), searchHtml) +
    section(L("翻页（Pagination）", "Pagination"), paginationHtml) +
    section(L("翻译 / Translation", "Translation"), translateHtml) +
    section(L("媒体 / Media", "Media"), mediaHtml) +
    section(L("错误响应", "Errors"), errorsHtml) +
    section(L("设置、缓存与限制", "Settings, caching & limits"), settingsHtml);

  return renderLayout({
    title: t(lang, "nav.docs"),
    description: L(
      "Facebook Proxy API 文档：端点、参数、响应结构、错误码与媒体代理说明。",
      "Facebook Proxy API reference: endpoints, parameters, response structures, error codes and media proxy."
    ),
    nav: "docs",
    path: "/docs",
    lang: lang,
    body: body,
  });
}
