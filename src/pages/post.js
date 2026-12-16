/**
 * src/pages/post.js
 * 帖子相关组件：正文链接化、头像、媒体画廊（多图网格 + 灯箱数据属性）、视频、外链卡片、
 * 互动数据、回应分布、引用/转发帖、评论（一层回复）、列表卡片与详情卡片。
 * 纯 ESM，无运行时依赖；所有字段访问都做缺省兜底（null / [] / ""）。
 */

import {
  escapeAttr,
  attr,
  escapeHtml,
  formatCount,
  formatDateTime,
  formatRelativeTime,
  icon,
  isoString,
  safeExternalUrl,
  safeHref,
  safeImageUrl,
  safeInternalHref,
  searchHref,
  TRANSLATE_LANGS,
} from "./layout.js";
import { normalizeUiLang, t } from "./i18n.js";

/* ============================== 小工具 ============================== */
export function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function firstText() {
  for (let i = 0; i < arguments.length; i += 1) {
    const value = arguments[i];
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
}

function rawText(value) {
  return value === null || value === undefined ? "" : String(value);
}

function firstChar(text) {
  const chars = Array.from(String(text || ""));
  return chars.length ? chars[0] : "?";
}

function toPositiveInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function commentLikeCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch (e) {
    return "";
  }
}

