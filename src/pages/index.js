/**
 * src/pages/index.js
 * 页面层汇总入口：首页 / 帖子详情 / 主页 / 搜索 / 错误页（+ docs 重导出）。
 * 全部服务端渲染，返回完整 HTML 字符串；无构建、无外部资源、无客户端框架。
 *
 * 约定：
 *   opts = { lang: 'zh'|'en', hasCookie: boolean, path: string }（都可缺省）
 *   默认 { lang: 'zh', hasCookie: false, path: '/' }；另支持 opts.origin（docs 示例域名）与 opts.authRequired。
 *   所有页面文案走 i18n.js；Facebook 内容（正文/昵称/简介/评论）保持原样，不翻译。
 */

import {
  escapeAttr,
  escapeHtml,
  icon,
  normalizeOpts,
  normalizeSearchTab,
  renderLayout,
  SEARCH_TABS,
  safeExternalUrl,
  safeImageUrl,
  safeInternalHref,
  searchHref,
  verifiedBadge,
} from "./layout.js";
import { t } from "./i18n.js";
import {
  asObject,
  firstText,
  linkify,
  postHasGallery,
  renderAvatar,
  renderCommentsSection,
  renderPostCard,
  renderPostDetailCard,
} from "./post.js";
import { renderInteractiveScript } from "./client.js";
import { renderDocsPage } from "./docs.js";

export { renderDocsPage, renderLayout };
export { renderPostCard, renderPostDetailCard, renderCommentsSection, postHasGallery, linkify } from "./post.js";

/* ============================== 内部工具 ============================== */
function rawText(value) {
  return value === null || value === undefined ? "" : String(value);
}

function firstChar(text) {
  const chars = Array.from(String(text || ""));
  return chars.length ? chars[0] : "?";
}

function snippet(text, maxLength) {
  const limit = maxLength || 120;
  const clean = rawText(text).replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > limit ? clean.slice(0, limit) + "…" : clean;
}

/** 给搜索图标加上 .search-icon 类（复用 layout 内联 SVG）。 */
function searchIconSvg() {
  return icon("search").replace("<svg ", '<svg class="search-icon" ');
}

function backLink(href, label) {
  return (
    '<div class="page-top"><a class="back-link" href="' + escapeAttr(href) + '">' +
    icon("arrowLeft") + escapeHtml(label) + "</a></div>"
  );
}

function renderEmpty(title, text) {
  return (
    '<div class="empty"><p class="empty-title">' + escapeHtml(title) +
    '</p><p class="empty-text">' + escapeHtml(text) + "</p></div>"
  );
}

/** 提示条：tone 为 "warning" | "info"；title/text 纯文本自动转义；extraHtml 为可信 HTML。 */
function renderNotice(tone, title, text, extraHtml) {
  const kind = tone === "info" ? "info" : "warning";
  return (
    '<div class="notice notice--' + kind + '" role="status">' +
    '<span class="notice-icon">' + icon(kind === "info" ? "info" : "warning") + "</span>" +
    '<div class="notice-body"><p><strong>' + escapeHtml(title) + "</strong></p>" +
    "<p>" + escapeHtml(text) + "</p>" + (extraHtml || "") + "</div></div>"
  );
}

/* ============================== 首页 ============================== */
/**
 * 首页：搜索框 + 粘贴 Facebook 链接直达 + Cookie 状态提示 + 功能说明 + 地址栏兜底。
 * @param {{lang?: 'zh'|'en', hasCookie?: boolean, path?: string}} [options]
 */
