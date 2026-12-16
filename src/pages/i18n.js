/**
 * src/pages/i18n.js
 * 页面层文案字典与语言归一化（zh / en）。纯 ESM，无依赖。
 * 键值格式：[中文, English]。
 */

export const UI_LANGS = ["zh", "en"];

/** 把任意输入归一为 "zh" 或 "en"（缺省 / 未知 -> "zh"）。 */
export function normalizeUiLang(value) {
  const s = String(value === null || value === undefined ? "" : value).trim().toLowerCase();
  return s === "en" || s.startsWith("en-") || s.startsWith("en_") ? "en" : "zh";
}

const MESSAGES = {
  "site.tagline": ["Facebook 只读代理", "Read-only Facebook proxy"],

  // 布局 / 顶栏 / 页脚
  "layout.skip": ["跳到主要内容", "Skip to main content"],
  "layout.navAria": ["主导航", "Main navigation"],
  "layout.langAria": ["切换语言", "Switch language"],
  "layout.searchAria": ["站内搜索", "Site search"],
  "layout.footerNote": ["只读 Facebook 代理 · 仅供个人学习与浏览", "Read-only Facebook proxy · for personal browsing"],
  "nav.home": ["首页", "Home"],
  "nav.search": ["搜索", "Search"],
  "nav.docs": ["API 文档", "API Docs"],
  "nav.status": ["状态", "Status"],
  "header.searchPlaceholder": ["搜索帖子、主页…", "Search posts, pages…"],
  "header.searchLabel": ["搜索 Facebook", "Search Facebook"],
  "header.searchSubmit": ["搜索", "Search"],
  "lang.zh": ["中文", "中文"],
  "lang.en": ["English", "English"],

  // 通用
  "common.unknownUser": ["Facebook 用户", "Facebook user"],
  "common.loadMore": ["加载更多", "Load more"],
  "common.loading": ["加载中…", "Loading…"],
  "common.loadFailed": ["加载失败，请重试", "Failed to load. Please try again."],

  // 翻译（搜狗）
  "translate.target": ["翻译为", "Translate to"],
  "translate.langAria": ["翻译目标语言", "Translation target language"],
  "translate.provider": ["搜狗翻译", "Sogou Translate"],
  "translate.button": ["翻译", "Translate"],
  "translate.loading": ["翻译中…", "Translating…"],
  "translate.hide": ["隐藏译文", "Hide translation"],
  "translate.show": ["显示译文", "Show translation"],
  "translate.retry": ["重试", "Retry"],
  "translate.failed": ["翻译失败，请重试", "Translation failed. Please try again."],
  "translate.skipped": ["检测到中文原文，未自动翻译", "Chinese text detected; auto-translation skipped"],
  "translate.same": ["原文已是目标语言", "Original is already in the target language"],
  "common.expand": ["展开全文", "Show more"],
  "common.collapse": ["收起", "Show less"],
  "common.back": ["返回", "Back"],

  // 首页
  "home.eyebrow": ["只读 · 无需登录 Facebook", "Read-only · no Facebook login"],
  "home.title": ["把 Facebook 链接粘贴到这里，干净地阅读", "Paste a Facebook link and read it cleanly"],
  "home.lead": ["支持公开帖子、主页时间线、搜索与媒体代理。界面简洁，支持中英文与深浅色，所有内容均以只读方式获取。", "Open public posts, page timelines, search and proxied media in a clean reader with Chinese/English UI and light or dark theme. Everything is read-only."],
  "home.searchHeading": ["搜索 Facebook", "Search Facebook"],
  "home.searchHint": ["输入关键词搜索帖子、用户、主页、群组与视频。", "Search posts, people, pages, groups and videos by keyword."],
  "home.linkHeading": ["打开帖子或分享链接", "Open a post or share link"],
  "home.linkLabel": ["Facebook 链接", "Facebook URL"],
  "home.linkPlaceholder": ["https://www.facebook.com/…/posts/…", "https://www.facebook.com/…/posts/…"],
  "home.linkButton": ["打开帖子", "Open post"],
  "home.linkHint": ["可直接粘贴帖子链接、分享链接或视频链接；提交后由服务器解析并渲染。", "Paste a post, share or video link. The server resolves and renders it."],
  "home.fallbackHeading": ["直接在地址栏打开", "Open directly in the address bar"],
  "home.fallbackText": ["也可以手动拼接地址访问：", "You can also construct the address yourself:"],
  "home.fallbackPost": ["帖子：/post?url=<已编码的 Facebook 链接>", "Post: /post?url=<URL-encoded Facebook link>"],
  "home.fallbackShare": ["分享短码：/p/<code>", "Share code: /p/<code>"],
  "home.fallbackProfile": ["主页：/u/<handle>", "Profile: /u/<handle>"],
  "home.fallbackSearch": ["搜索：/search?q=<关键词>&tab=top", "Search: /search?q=<keyword>&tab=top"],
  "home.cookieMissingTitle": ["尚未配置 FB Cookie", "FB Cookie not configured"],
  "home.cookieMissingText": ["浏览帖子、主页和搜索需要有效的 Facebook Cookie。请在本地 .dev.vars 或线上 Worker secret 中配置 FB_COOKIE 后重试（详见 API 文档）。", "Posts, profiles and search need a valid Facebook Cookie. Configure FB_COOKIE in local .dev.vars or as a Worker secret, then try again (see API Docs)."],
  "home.featuresHeading": ["可以做什么", "What you can do"],
  "home.feature1.title": ["阅读帖子", "Read posts"],
  "home.feature1.desc": ["正文、多图网格与灯箱、视频、评论、引用帖和外链卡片。", "Text, photo grid with lightbox, video, comments, shared posts and link cards."],
  "home.feature2.title": ["浏览主页", "Browse profiles"],
  "home.feature2.desc": ["封面、头像、简介、关注信息与时间线帖子。", "Cover, avatar, bio, follower info and timeline posts."],
  "home.feature3.title": ["搜索内容", "Search"],
  "home.feature3.desc": ["综合、帖子、用户、主页、群组与视频标签页。", "Top, posts, people, pages, groups and videos tabs."],
  "home.docsLink": ["查看 API 文档", "View API Docs"],

  // 搜索
  "search.title": ["搜索", "Search"],
  "search.titleQuery": ["搜索：{query}", "Search: {query}"],
  "search.label": ["搜索关键词", "Search keyword"],
  "search.placeholder": ["搜索 Facebook 帖子、主页或视频", "Search Facebook posts, pages or videos"],
  "search.button": ["搜索", "Search"],
  "search.tabsAria": ["搜索结果分类", "Search result tabs"],
  "search.tab.top": ["综合", "Top"],
  "search.tab.posts": ["帖子", "Posts"],
  "search.tab.people": ["用户", "People"],
  "search.tab.pages": ["主页", "Pages"],
  "search.tab.groups": ["群组", "Groups"],
  "search.tab.videos": ["视频", "Videos"],
  "search.meta": ["“{query}” · {tab} · {count} 条结果", "“{query}” · {tab} · {count} results"],
  "search.metaNoCount": ["“{query}” · {tab}", "“{query}” · {tab}"],
  "search.emptyTitle": ["输入关键词开始搜索", "Enter a keyword to search"],
  "search.emptyHint": ["可搜索公开帖子、用户、主页、群组与视频。搜索功能需要有效的 FB Cookie。", "Search public posts, people, pages, groups and videos. Search requires a valid FB Cookie."],
  "search.noneTitle": ["没有找到结果", "No results found"],
  "search.noneHint": ["试试更换关键词，或切换到其他分类。", "Try a different keyword or another tab."],
  "search.peopleHeading": ["用户、主页与群组", "People, Pages & Groups"],
  "search.postsHeading": ["帖子与视频", "Posts & Videos"],
  "search.kind.user": ["用户", "Person"],
  "search.kind.page": ["主页", "Page"],
  "search.kind.group": ["群组", "Group"],
  "search.authTitle": ["搜索需要有效的 FB Cookie", "Search requires a valid FB Cookie"],
  "search.authText": ["未检测到可用的 FB Cookie，或 Cookie 已失效。请配置 FB_COOKIE 后重试；帖子直链仍可尝试直接打开。", "No usable FB Cookie was detected, or it has expired. Configure FB_COOKIE and try again; direct post links may still work."],
  "search.loadMore": ["加载更多", "Load more"],

  // 帖子
  "post.backHome": ["返回首页", "Back to home"],
  "post.heading": ["{name} 的帖子", "Post by {name}"],
  "post.group": ["群组", "Group"],
  "post.openOriginal": ["在 Facebook 查看原帖", "View original on Facebook"],
  "post.originalUrl": ["原始链接", "Original URL"],
  "post.statsAria": ["互动数据", "Engagement"],
  "post.stat.reactions": ["回应", "Reactions"],
  "post.stat.comments": ["评论", "Comments"],
  "post.stat.shares": ["分享", "Shares"],
  "post.reactionsHeading": ["回应分布", "Reaction breakdown"],
  "post.likes": ["赞", "Like"],
  "post.commentLikeAria": ["{count} 个赞", "{count} likes"],
  "post.commentsHeading": ["评论", "Comments"],
  "post.commentsSummary": ["共 {count} 条评论", "{count} comments"],
  "post.commentsEmptyTitle": ["没有评论", "No comments"],
  "post.commentsEmptyText": ["该帖子暂时没有可显示的评论。", "There are no comments to show for this post."],
  "post.commentsMore": ["加载更多评论", "Load more comments"],
  "post.sharedHeading": ["引用的帖子", "Shared post"],
  "post.sharedLabel": ["转发内容", "Shared post"],
  "post.mediaPhotoAlt": ["图片 {index}", "Photo {index}"],
  "post.mediaVideo": ["视频", "Video"],
  "post.videoUnavailable": ["视频源暂不可用", "Video source unavailable"],
  "post.videoFallback": ["您的浏览器不支持视频播放。", "Your browser does not support video playback."],
  "post.viewPhoto": ["查看大图", "View full size"],
  "post.morePhotos": ["+{count}", "+{count}"],
  "post.linkAria": ["外部链接", "External link"],
  "post.noText": ["（无文字内容）", "(No text)"],
  "post.moreLink": ["查看帖子", "View post"],
  "post.openPostAria": ["打开帖子：{snippet}", "Open post: {snippet}"],
  "post.commentReply": ["回复", "Reply"],
  "post.photoCount": ["{count} 张图片", "{count} photos"],

  // 灯箱
  "lightbox.label": ["图片查看器", "Image viewer"],
  "lightbox.close": ["关闭", "Close"],
  "lightbox.prev": ["上一张", "Previous photo"],
  "lightbox.next": ["下一张", "Next photo"],
  "lightbox.counter": ["{index} / {total}", "{index} / {total}"],

  // 主页
  "profile.unknownName": ["Facebook 主页", "Facebook profile"],
  "profile.verified": ["已验证", "Verified"],
  "profile.followers": ["粉丝", "followers"],
  "profile.following": ["关注", "following"],
  "profile.original": ["在 Facebook 查看主页", "View original page on Facebook"],
  "profile.timeline": ["时间线", "Timeline"],
  "profile.postsOnPage": ["本页 {count} 篇", "{count} on this page"],
  "profile.noPostsTitle": ["暂无帖子", "No posts"],
  "profile.noPostsText": ["该主页的时间线没有可读取的公开帖子。", "No public posts could be read from this timeline."],
  "profile.photos": ["相册", "Photos"],
  "profile.coverAlt": ["封面图", "Cover photo"],
  "profile.backHome": ["返回首页", "Back to home"],

  // 错误页
  "error.title.400": ["请求无效", "Bad request"],
  "error.title.401": ["需要登录", "Authentication required"],
  "error.title.403": ["无权访问", "Forbidden"],
  "error.title.404": ["页面不存在", "Page not found"],
  "error.title.405": ["方法不允许", "Method not allowed"],
  "error.title.429": ["请求过于频繁", "Too many requests"],
  "error.title.500": ["服务器错误", "Server error"],
  "error.title.502": ["上游错误", "Upstream error"],
  "error.title.503": ["服务暂不可用", "Service unavailable"],
  "error.title.504": ["上游超时", "Upstream timeout"],
  "error.generic": ["出错了", "Something went wrong"],
  "error.fallback": ["请求未能完成，请稍后重试。", "The request could not be completed. Please try again."],
  "error.home": ["返回首页", "Back to home"],
  "error.retry": ["重试", "Retry"],
  "error.search": ["去搜索", "Search"],
  "error.code": ["错误", "Error"],
  "error.authTitle": ["如何配置 FB_COOKIE", "How to configure FB_COOKIE"],
  "error.authText": ["该功能需要有效的 Facebook Cookie。请将浏览器 Cookie 整串写入 Worker secret：", "This feature requires a valid Facebook Cookie. Store the full browser cookie string as a Worker secret:"],
  "error.authLocal": ["本地开发时写入 .dev.vars：", "For local development, put it in .dev.vars:"],
  "error.authNote": ["切勿把 Cookie 提交到仓库或分享给他人。配置完成后刷新本页。", "Never commit cookies to a repository or share them. Reload this page after configuring."],
  "error.missingPost": ["帖子不存在、不可见或无法解析。", "This post does not exist, is not visible, or could not be parsed."],
  "error.missingProfile": ["主页不存在、不可见或无法解析。", "This profile does not exist, is not visible, or could not be parsed."],
};

/**
 * 取当前语言的文案并替换 {name} 占位符。
 * 未知 key 回退为 key 本身；缺失变量替换为空串。
 */
export function t(lang, key, vars) {
  const entry = MESSAGES[key];
  if (!entry) return String(key);
  const idx = normalizeUiLang(lang) === "en" ? 1 : 0;
  let text = entry[idx] || entry[0] || String(key);
  if (vars && typeof vars === "object") {
    text = text.replace(/\{(\w+)\}/g, function (match, name) {
      const value = vars[name];
      return value === null || value === undefined ? "" : String(value);
    });
  }
  return text;
}

/** 是否存在某个文案 key（调试/测试用）。 */
export function hasMessage(key) {
  return Object.prototype.hasOwnProperty.call(MESSAGES, key);
}