/* ============================== 正文链接识别 ============================== */
const TOKEN_RE = /https?:\/\/[^\s<>"']+|#[\p{L}\p{N}_]{1,60}/gu;
const TRAILING_PUNCT_RE = /[.,!?;:)\]}"'。，！？；：、）】」』]+$/;
const WORD_CHAR_RE = /[\p{L}\p{N}_#]/u;

/**
 * 转义正文，并把 http(s) URL 与 #hashtag 转成链接；换行由 CSS white-space:pre-wrap 保留。
 * 永远先对原文分段转义再拼 HTML，不把用户内容当标记注入。
 */
export function linkify(text, lang) {
  const raw = rawText(text);
  if (!raw) return "";
  let out = "";
  let last = 0;
  TOKEN_RE.lastIndex = 0;
  let m = TOKEN_RE.exec(raw);
  while (m !== null) {
    const token = m[0];
    const start = m.index;
    const prev = start > 0 ? raw.charAt(start - 1) : "";
    out += escapeHtml(raw.slice(last, start));
    if (token.slice(0, 4).toLowerCase() === "http") {
      const trimmed = token.replace(TRAILING_PUNCT_RE, "");
      const suffix = token.slice(trimmed.length);
      const href = safeExternalUrl(trimmed);
      if (href) {
        out +=
          '<a href="' + escapeAttr(href) + '" target="_blank" rel="nofollow noopener noreferrer">' +
          escapeHtml(trimmed) + "</a>" + escapeHtml(suffix);
      } else {
        out += escapeHtml(token);
      }
    } else if (prev && WORD_CHAR_RE.test(prev)) {
      out += escapeHtml(token);
    } else {
      const tag = token.slice(1);
      const href = searchHref("#" + tag, "top");
      out += '<a href="' + escapeAttr(href) + '" rel="nofollow">#' + escapeHtml(tag) + "</a>";
    }
    last = start + token.length;
    m = TOKEN_RE.exec(raw);
  }
  out += escapeHtml(raw.slice(last));
  return out;
}

/* ============================== 头像 ============================== */
const AVATAR_SIZES = { "": 44, "avatar--sm": 32, "avatar--xs": 24, "avatar--lg": 56, "avatar--xl": 88 };

/** 头像：有 avatar 则 lazy 加载图片，否则首字母色块；不包链接（由调用方包裹）。 */
export function renderAvatar(author, sizeClass) {
  const a = asObject(author);
  const src = safeImageUrl(firstText(a.avatar));
  const name = firstText(a.name, "?");
  const modifier = sizeClass ? " " + sizeClass : "";
  const px = AVATAR_SIZES[sizeClass || ""] || 44;
  if (src) {
    return (
      '<img class="avatar' + modifier + '" src="' + escapeAttr(src) + '" alt="" width="' + px +
      '" height="' + px + '" loading="lazy" decoding="async">'
    );
  }
  return (
    '<span class="avatar' + modifier + ' avatar-fallback" aria-hidden="true">' +
    escapeHtml(firstChar(name)) + "</span>"
  );
}

/* ============================== 媒体：照片网格 / 视频 ============================== */
/**
 * 照片网格 + 灯箱数据属性。
 * 1 张：大图；2 张：双列；3 张：左大右二；4 张及以上：2x2，第 4 格显示 "+N"，其余图片作为
 * .g-cell--extra 留在 DOM 中供灯箱循环查看（不参与布局）。
 */
export function renderPhotoGallery(photos, options = {}) {
  const list = asArray(photos).filter(function (p) {
    return p && typeof p === "object" && safeImageUrl(firstText(p.src));
  });
  if (!list.length) return "";
  const lang = normalizeUiLang(options.lang);
  const shared = options.shared === true;
  const prefix = firstText(options.gallery) || "gallery";
  const index = Number.isFinite(Number(options.index)) ? Number(options.index) : 0;
  const classes = ["gallery"];
  if (shared) classes.push("gallery--shared");
  if (list.length === 1) classes.push("gallery--single");
  else if (list.length === 2) classes.push("gallery--2");
  else if (list.length === 3) classes.push("gallery--3");
  else if (list.length === 4) classes.push("gallery--4");
  else classes.push("gallery--many");

  let cells = "";
  for (let i = 0; i < list.length; i += 1) {
    const p = list[i];
    const src = safeImageUrl(firstText(p.src));
    const alt = firstText(p.alt) || t(lang, "post.mediaPhotoAlt", { index: i + 1 });
    const extra = i >= 4 ? " g-cell--extra" : "";
    const more = list.length > 4 && i === 3
      ? '<span class="g-more" aria-hidden="true">' + escapeHtml(t(lang, "post.morePhotos", { count: list.length - 4 })) + "</span>"
      : "";
    const w = toPositiveInt(p.width);
    const h = toPositiveInt(p.height);
    const wh = w && h ? ' width="' + w + '" height="' + h + '"' : "";
    const eager = options.eager === true && i === 0;
    cells +=
      '<a class="g-cell' + extra + '" href="' + escapeAttr(src) + '" target="_blank" rel="noopener"' +
      ' data-lightbox data-full="' + escapeAttr(src) + '" data-alt="' + escapeAttr(alt) + '"' +
      ' aria-label="' + escapeAttr(t(lang, "post.viewPhoto") + ": " + alt) + '">' +
      '<img src="' + escapeAttr(src) + '" alt="' + escapeAttr(alt) + '"' + wh +
      ' loading="' + (eager ? "eager" : "lazy") + '" decoding="async">' + more + "</a>";
  }
  return (
    '<div class="' + classes.join(" ") + '" data-gallery="' + escapeAttr(prefix + "-" + index) + '">' +
    cells + "</div>"
  );
}

/** 单个视频：有 mp4 代理源则内联播放器（Range 由 /media 透传）；只有封面时显示封面占位。 */
export function renderVideo(media, options = {}) {
  const m = asObject(media);
  const lang = normalizeUiLang(options.lang);
  const src = safeHref(firstText(m.src));
  const poster = safeImageUrl(firstText(m.poster));
  const label = firstText(m.alt, t(lang, "post.mediaVideo"));
  const loading = options.eager === true ? "eager" : "lazy";
  if (!src) {
    if (!poster) return "";
    return (
      '<div class="video-wrap"><div class="video-poster">' +
      '<img src="' + escapeAttr(poster) + '" alt="' + escapeAttr(label) + '" loading="' + loading + '" decoding="async">' +
      '<span class="video-play" aria-hidden="true">' + icon("play") + "</span>" +
      '<span class="video-tag">' + escapeHtml(t(lang, "post.videoUnavailable")) + "</span>" +
      "</div></div>"
    );
  }
  const posterAttr = poster ? ' poster="' + escapeAttr(poster) + '"' : "";
  return (
    '<div class="video-wrap"><video controls playsinline preload="metadata"' + posterAttr +
    ' aria-label="' + escapeAttr(label) + '">' +
    '<source src="' + escapeAttr(src) + '" type="video/mp4">' +
    '<a href="' + escapeAttr(src) + '" target="_blank" rel="noopener">' +
    escapeHtml(t(lang, "post.videoFallback")) + "</a></video></div>"
  );
}

/**
 * 按顺序渲染媒体：连续照片合并为一个网格，视频单独成块并打断网格。
 * options: {lang, gallery, eager, shared}
 */
export function renderMediaBlock(media, options = {}) {
  const list = asArray(media).filter(function (m) {
    return m && typeof m === "object";
  });
  if (!list.length) return "";
  const lang = normalizeUiLang(options.lang);
  const prefix = firstText(options.gallery) || "gallery";
  const shared = options.shared === true;
  const eager = options.eager === true;
  let out = "";
  let photos = [];
  let galleryIndex = 0;
  let firstMedia = true;

  const flush = function () {
    if (!photos.length) return;
    out += renderPhotoGallery(photos, {
      lang: lang,
      gallery: prefix,
      index: galleryIndex,
      shared: shared,
      eager: eager && firstMedia,
    });
    galleryIndex += 1;
    firstMedia = false;
    photos = [];
  };

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (item.type === "video") {
      flush();
      out += renderVideo(item, { lang: lang, eager: eager && firstMedia });
      firstMedia = false;
      continue;
    }
    const src = safeImageUrl(firstText(item.src));
    if (!src) continue;
    photos.push({
      src: src,
      alt: firstText(item.alt),
      width: item.width,
      height: item.height,
    });
  }
  flush();
  return out;
}