export function renderHomePage(options = {}) {
  const o = normalizeOpts(options);
  const lang = o.lang;
  const path = o.path || "/";
  const cookieNotice = o.hasCookie
    ? ""
    : renderNotice(
        "warning",
        t(lang, "home.cookieMissingTitle"),
        t(lang, "home.cookieMissingText"),
        '<p><a href="/docs">' + escapeHtml(t(lang, "home.docsLink")) + "</a></p>"
      );

  const points = [
    { iconName: "like", title: t(lang, "home.feature1.title"), desc: t(lang, "home.feature1.desc") },
    { iconName: "users", title: t(lang, "home.feature2.title"), desc: t(lang, "home.feature2.desc") },
    { iconName: "search", title: t(lang, "home.feature3.title"), desc: t(lang, "home.feature3.desc") },
  ].map(function (p) {
    return (
      '<li class="home-point"><span class="home-point-icon">' + icon(p.iconName) + "</span>" +
      "<span><b>" + escapeHtml(p.title) + "</b>" + escapeHtml(p.desc) + "</span></li>"
    );
  }).join("");

  const body =
    '<div class="home">' +
    '<section class="hero">' +
    '<p class="hero-eyebrow">' + icon("photo") + escapeHtml(t(lang, "home.eyebrow")) + "</p>" +
    "<h1>" + escapeHtml(t(lang, "home.title")) + "</h1>" +
    '<p class="hero-lead">' + escapeHtml(t(lang, "home.lead")) + "</p>" +
    '<div class="hero-search">' +
    '<form class="search-form" action="/search" method="get" role="search">' +
    searchIconSvg() +
    '<label class="sr-only" for="home-q">' + escapeHtml(t(lang, "search.label")) + "</label>" +
    '<input class="input" id="home-q" name="q" type="search" placeholder="' + escapeAttr(t(lang, "search.placeholder")) +
    '" autocomplete="off" spellcheck="false" required>' +
    '<input type="hidden" name="tab" value="top">' +
    '<button class="btn btn-primary" type="submit">' + escapeHtml(t(lang, "search.button")) + "</button>" +
    "</form>" +
    '<p class="field-hint">' + escapeHtml(t(lang, "home.searchHint")) + "</p>" +
    "</div>" +
    "</section>" +
    cookieNotice +
    '<section class="home-card" aria-labelledby="home-open">' +
    '<h2 class="section-head section-head--flush" id="home-open">' + escapeHtml(t(lang, "home.linkHeading")) + "</h2>" +
    '<form action="/post" method="get">' +
    '<label class="field-label" for="home-url">' + escapeHtml(t(lang, "home.linkLabel")) + "</label>" +
    '<div class="form-row">' +
    '<input class="input" id="home-url" name="url" type="text" inputmode="url" placeholder="' +
    escapeAttr(t(lang, "home.linkPlaceholder")) + '" autocomplete="off" spellcheck="false" required>' +
    '<button class="btn btn-primary" type="submit">' + escapeHtml(t(lang, "home.linkButton")) + "</button>" +
    "</div>" +
    '<p class="field-hint">' + escapeHtml(t(lang, "home.linkHint")) + "</p>" +
    "</form>" +
    "</section>" +
    '<section class="home-card" aria-labelledby="home-features">' +
    '<h2 class="section-head section-head--flush" id="home-features">' + escapeHtml(t(lang, "home.featuresHeading")) + "</h2>" +
    '<ul class="home-points">' + points + "</ul>" +
    "</section>" +
    '<section class="home-card" aria-labelledby="home-fallback">' +
    '<h2 class="section-head section-head--flush" id="home-fallback">' + escapeHtml(t(lang, "home.fallbackHeading")) + "</h2>" +
    '<p class="section-desc" style="margin:0">' + escapeHtml(t(lang, "home.fallbackText")) + "</p>" +
    '<div class="fallback-code">' +
    "<code>" + escapeHtml(t(lang, "home.fallbackPost")) + "</code>" +
    "<code>" + escapeHtml(t(lang, "home.fallbackShare")) + "</code>" +
    "<code>" + escapeHtml(t(lang, "home.fallbackProfile")) + "</code>" +
    "<code>" + escapeHtml(t(lang, "home.fallbackSearch")) + "</code>" +
    "</div>" +
    "</section>" +
    '<p><a class="home-docs-link" href="/docs">' + escapeHtml(t(lang, "home.docsLink")) + icon("arrowRight") + "</a></p>" +
    "</div>";

  return renderLayout({
    title: "",
    nav: "home",
    path: path,
    lang: lang,
    body: body,
  });
}

