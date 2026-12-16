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
    "所有上游请求使用 Worker 环境变量 FB_COOKIE（浏览器 Cookie 整串）。Cookie 不会出现在任何页面、JSON 响应或日志中。缺失或失效时，需要登录的请求返回 401 AUTH_REQUIRED。",
    "Upstream requests use the Worker environment variable FB_COOKIE (the full browser cookie string). The cookie never appears in any page, JSON response or log. When it is missing or expired, authenticated requests return 401 AUTH_REQUIRED."
  );

  /* ---------- 概览 ---------- */
  const htmlRoutes = [
    ["GET /", L("首页：搜索与粘贴链接直达（HTML）", "Home: search and open by link (HTML)")],
    ["GET /post?url=", L("帖子详情页（SSR：多图/视频/评论/引用帖/外链卡）", "Post detail page (SSR: photos/video/comments/shared post/link card)")],
    ["GET /p/<code>", L("分享短码对应的帖子页", "Post page for a share code")],
    ["GET /u/<handle>", L("主页头部、相册与初始时间线", "Profile header, photos and initial timeline")],
    ["GET /search?q=&tab=", L("搜索结果页；tab 取 top / posts / people / pages / groups / videos", "Search results; tab is top / posts / people / pages / groups / videos")],
    ["GET /docs", L("本文档", "This documentation")],
    ["GET /settings?lang=zh|en&back=/…", L("写入语言 Cookie fbp_lang 后 302 回到站内 back", "Set the fbp_lang cookie and 302 back to a site-relative path")],
  ];
  const dataRoutes = [
    ["GET /api/post?url=", L("帖子 JSON（data 为 Post）", "Post JSON (data is a Post)")],
    ["GET /api/p/<code>", L("分享短码帖子 JSON（data 为 Post）", "Share-code post JSON (data is a Post)")],
    ["GET /api/profile/<handle>", L("主页 JSON（data 为 Profile）", "Profile JSON (data is a Profile)")],
    ["GET /api/search?q=&tab=", L("搜索 JSON（data 为 SearchPage）", "Search JSON (data is a SearchPage)")],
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
    "    ]",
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
    codeBlock(
      "curl '" + base + "/api/profile/Genshinimpact'\n" +
      "curl '" + base + "/api/profile/id%3A61597466106311'\n" +
      "curl '" + base + "/api/profile/groups%2Fgenshinimpactofficial'"
    ) +
    "<h3>" + L("响应示例", "Response example") + "</h3>" +
    codeBlock(profileSample) +
    "<h3>" + L("Profile 字段", "Profile fields") + "</h3>" +
    fieldTable(lang, profileFields) +
    '<p class="docs-note">' +
    L("示例中 posts 仅列出部分字段；实际每项都包含完整的 Post 字段。HTML 页面为 /u/<handle>。",
      "The sample lists only some post fields; each real item contains the full Post structure. The HTML page is /u/<handle>.") +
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
    '    "cursor": null',
    "  }",
    "}",
  ].join("\n");
  const searchPageFields = [
    ["query", "string", L("搜索关键词。", "Search keyword.")],
    ["tab", "string", L("当前分类：top / posts / people / pages / groups / videos。", "Active tab: top / posts / people / pages / groups / videos.")],
    ["posts", "Post[]", L("帖子或视频结果，结构同 Post。", "Post or video results; same structure as Post.")],
    ["profiles", "SearchProfile[]", L("用户、主页或群组结果。", "People, Page or Group results.")],
    ["cursor", "string|null", L("下一页游标；无更多结果或后端不支持翻页时为 null。", "Cursor for the next page; null when there are no more results or pagination is unavailable.")],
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
      { name: "cursor", desc: L("上一页返回的 cursor；后端不支持翻页时忽略该参数，cursor 始终为 null。", "Cursor returned by the previous page; ignored when pagination is unavailable, in which case cursor is always null.") },
    ], lang) +
    codeBlock(
      "curl '" + base + "/api/search?q=%E5%8E%9F%E7%A5%9E&tab=top'\n" +
      "curl '" + base + "/api/search?q=Genshin&tab=pages&cursor=..." + "'"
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
    L(
      "所有图片、视频封面与视频流都经站内 /media/<base64url> 代理，浏览器不会直接访问 Facebook CDN。base64url 为原始 https 地址的 URL-safe Base64 编码（去掉末尾 =）。",
      "All images, video posters and video streams are proxied via /media/<base64url>; the browser never talks to Facebook CDN directly. base64url is the URL-safe Base64 (padding removed) of the original https URL."
    ) +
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
    ["400", "BAD_REQUEST", L("参数缺失或无效（非 Facebook 链接、无效 handle、不在白名单的媒体地址等）。", "Missing or invalid parameter (non-Facebook link, invalid handle, non-whitelisted media URL, etc.).")],
    ["401", "AUTH_REQUIRED", L("FB_COOKIE 缺失或已失效（authRequired 为 true）。配置后重试。", "FB_COOKIE is missing or expired (authRequired is true). Configure it and retry.")],
    ["404", "NOT_FOUND", L("帖子、主页或分享短码不存在、不可见或无法解析。", "Post, profile or share code does not exist, is not visible, or could not be parsed.")],
    ["405", "METHOD_NOT_ALLOWED", L("该路径不支持此 HTTP 方法（页面与 /api 仅支持 GET，/api 额外支持 OPTIONS）。", "HTTP method not supported (pages and /api use GET; /api also allows OPTIONS).")],
    ["429", "RATE_LIMITED", L("请求 Facebook 过于频繁，请稍后重试。", "Too many requests to Facebook; retry later.")],
    ["502", "UPSTREAM_ERROR", L("上游返回异常或页面无法解析。", "Upstream returned an unexpected response or the page could not be parsed.")],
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