/* ============================== 外链卡片 ============================== */
export function renderLinkCard(link, lang, options = {}) {
  const l = link && typeof link === "object" ? link : null;
  if (!l) return "";
  const language = normalizeUiLang(lang);
  const url = safeExternalUrl(firstText(l.url));
  const title = firstText(l.title);
  const description = firstText(l.description);
  const image = safeImageUrl(firstText(l.image));
  if (!url && !title && !description && !image) return "";
  const domain = url ? hostOf(url) : "";
  const body = [];
  if (domain) body.push('<p class="link-card-domain">' + escapeHtml(domain) + "</p>");
  if (title || url) body.push('<p class="link-card-title">' + escapeHtml(title || url) + "</p>");
  if (description) body.push('<p class="link-card-desc">' + escapeHtml(description) + "</p>");
  const inner =
    (image ? '<img class="link-card-img" src="' + escapeAttr(image) + '" alt="" loading="lazy" decoding="async">' : "") +
    '<div class="link-card-body">' + body.join("") + "</div>";
  if (url) {
    const aria = t(language, "post.linkAria") + (title ? ": " + title : "");
    return (
      '<a class="link-card" href="' + escapeAttr(url) + '" target="_blank" rel="noopener noreferrer nofollow"' +
      ' aria-label="' + escapeAttr(aria) + '">' + inner + "</a>"
    );
  }
  return '<div class="link-card">' + inner + "</div>";
}

/* ============================== 互动数据 / 回应分布 ============================== */
export function renderStats(stats, lang) {
  const l = normalizeUiLang(lang);
  const s = stats && typeof stats === "object" ? stats : {};
  const items = [];
  const add = function (key, value, label) {
    const formatted = formatCount(value, l);
    if (formatted === null) return;
    items.push(
      '<span class="stat" title="' + escapeAttr(label + " " + formatted) + '">' + icon(key) +
      "<b>" + escapeHtml(formatted) + '</b><span class="stat-label">' + escapeHtml(label) + "</span></span>"
    );
  };
  add("like", s.reactions, t(l, "post.stat.reactions"));
  add("comment", s.comments, t(l, "post.stat.comments"));
  add("share", s.shares, t(l, "post.stat.shares"));
  if (!items.length) return "";
  return (
    '<div class="post-stats" role="group" aria-label="' + escapeAttr(t(l, "post.statsAria")) + '">' +
    items.join("") + "</div>"
  );
}

/** 回应分布条：按数量降序；无有效数据返回空串。 */
export function renderReactionBreakdown(reactions, lang) {
  const l = normalizeUiLang(lang);
  const list = asArray(reactions)
    .map(function (r) {
      if (!r || typeof r !== "object") return null;
      const name = firstText(r.name);
      const raw = Number(r.count);
      const count = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
      return name && count > 0 ? { name: name, count: count } : null;
    })
    .filter(Boolean)
    .sort(function (a, b) {
      return b.count - a.count;
    });
  if (!list.length) return "";
  const total = list.reduce(function (sum, r) {
    return sum + r.count;
  }, 0);
  if (total <= 0) return "";
  const rows = list.map(function (r) {
    const pct = Math.max(2, Math.min(100, Math.round((r.count / total) * 1000) / 10));
    const formatted = formatCount(r.count, l) || String(r.count);
    return (
      '<li><span class="rx-name">' + escapeHtml(r.name) + "</span>" +
      '<span class="rx-bar" aria-hidden="true"><span class="rx-fill" style="width:' + pct + '%"></span></span>' +
      '<span class="rx-count">' + escapeHtml(formatted) + "</span></li>"
    );
  });
  return (
    '<div class="reactions"><h3 class="reactions-title">' + escapeHtml(t(l, "post.reactionsHeading")) +
    '</h3><ul class="reaction-list">' + rows.join("") + "</ul></div>"
  );
}