/* ============================== 帖子详情页 ============================== */
/**
 * 帖子详情页。post 为 CONTRACT 的 Post（缺失时渲染 404 错误页）。
 * @param {object} post
 * @param {{lang?: 'zh'|'en', hasCookie?: boolean, path?: string}} [options]
 */
export function renderPostPage(post, options = {}) {
  const o = normalizeOpts(options);
  const lang = o.lang;
  const p = post && typeof post === "object" ? post : null;
  if (!p) {
    const opts = Object.assign({}, options && typeof options === "object" ? options : {}, { lang: lang });
    return renderErrorPage(404, t(lang, "error.missingPost"), "", opts);
  }
  const author = asObject(p.author);
  const authorName = firstText(author.name, t(lang, "common.unknownUser"));
  const fallbackPath = safeInternalHref(firstText(p.href)) || "/";
  const path = o.path || fallbackPath;
  const description = snippet(p.text) || t(lang, "post.heading", { name: authorName });
  const hasGallery = postHasGallery(p);

  const body =
    backLink("/", t(lang, "post.backHome")) +
    '<h1 class="sr-only">' + escapeHtml(t(lang, "post.heading", { name: authorName })) + "</h1>" +
    renderPostDetailCard(p, { lang: lang }) +
    renderCommentsSection(p.comments, p.stats, lang);

  return renderLayout({
    title: t(lang, "post.heading", { name: authorName }),
    description: description,
    nav: "",
    path: path,
    lang: lang,
    body: body,
    lightbox: hasGallery,
    scripts: renderInteractiveScript(lang),
  });
}

/* ============================== 主页页 ============================== */
function renderMetricItem(text, labelKey, lang) {
  const value = firstText(text);
  if (!value) return "";
  // 纯数字（可带 K/M/B/万/亿 与千分位）时补充本地化标签；Facebook 给出的完整文案原样展示。
  const numericLike = /^[\d.,]+\s*(?:[KkMmBb万億亿])?$/.test(value);
  const inner = numericLike
    ? "<b>" + escapeHtml(value) + "</b> " + escapeHtml(t(lang, labelKey))
    : escapeHtml(value);
  return "<li>" + icon("users") + inner + "</li>";
}

/**
 * 主页页：封面、头像、名字、简介、关注/粉丝文本、分类、原始链接、相册与时间线。
 * @param {object} profile CONTRACT 的 Profile
 * @param {{lang?: 'zh'|'en', hasCookie?: boolean, path?: string}} [options]
 */