/* ============================== 群组 / 引用帖 ============================== */
function renderGroupChip(group, lang) {
  if (!group || typeof group !== "object") return "";
  const name = firstText(group.name);
  if (!name) return "";
  const label = t(lang, "post.group") + " · " + name;
  const href = safeInternalHref(group.href);
  if (href) {
    return '<a class="post-group" href="' + escapeAttr(href) + '">' + escapeHtml(label) + "</a>";
  }
  return '<span class="post-group">' + escapeHtml(label) + "</span>";
}

/* ============================== 翻译 UI（搜狗） ============================== */
/**
 * 翻译目标语言选择栏：紧凑 select（默认 zh-CHS），选项与后端 /api/translate 一致。
 * 页面内联脚本会按 localStorage 键 fbp_translate_to 恢复选择；无 JS 时由 noscript 隐藏。
 */
export function renderTranslateBar(lang) {
  const l = normalizeUiLang(lang);
  const options = TRANSLATE_LANGS.map(function (item, i) {
    return (
      '<option value="' + escapeAttr(item.code) + '"' + (i === 0 ? " selected" : "") + ">" +
      escapeHtml(item.label) + "</option>"
    );
  }).join("");
  return (
    '<div class="tr-bar" data-translate-bar>' +
    '<label class="tr-bar-label" for="tr-lang">' + escapeHtml(t(l, "translate.target")) + "</label>" +
    '<select class="tr-select" id="tr-lang" data-translate-lang aria-label="' +
    escapeAttr(t(l, "translate.langAria")) + '">' + options + "</select>" +
    '<span class="tr-bar-provider">' + escapeHtml(t(l, "translate.provider")) + "</span>" +
    "</div>"
  );
}

/**
 * 翻译面板骨架（初始 hidden；client.js 用 textContent 写入译文，不注入 HTML）。
 * kind: "post" | "shared"（自动翻译）| "comment"（按需翻译）。
 * 结构：provider + 操作（自动面板含 手动翻译/显示隐藏）/ 译文 / 状态 / 同原文提示 / 错误+重试。
 */
export function renderTranslatePanel(kind, lang) {
  const l = normalizeUiLang(lang);
  const isComment = kind === "comment";
  const provider = '<span class="tr-provider">' + escapeHtml(t(l, "translate.provider")) + "</span>";
  const actions = isComment
    ? ""
    : '<span class="tr-actions">' +
      '<button type="button" class="tr-link" data-tr-translate hidden>' + escapeHtml(t(l, "translate.button")) + "</button>" +
      '<button type="button" class="tr-link" data-tr-toggle hidden>' + escapeHtml(t(l, "translate.hide")) + "</button>" +
      "</span>";
  return (
    '<div class="tr-panel' + (isComment ? " tr-panel--comment" : "") + '" data-tr-panel data-tr-kind="' + escapeAttr(kind) + '"' +
    (isComment ? "" : ' data-tr-auto="' + escapeAttr(kind) + '"') + " hidden>" +
    '<div class="tr-panel-head">' + provider + actions + "</div>" +
    '<p class="tr-text" data-tr-text hidden></p>' +
    '<p class="tr-status" data-tr-status role="status" aria-live="polite" hidden></p>' +
    '<p class="tr-note" data-tr-note hidden></p>' +
    '<div class="tr-error" data-tr-error hidden><span data-tr-error-text></span>' +
    '<button type="button" class="tr-link" data-tr-retry>' + escapeHtml(t(l, "translate.retry")) + "</button></div>" +
    "</div>"
  );
}

/** 转发 / 引用帖（最多一层，由数据层保证）。 */
export function renderQuotedPost(shared, options = {}) {
  const s = shared && typeof shared === "object" ? shared : null;
  if (!s) return "";
  const lang = normalizeUiLang(options.lang);
  const author = asObject(s.author);
  const authorName = firstText(author.name, t(lang, "common.unknownUser"));
  const authorHref = safeInternalHref(author.href);
  const text = rawText(s.text);
  const mediaHtml = renderMediaBlock(s.media, {
    lang: lang,
    gallery: firstText(options.gallery) || "shared",
    shared: true,
    eager: Boolean(options.eager),
  });
  const linkHtml = renderLinkCard(s.link, lang);
  if (text.trim() === "" && !mediaHtml && !linkHtml && !firstText(s.href)) return "";

  const avatar = renderAvatar(author, "avatar--xs");
  const avatarHtml = authorHref
    ? '<a class="post-avatar" href="' + escapeAttr(authorHref) + '" aria-hidden="true" tabindex="-1">' + avatar + "</a>"
    : '<span class="post-avatar">' + avatar + "</span>";
  const nameHtml = authorHref
    ? '<a class="quoted-name" href="' + escapeAttr(authorHref) + '">' + escapeHtml(authorName) + "</a>"
    : '<span class="quoted-name">' + escapeHtml(authorName) + "</span>";
  const rel = formatRelativeTime(s.createdAt, lang);
  const abs = formatDateTime(s.createdAt, lang);
  const iso = escapeAttr(isoString(s.createdAt));
  const href = safeInternalHref(firstText(s.href));
  let timeHtml = "";
  if (rel) {
    timeHtml = href
      ? '<a class="quoted-time" href="' + escapeAttr(href) + '" title="' + escapeAttr(abs) + '"><time datetime="' + iso + '">' + escapeHtml(rel) + "</time></a>"
      : '<span class="quoted-time" title="' + escapeAttr(abs) + '"><time datetime="' + iso + '">' + escapeHtml(rel) + "</time></span>";
  }
  const withTranslate = options.translate === true;
  const textHtml = text.trim() !== ""
    ? '<div class="quoted-text"' + (withTranslate ? ' data-translate-source="shared"' : "") + ">" +
      linkify(text, lang) + "</div>" + (withTranslate ? renderTranslatePanel("shared", lang) : "")
    : "";
  return (
    '<aside class="quoted" aria-label="' + escapeAttr(t(lang, "post.sharedHeading")) + '">' +
    '<p class="quoted-label">' + escapeHtml(t(lang, "post.sharedLabel")) + "</p>" +
    '<div class="quoted-head">' + avatarHtml + nameHtml + timeHtml + "</div>" +
    textHtml + mediaHtml + linkHtml + "</aside>"
  );
}

/* ============================== 帖子卡片（列表） ============================== */
/**
 * 时间线 / 搜索结果里的帖子卡片。
 * options: {lang, galleryPrefix, index}
 * 长文带 data-collapsible，脚本按实际高度决定是否折叠；无 JS 时全文直接展示。
 */