export function renderProfilePage(profile, options = {}) {
  const o = normalizeOpts(options);
  const lang = o.lang;
  const data = profile && typeof profile === "object" ? profile : null;
  if (!data) {
    const opts = Object.assign({}, options && typeof options === "object" ? options : {}, { lang: lang });
    return renderErrorPage(404, t(lang, "error.missingProfile"), "", opts);
  }
  const user = asObject(data.user);
  const name = firstText(user.name, t(lang, "profile.unknownName"));
  const userHref = safeInternalHref(firstText(user.href));
  const path = o.path || userHref || "/";
  const posts = (Array.isArray(data.posts) ? data.posts : []).filter(function (p) {
    return p && typeof p === "object";
  });
  const photos = (Array.isArray(data.photos) ? data.photos : []).filter(function (ph) {
    return ph && typeof ph === "object" && safeImageUrl(firstText(ph.src));
  });

  const avatarSrc = safeImageUrl(firstText(user.avatar));
  const coverSrc = safeImageUrl(firstText(user.cover));
  const verified = user.verified ? verifiedBadge(lang) : "";
  const bio = rawText(user.bio).trim();
  const category = firstText(user.category);
  const handle = firstText(user.handle);
  const handleDisplay = handle && handle.indexOf("id:") !== 0 && handle.indexOf("groups/") !== 0 ? "@" + handle : "";
  const metaBits = [];
  if (category) metaBits.push(category);
  if (handleDisplay) metaBits.push(handleDisplay);
  const metaLine = metaBits.length
    ? '<p class="profile-category">' + escapeHtml(metaBits.join(" · ")) + "</p>"
    : "";
  const originalUrl = safeExternalUrl(firstText(user.url));

  const coverHtml = coverSrc
    ? '<div class="profile-cover"><img src="' + escapeAttr(coverSrc) + '" alt="' + escapeAttr(t(lang, "profile.coverAlt")) + '" loading="eager" decoding="async"></div>'
    : '<div class="profile-cover" role="img" aria-label="' + escapeAttr(t(lang, "profile.coverAlt")) + '"></div>';
  const avatarHtml = avatarSrc
    ? '<img class="profile-avatar" src="' + escapeAttr(avatarSrc) + '" alt="" width="88" height="88" loading="eager" decoding="async">'
    : '<span class="avatar avatar--xl avatar-fallback profile-avatar" aria-hidden="true">' + escapeHtml(firstChar(name)) + "</span>";
  const originalHtml = originalUrl
    ? '<a class="profile-original" href="' + escapeAttr(originalUrl) + '" target="_blank" rel="noopener noreferrer nofollow" aria-label="' +
      escapeAttr(t(lang, "profile.original")) + '">' + icon("external") + "<span>" + escapeHtml(t(lang, "profile.original")) + "</span></a>"
    : "";
  const statsHtmlItems = [
    renderMetricItem(user.followersText, "profile.followers", lang),
    renderMetricItem(user.followingText, "profile.following", lang),
  ].filter(Boolean).join("");
  const statsHtml = statsHtmlItems ? '<ul class="profile-stats">' + statsHtmlItems + "</ul>" : "";
  const bioHtml = bio ? '<p class="profile-bio">' + linkify(bio, lang) + "</p>" : "";

  const headerHtml =
    '<section class="profile" aria-labelledby="profile-name">' + coverHtml +
    '<div class="profile-body">' +
    '<div class="profile-avatar-row">' + avatarHtml + originalHtml + "</div>" +
    '<h1 class="profile-name" id="profile-name">' + escapeHtml(name) + verified + "</h1>" +
    metaLine + bioHtml + statsHtml +
    "</div></section>";

  const photoItemsHtml = photos.slice(0, 24).map(function (ph, i) {
    const src = safeImageUrl(firstText(ph.src));
    const alt = firstText(ph.alt) || t(lang, "post.mediaPhotoAlt", { index: i + 1 });
    const w = Number(ph.width) > 0 ? ' width="' + Math.round(Number(ph.width)) + '"' : "";
    const h = Number(ph.height) > 0 ? ' height="' + Math.round(Number(ph.height)) + '"' : "";
    return (
      '<a href="' + escapeAttr(src) + '" target="_blank" rel="noopener" data-lightbox data-full="' + escapeAttr(src) +
      '" data-alt="' + escapeAttr(alt) + '" aria-label="' + escapeAttr(t(lang, "post.viewPhoto") + ": " + alt) + '">' +
      '<img src="' + escapeAttr(src) + '" alt="' + escapeAttr(alt) + '"' + w + h + ' loading="lazy" decoding="async"></a>'
    );
  }).join("");
  const photosHtml = photoItemsHtml
    ? '<section aria-labelledby="profile-photos-heading">' +
      '<h2 class="section-head" id="profile-photos-heading">' + escapeHtml(t(lang, "profile.photos")) +
      '<span class="section-count">' + escapeHtml(String(photos.length)) + "</span></h2>" +
      '<div class="card"><div class="photo-grid" data-gallery="profile-photos">' + photoItemsHtml + "</div></div></section>"
    : "";

  const timelineInner = posts.length
    ? posts.map(function (p, i) {
        return renderPostCard(p, { lang: lang, galleryPrefix: "timeline-" + i, index: i });
      }).join("")
    : renderEmpty(t(lang, "profile.noPostsTitle"), t(lang, "profile.noPostsText"));
  const timelineCount = posts.length
    ? '<span class="section-count">' + escapeHtml(t(lang, "profile.postsOnPage", { count: posts.length })) + "</span>"
    : "";
  const timelineHtml =
    '<section aria-labelledby="profile-timeline-heading">' +
    '<h2 class="section-head" id="profile-timeline-heading">' + escapeHtml(t(lang, "profile.timeline")) + timelineCount + "</h2>" +
    '<div class="card">' + timelineInner + "</div></section>";

  const hasGallery = photos.length > 0 || posts.some(postHasGallery);
  const description = snippet(bio, 140) || category || t(lang, "site.tagline");

  return renderLayout({
    title: name,
    description: description,
    nav: "",
    path: path,
    lang: lang,
    body: backLink("/", t(lang, "profile.backHome")) + headerHtml + photosHtml + timelineHtml,
    lightbox: hasGallery,
    scripts: posts.length || hasGallery ? renderInteractiveScript(lang) : "",
  });
}