export function renderPostCard(post, options = {}) {
  const p = post && typeof post === "object" ? post : null;
  if (!p) return "";
  const lang = normalizeUiLang(options.lang);
  const author = asObject(p.author);
  const authorName = firstText(author.name, t(lang, "common.unknownUser"));
  const authorHref = safeInternalHref(author.href);
  const postHref = safeInternalHref(p.href);
  const text = rawText(p.text);
  const hasText = text.trim() !== "";

  const avatar = renderAvatar(author, "");
  const avatarHtml = authorHref
    ? '<a class="post-avatar" href="' + escapeAttr(authorHref) + '" aria-hidden="true" tabindex="-1">' + avatar + "</a>"
    : '<span class="post-avatar">' + avatar + "</span>";
  const nameHtml = authorHref
    ? '<a class="post-author" href="' + escapeAttr(authorHref) + '">' + escapeHtml(authorName) + "</a>"
    : '<span class="post-author">' + escapeHtml(authorName) + "</span>";

  const createdIso = isoString(p.createdAt);
  const rel = formatRelativeTime(p.createdAt, lang);
  const abs = formatDateTime(p.createdAt, lang);
  let timeHtml = "";
  if (rel) {
    const innerTime = '<time datetime="' + escapeAttr(createdIso) + '">' + escapeHtml(rel) + "</time>";
    timeHtml = postHref
      ? '<a class="post-time" href="' + escapeAttr(postHref) + '" title="' + escapeAttr(abs) + '">' + innerTime + "</a>"
      : '<span class="post-time" title="' + escapeAttr(abs) + '">' + innerTime + "</span>";
  }
  const headParts = [nameHtml];
  if (timeHtml) {
    headParts.push('<span class="post-dot" aria-hidden="true">·</span>');
    headParts.push(timeHtml);
  }
  const groupHtml = renderGroupChip(p.group, lang);
  if (groupHtml) headParts.push(groupHtml);

  const postId = firstText(p.id);
  const galleryBase =
    (firstText(options.galleryPrefix) || "list") + "-" + (postId || String(Number.isFinite(Number(options.index)) ? Number(options.index) : 0));

  const textHtml = hasText
    ? '<div class="post-text-wrap"><div class="post-text" data-collapsible>' + linkify(text, lang) + "</div>" +
      '<button class="text-toggle" type="button" data-text-toggle hidden aria-expanded="false">' +
      escapeHtml(t(lang, "common.expand")) + "</button></div>"
    : "";
  const mediaHtml = renderMediaBlock(p.media, { lang: lang, gallery: galleryBase, eager: false });
  const linkHtml = renderLinkCard(p.link, lang);
  const quotedHtml = p.shared
    ? renderQuotedPost(p.shared, { lang: lang, gallery: galleryBase + "-shared", eager: false })
    : "";
  const statsHtml = renderStats(p.stats, lang);
  const moreHtml = postHref
    ? '<a class="post-more" href="' + escapeAttr(postHref) + '">' + escapeHtml(t(lang, "post.moreLink")) + icon("arrowRight") + "</a>"
    : "";
  const footHtml = statsHtml || moreHtml ? '<div class="post-foot">' + statsHtml + moreHtml + "</div>" : "";

  return (
    '<article class="post post--list"' + attr("data-post-id", postId || null) + ">" +
    '<div class="post-row">' + avatarHtml +
    '<div class="post-main"><div class="post-head">' + headParts.join("") + "</div>" +
    textHtml + mediaHtml + linkHtml + quotedHtml +
    "</div></div>" + footHtml + "</article>"
  );
}

/* ============================== 帖子详情卡片 ============================== */
export function renderPostDetailCard(post, options = {}) {
  const p = post && typeof post === "object" ? post : null;
  if (!p) return "";
  const lang = normalizeUiLang(options.lang);
  const author = asObject(p.author);
  const authorName = firstText(author.name, t(lang, "common.unknownUser"));
  const authorHref = safeInternalHref(author.href);
  const text = rawText(p.text);
  const hasText = text.trim() !== "";
  const postId = firstText(p.id);

  const avatar = renderAvatar(author, "avatar--lg");
  const avatarHtml = authorHref
    ? '<a class="post-avatar" href="' + escapeAttr(authorHref) + '" aria-hidden="true" tabindex="-1">' + avatar + "</a>"
    : '<span class="post-avatar">' + avatar + "</span>";
  const nameHtml = authorHref
    ? '<a class="post-author" href="' + escapeAttr(authorHref) + '">' + escapeHtml(authorName) + "</a>"
    : '<span class="post-author">' + escapeHtml(authorName) + "</span>";

  const createdIso = escapeAttr(isoString(p.createdAt));
  const absolute = formatDateTime(p.createdAt, lang);
  const relative = formatRelativeTime(p.createdAt, lang);
  const timeHtml = absolute
    ? '<time datetime="' + createdIso + '" title="' + escapeAttr(relative) + '">' + escapeHtml(absolute) + "</time>"
    : "";
  const subParts = [];
  if (timeHtml) subParts.push(timeHtml);
  const groupHtml = renderGroupChip(p.group, lang);
  if (groupHtml) subParts.push(groupHtml);
  const subline = subParts.length
    ? '<div class="post-subline">' + subParts.join('<span class="post-dot" aria-hidden="true">·</span>') + "</div>"
    : "";

  const mainTextHtml = hasText
    ? '<div class="post-text" data-translate-source="post">' + linkify(text, lang) + "</div>" +
      renderTranslateBar(lang) + renderTranslatePanel("post", lang)
    : "";
  // 没有主帖正文时，语言选择栏仍输出（评论区按需翻译也使用它）；始终只输出一次。
  const barHtml = hasText ? "" : renderTranslateBar(lang);
  const mediaHtml = renderMediaBlock(p.media, {
    lang: lang,
    gallery: "detail-" + (postId || "post"),
    eager: true,
  });
  const linkHtml = renderLinkCard(p.link, lang);
  const quotedHtml = p.shared
    ? renderQuotedPost(p.shared, { lang: lang, gallery: "detail-shared-" + (postId || "post"), eager: false, translate: true })
    : "";

  const statsHtml = renderStats(p.stats, lang);
  const originUrl = safeExternalUrl(firstText(p.url));
  const originHtml = originUrl
    ? '<div class="post-origin">' + icon("external") +
      '<a href="' + escapeAttr(originUrl) + '" target="_blank" rel="noopener noreferrer nofollow">' +
      escapeHtml(t(lang, "post.openOriginal")) + "</a></div>"
    : "";
  const idHtml = postId ? '<span class="post-id">ID ' + escapeHtml(postId) + "</span>" : "";
  const footHtml = statsHtml || originHtml || idHtml
    ? '<div class="post-detail-foot">' + statsHtml +
      (originHtml || idHtml ? '<div class="post-origin-wrap">' + originHtml + idHtml + "</div>" : "") + "</div>"
    : "";
  const reactionsHtml = renderReactionBreakdown(p.reactions, lang);

  return (
    '<noscript><style>.tr-bar,.tr-comment-btn{display:none!important}</style></noscript>' +
    '<article class="card post post--detail">' +
    '<header class="post-head">' + avatarHtml +
    '<div class="post-head-main"><div class="post-head-line">' + nameHtml + "</div>" + subline + "</div></header>" +
    mainTextHtml + barHtml + mediaHtml + linkHtml + quotedHtml + footHtml + reactionsHtml + "</article>"
  );
}

/* ============================== 评论 ============================== */
function renderComment(comment, lang) {
  const c = comment && typeof comment === "object" ? comment : null;
  if (!c) return "";
  const author = asObject(c.author);
  const authorName = firstText(author.name, t(lang, "common.unknownUser"));
  const authorHref = safeInternalHref(author.href);
  const text = rawText(c.text);
  if (text.trim() === "" && authorName === "") return "";

  const avatar = renderAvatar(author, "avatar--sm");
  const avatarHtml = authorHref
    ? '<a class="comment-avatar" href="' + escapeAttr(authorHref) + '" aria-hidden="true" tabindex="-1">' + avatar + "</a>"
    : '<span class="comment-avatar">' + avatar + "</span>";
  const nameHtml = authorHref
    ? '<a class="comment-name" href="' + escapeAttr(authorHref) + '">' + escapeHtml(authorName) + "</a>"
    : '<span class="comment-name">' + escapeHtml(authorName) + "</span>";
  const textHtml = text.trim() !== "" ? '<div class="comment-text" data-translate-source="comment">' + linkify(text, lang) + "</div>" : "";

  const meta = [];
  const rel = formatRelativeTime(c.createdAt, lang);
  const abs = formatDateTime(c.createdAt, lang);
  if (rel) {
    meta.push(
      '<time datetime="' + escapeAttr(isoString(c.createdAt)) + '" title="' + escapeAttr(abs) + '">' +
      escapeHtml(rel) + "</time>"
    );
  }
  const likes = commentLikeCount(c.reactions);
  if (likes > 0) {
    const formatted = formatCount(likes, lang);
    meta.push(
      '<span class="comment-likes" aria-label="' + escapeAttr(t(lang, "post.commentLikeAria", { count: likes })) + '">' +
      icon("like") + "<span>" + escapeHtml(formatted === null ? String(likes) : formatted) + "</span></span>"
    );
  }
  const translateHtml = text.trim() !== ""
    ? '<div class="comment-tr" data-tr-comment>' +
      '<button type="button" class="tr-comment-btn" data-translate-comment aria-expanded="false">' +
      escapeHtml(t(lang, "translate.button")) + "</button>" +
      renderTranslatePanel("comment", lang) +
      "</div>"
    : "";
  return (
    '<article class="comment"' + attr("data-comment-id", firstText(c.id) || null) + ">" + avatarHtml +
    '<div class="comment-main"><div class="comment-bubble"><div class="comment-head">' + nameHtml + "</div>" +
    textHtml + "</div>" + (meta.length ? '<div class="comment-meta">' + meta.join("") + "</div>" : "") +
    translateHtml +
    "</div></article>"
  );
}