/* ============================== 搜索页 ============================== */
function renderSearchProfile(profile, lang) {
  const p = profile && typeof profile === "object" ? profile : null;
  if (!p) return "";
  const name = firstText(p.name, t(lang, "common.unknownUser"));
  const href = safeInternalHref(firstText(p.href));
  const kindRaw = String(p.kind === null || p.kind === undefined ? "" : p.kind).toLowerCase();
  const kind = kindRaw === "page" || kindRaw === "group" ? kindRaw : "user";
  const kindLabel = t(lang, "search.kind." + kind);
  const subtitle = firstText(p.subtitle);
  const avatar = renderAvatar(asObject(p), "");
  const inner =
    avatar +
    '<div class="person-main"><div class="person-name">' + escapeHtml(name) +
    '<span class="kind-badge">' + escapeHtml(kindLabel) + "</span></div>" +
    (subtitle ? '<div class="person-sub">' + escapeHtml(subtitle) + "</div>" : "") +
    "</div>";
  if (href) {
    return '<li class="person"><a class="person-link" href="' + escapeAttr(href) + '">' + inner + "</a></li>";
  }
  return '<li class="person"><div class="person-link">' + inner + "</div></li>";
}

/**
 * 搜索页：搜索框保留查询词 + 分类 tabs + 人物/主页/群组结果卡 + 帖子/视频列表。
 * @param {object} searchPage CONTRACT 的 SearchPage
 * @param {{lang?: 'zh'|'en', hasCookie?: boolean, path?: string, authRequired?: boolean}} [options]
 */
export function renderSearchPage(searchPage, options = {}) {
  const o = normalizeOpts(options);
  const lang = o.lang;
  const data = searchPage && typeof searchPage === "object" ? searchPage : {};
  const query = typeof data.query === "string" ? data.query.trim() : firstText(data.query);
  const tab = normalizeSearchTab(data.tab);
  const cursor = firstText(data.cursor);
  const posts = (Array.isArray(data.posts) ? data.posts : []).filter(function (p) {
    return p && typeof p === "object";
  });
  const profiles = (Array.isArray(data.profiles) ? data.profiles : []).filter(function (p) {
    return p && typeof p === "object";
  });
  const path = o.path || searchHref(query, tab, cursor);

  const formHtml =
    '<form class="search-form" action="/search" method="get" role="search">' +
    searchIconSvg() +
    '<label class="sr-only" for="search-q">' + escapeHtml(t(lang, "search.label")) + "</label>" +
    '<input class="input" id="search-q" name="q" type="search" value="' + escapeAttr(query) +
    '" placeholder="' + escapeAttr(t(lang, "search.placeholder")) + '" autocomplete="off" spellcheck="false">' +
    '<input type="hidden" name="tab" value="' + escapeAttr(tab) + '">' +
    '<button class="btn btn-primary" type="submit">' + escapeHtml(t(lang, "search.button")) + "</button>" +
    "</form>";

  const tabsHtml =
    '<nav class="tabs" aria-label="' + escapeAttr(t(lang, "search.tabsAria")) + '">' +
    SEARCH_TABS.map(function (tb) {
      const active = tb === tab;
      return (
        '<a class="tab' + (active ? " is-active" : "") + '" href="' + escapeAttr(searchHref(query, tb)) + '"' +
        (active ? ' aria-current="page"' : "") + ">" + escapeHtml(t(lang, "search.tab." + tb)) + "</a>"
      );
    }).join("") +
    "</nav>";

  const authNotice = !o.hasCookie || o.authRequired
    ? renderNotice("warning", t(lang, "search.authTitle"), t(lang, "search.authText"))
    : "";

  let mainHtml = "";
  if (!query) {
    mainHtml = '<div class="card">' + renderEmpty(t(lang, "search.emptyTitle"), t(lang, "search.emptyHint")) + "</div>";
  } else {
    const showPosts = tab === "top" || tab === "posts" || tab === "videos";
    const showProfiles = tab === "top" || tab === "people" || tab === "pages" || tab === "groups";
    let postList = posts;
    if (tab === "videos") {
      const withVideo = posts.filter(function (p) {
        return (Array.isArray(p.media) ? p.media : []).some(function (m) {
          return m && typeof m === "object" && m.type === "video";
        });
      });
      if (withVideo.length) postList = withVideo;
    }
    let profileList = profiles;
    if (tab === "people" || tab === "pages" || tab === "groups") {
      const wanted = tab === "people" ? "user" : tab === "pages" ? "page" : "group";
      const matching = profiles.filter(function (p) {
        return p && p.kind === wanted;
      });
      if (matching.length) profileList = matching;
    }
    const postsShown = showPosts ? postList : [];
    const profilesShown = showProfiles ? profileList : [];
    const totalCount = postsShown.length + profilesShown.length;
    const metaText = t(lang, "search.meta", {
      query: query,
      tab: t(lang, "search.tab." + tab),
      count: totalCount,
    });

    let blocks = "";
    if (profilesShown.length) {
      blocks +=
        '<section aria-labelledby="search-people-heading">' +
        '<h2 class="section-head" id="search-people-heading">' + escapeHtml(t(lang, "search.peopleHeading")) +
        '<span class="section-count">' + escapeHtml(String(profilesShown.length)) + "</span></h2>" +
        '<div class="card"><ul class="people">' +
        profilesShown.map(function (p) {
          return renderSearchProfile(p, lang);
        }).join("") +
        "</ul></div></section>";
    }
    if (postsShown.length) {
      blocks +=
        '<section aria-labelledby="search-posts-heading">' +
        '<h2 class="section-head" id="search-posts-heading">' + escapeHtml(t(lang, "search.postsHeading")) +
        '<span class="section-count">' + escapeHtml(String(postsShown.length)) + "</span></h2>" +
        '<div class="card">' +
        postsShown.map(function (p, i) {
          return renderPostCard(p, { lang: lang, galleryPrefix: "search-" + i, index: i });
        }).join("") +
        "</div></section>";
    }
    if (!blocks) {
      blocks = '<div class="card">' + renderEmpty(t(lang, "search.noneTitle"), t(lang, "search.noneHint")) + "</div>";
    }
    const loadMore = cursor
      ? '<div class="load-more"><a href="' + escapeAttr(searchHref(query, tab, cursor)) + '">' +
        escapeHtml(t(lang, "search.loadMore")) + icon("chevronDown") + "</a></div>"
      : "";
    mainHtml =
      '<p class="result-meta">' + escapeHtml(metaText) + "</p>" +
      blocks + loadMore;
  }

  const body =
    backLink("/", t(lang, "nav.home")) +
    '<h1 class="sr-only">' + escapeHtml(query ? t(lang, "search.titleQuery", { query: query }) : t(lang, "search.title")) + "</h1>" +
    '<div class="search-box">' + formHtml + "</div>" +
    authNotice +
    tabsHtml +
    mainHtml;

  const hasPosts = query && posts.length > 0;
  const hasGallery = hasPosts && posts.some(postHasGallery);
  const scripts = hasPosts || hasGallery ? renderInteractiveScript(lang) : "";

  return renderLayout({
    title: query ? t(lang, "search.titleQuery", { query: query }) : t(lang, "search.title"),
    description: query
      ? t(lang, "search.meta", { query: query, tab: t(lang, "search.tab." + tab), count: posts.length + profiles.length })
      : t(lang, "search.emptyHint"),
    nav: "search",
    path: path,
    lang: lang,
    searchQuery: query,
    body: body,
    lightbox: hasGallery,
    scripts: scripts,
  });
}