function renderCommentThread(comment, lang) {
  const root = renderComment(comment, lang);
  if (!root) return "";
  // 回复只展示一层：更深层的回复（若数据里存在）扁平化到同一回复列表，避免内容丢失。
  const replies = [];
  const queue = asArray(comment.replies).slice();
  let guard = 0;
  while (queue.length && guard < 100) {
    const reply = queue.shift();
    guard += 1;
    if (!reply || typeof reply !== "object") continue;
    const html = renderComment(reply, lang);
    if (html) replies.push(html);
    const nested = asArray(reply.replies);
    for (let i = 0; i < nested.length; i += 1) queue.push(nested[i]);
  }
  const repliesHtml = replies.length
    ? '<div class="comment-replies">' + replies.join("") + "</div>"
    : "";
  return '<div class="comment-thread">' + root + repliesHtml + "</div>";
}

/** 评论条目（可追加片段）：与评论区卡片内的条目/回复结构一致；不含外层 section/标题/卡片。 */
export function renderCommentItems(comments, options = {}) {
  const lang = normalizeUiLang(options && typeof options === "object" ? options.lang : options);
  return asArray(comments)
    .filter(function (c) {
      return c && typeof c === "object";
    })
    .map(function (c) {
      return renderCommentThread(c, lang);
    })
    .filter(Boolean)
    .join("");
}

/**
 * 评论区：标题 + 数量 + 卡片；空状态；回复只渲染一层。
 * options.cursor 非空时在卡片后输出“加载更多评论”按钮（JS 渐进增强；
 * 无 JS 时通过 noscript 隐藏，不出现不可用按钮）。
 */
export function renderCommentsSection(comments, stats, lang, options = {}) {
  const l = normalizeUiLang(lang);
  const list = asArray(comments).filter(function (c) {
    return c && typeof c === "object";
  });
  const s = stats && typeof stats === "object" ? stats : {};
  const countValue = s.comments !== null && s.comments !== undefined ? s.comments : list.length;
  const countText = formatCount(countValue, l);
  const countHtml = countText !== null
    ? '<span class="section-count">' + escapeHtml(t(l, "post.commentsSummary", { count: countText })) + "</span>"
    : "";
  const itemsHtml = renderCommentItems(list, { lang: l });
  const emptyHtml =
    '<div class="empty"><p class="empty-title">' + escapeHtml(t(l, "post.commentsEmptyTitle")) +
    '</p><p class="empty-text">' + escapeHtml(t(l, "post.commentsEmptyText")) + "</p></div>";
  const bodyHtml = itemsHtml || emptyHtml;
  const cursor = firstText(options && typeof options === "object" ? options.cursor : "");
  const moreHtml = cursor
    ? '<noscript><style>.comments-more{display:none!important}</style></noscript>' +
      '<div class="load-more comments-more" data-more-wrap data-more-kind="comments">' +
      '<button type="button" data-more-control data-cursor="' + escapeAttr(cursor) + '">' +
      escapeHtml(t(l, "post.commentsMore")) + "</button>" +
      '<p class="load-more-error" data-more-error role="status" aria-live="polite" hidden></p>' +
      "</div>"
    : "";
  return (
    '<section class="comments-section" aria-labelledby="comments-heading">' +
    '<h2 class="section-head" id="comments-heading">' + escapeHtml(t(l, "post.commentsHeading")) + countHtml + "</h2>" +
    '<div class="card comments-list" data-comments-list>' + bodyHtml + "</div>" +
    moreHtml +
    "</section>"
  );
}

/* ============================== 画廊检测 ============================== */
function mediaHasPhoto(media) {
  return asArray(media).some(function (m) {
    if (!m || typeof m !== "object") return false;
    if (m.type === "video") return false;
    return Boolean(safeImageUrl(firstText(m.src)));
  });
}

/** 帖子（含引用帖）是否有可打开灯箱的照片，用于决定是否输出灯箱外壳与脚本。 */
export function postHasGallery(post) {
  const p = post && typeof post === "object" ? post : null;
  if (!p) return false;
  if (mediaHasPhoto(p.media)) return true;
  if (p.shared && typeof p.shared === "object" && mediaHasPhoto(p.shared.media)) return true;
  return false;
}