/* ============================== 错误页 ============================== */
const ERROR_CODES = [400, 401, 403, 404, 405, 429, 500, 502, 503, 504];

/**
 * 错误页。
 * @param {number|string} status HTTP 状态码
 * @param {string} message 面向用户的说明（原样转义；不随 lang 自动翻译）
 * @param {string} [extraHtml] 额外的、已确认安全的 HTML 片段（原样插入）
 * @param {{lang?: 'zh'|'en', path?: string, authRequired?: boolean}} [options]
 *   status===401 或 options.authRequired===true 时显示 FB_COOKIE 配置说明。
 */
export function renderErrorPage(status, message, extraHtml = "", options = {}) {
  let rawExtra = extraHtml;
  let rawOpts = options;
  if (rawExtra && typeof rawExtra === "object") {
    // 容错：调用方把 opts 传成第三个参数
    rawOpts = rawExtra;
    rawExtra = "";
  }
  const o = normalizeOpts(rawOpts);
  const lang = o.lang;
  const numeric = Number(status);
  const validNumber = Number.isFinite(numeric) && numeric > 0;
  const code = validNumber ? String(Math.trunc(numeric)) : t(lang, "error.code");
  const known = validNumber && ERROR_CODES.indexOf(Math.trunc(numeric)) !== -1;
  const heading = known ? t(lang, "error.title." + Math.trunc(numeric)) : t(lang, "error.generic");
  const detail = typeof message === "string" && message.trim() ? message.trim() : t(lang, "error.fallback");
  const retryHref = o.path || "/";
  const authRequired = numeric === 401 || o.authRequired === true;
  const extra = typeof rawExtra === "string" && rawExtra.trim()
    ? '<div class="error-extra">' + rawExtra + "</div>"
    : "";
  const authHelp = authRequired
    ? '<div class="card card--pad auth-help">' +
      '<h2 class="auth-help-title">' + escapeHtml(t(lang, "error.authTitle")) + "</h2>" +
      "<p>" + escapeHtml(t(lang, "error.authText")) + "</p>" +
      '<pre class="docs-code" tabindex="0"><code>wrangler secret put FB_COOKIE</code></pre>' +
      "<p>" + escapeHtml(t(lang, "error.authLocal")) + "</p>" +
      '<pre class="docs-code" tabindex="0"><code>FB_COOKIE="c_user=...; xs=...; datr=...; fr=...; sb=..."</code></pre>' +
      '<p class="auth-help-note">' + escapeHtml(t(lang, "error.authNote")) + "</p>" +
      "</div>"
    : "";

  const body =
    '<div class="error-page">' +
    '<p class="error-code" aria-hidden="true">' + escapeHtml(code) + "</p>" +
    '<h1 class="error-title">' + escapeHtml(heading) + "</h1>" +
    '<p class="error-message">' + escapeHtml(detail) + "</p>" +
    extra + authHelp +
    '<div class="error-actions">' +
    '<a class="btn btn-primary" href="/">' + escapeHtml(t(lang, "error.home")) + "</a>" +
    '<a class="btn btn-ghost" href="' + escapeAttr(retryHref) + '">' + escapeHtml(t(lang, "error.retry")) + "</a>" +
    '<a class="btn btn-ghost" href="/search">' + escapeHtml(t(lang, "error.search")) + "</a>" +
    "</div>" +
    "</div>";

  return renderLayout({
    title: code + " " + heading,
    description: detail,
    path: retryHref,
    lang: lang,
    body: body,
  });
}

/** 供 Worker 命名空间导入时使用。 */
export const pages = {
  renderHomePage,
  renderPostPage,
  renderProfilePage,
  renderSearchPage,
  renderDocsPage,
  renderErrorPage,
};

export default pages;
