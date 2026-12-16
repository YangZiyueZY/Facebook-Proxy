// Facebook data layer for the Cloudflare Worker proxy.
// Pure ESM, no runtime dependencies. All Facebook reads are GET-only.

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Persisted-query IDs observed from the logged-in web client (2026-12-16).
// They can be overridden through env vars if Facebook rotates them.
const GRAPHQL_URL = 'https://www.facebook.com/api/graphql/';
const GRAPHQL_ASBD_ID = '359341';
const SEARCH_PAGINATION_QUERY = 'SearchCometResultsPaginatedResultsQuery';
const SEARCH_PAGINATION_DOC_ID = '30075047865515231';
const PROFILE_PAGINATION_QUERY = 'ProfileCometTimelineFeedRefetchQuery';
const PROFILE_PAGINATION_DOC_ID = '29561801190145173';
const COMMENTS_PAGINATION_QUERY = 'CommentsListComponentsPaginationQuery';
const COMMENTS_PAGINATION_DOC_ID = '28308743072135464';
const PROFILE_CURSOR_PREFIX = 'Cg8Ob3JnYW5pY19jdXJzb3I';

const SEARCH_PAGINATION_EXTRA_VARS = {
  feedLocation: 'SEARCH',
  focusCommentID: null,
  locale: null,
  privacySelectorRenderLocation: 'COMET_STREAM',
  referringStoryRenderLocation: null
};

export const SEARCH_TABS = ['top', 'posts', 'people', 'pages', 'groups', 'videos'];

export class FBError extends Error {
  constructor(statusOrMessage, codeOrOptions, message, authRequired) {
    let opts = {};
    let text = '';
    if (typeof statusOrMessage === 'number') {
      opts = { status: statusOrMessage, code: codeOrOptions, message: message, authRequired: authRequired };
      text = message || codeOrOptions || 'Request failed';
    } else {
      text = String(statusOrMessage == null ? 'Request failed' : statusOrMessage);
      opts = codeOrOptions && typeof codeOrOptions === 'object' ? codeOrOptions : {};
    }
    super(text);
    this.name = 'FBError';
    this.status = Number.isFinite(opts.status) ? opts.status : 502;
    this.code = opts.code || 'UPSTREAM_ERROR';
    this.authRequired = Boolean(opts.authRequired);
    if (opts.cause) this.cause = opts.cause;
  }
}

function normalizeCookie(value) {
  let cookie = String(value == null ? '' : value).replace(/[\r\n]+/g, ' ').trim();
  if (cookie.length >= 2) {
    const first = cookie.charAt(0);
    const last = cookie.charAt(cookie.length - 1);
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) cookie = cookie.slice(1, -1).trim();
  }
  return cookie;
}

export function hasUsableCookie(env) {
  const cookie = normalizeCookie(env && env.FB_COOKIE);
  if (!cookie) return false;
  const parts = cookie.split(';').map(function (part) { return part.trim(); });
  let hasUser = false;
  let hasXs = false;
  for (const part of parts) {
    if (part.indexOf('c_user=') === 0 && part.length > 7) hasUser = true;
    if (part.indexOf('xs=') === 0 && part.length > 3) hasXs = true;
  }
  return hasUser && hasXs;
}

function isFacebookHost(host) {
  const h = String(host || '').toLowerCase();
  return h === 'facebook.com' || h.endsWith('.facebook.com') || h === 'fb.watch' || h === 'fb.com' || h === 'www.fb.com' || h === 'fb.me';
}

function isFacebookUrl(raw) {
  try {
    const u = new URL(String(raw));
    return isFacebookHost(u.hostname);
  } catch (err) {
    return false;
  }
}

export function isAllowedMediaUrl(value) {
  try {
    const u = new URL(String(value));
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    return h === 'fbcdn.net' || h.endsWith('.fbcdn.net');
  } catch (err) {
    return false;
  }
}

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(token) {
  const normalized = String(token || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 ? '='.repeat(4 - (normalized.length % 4)) : '';
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function proxyMediaUrl(absUrl) {
  if (!isAllowedMediaUrl(absUrl)) return '';
  return '/media/' + toBase64Url(String(absUrl));
}

export function decodeMediaToken(token) {
  try {
    const target = fromBase64Url(token);
    return isAllowedMediaUrl(target) ? target : '';
  } catch (err) {
    return '';
  }
}

function decodeHtml(value) {
  return String(value == null ? '' : value).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (match, code) {
    const c = String(code).toLowerCase();
    if (c === 'amp') return '&';
    if (c === 'lt') return '<';
    if (c === 'gt') return '>';
    if (c === 'quot') return '"';
    if (c === 'apos') return "'";
    if (c === 'nbsp') return ' ';
    if (c.charAt(0) === '#') {
      const n = c.charAt(1) === 'x' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
      if (Number.isFinite(n) && n > 0 && n <= 0x10ffff) {
        try { return String.fromCodePoint(n); } catch (err) { return match; }
      }
    }
    return match;
  });
}

function parseAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;
  let m = null;
  while ((m = re.exec(tag))) {
    const key = m[1].toLowerCase();
    if (key === 'meta' || key === 'link' || key === 'script') continue;
    attrs[key] = decodeHtml(m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '');
  }
  return attrs;
}

function parseMeta(html) {
  const text = String(html || '');
  const meta = {};
  const re = /<meta\b[^>]*>/gi;
  let m = null;
  while ((m = re.exec(text))) {
    const attrs = parseAttrs(m[0]);
    const content = attrs.content || '';
    if (attrs.property) meta[attrs.property] = content;
    if (attrs.name) {
      meta['name:' + attrs.name] = content;
      if (!(attrs.name in meta)) meta[attrs.name] = content;
    }
  }
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
  meta.title = titleMatch ? decodeHtml(titleMatch[1]).trim() : '';
  const canonical = /<link\b[^>]*rel=["']canonical["'][^>]*>/i.exec(text);
  if (canonical) {
    const attrs = parseAttrs(canonical[0]);
    if (attrs.href) meta.canonical = attrs.href;
  }
  return meta;
}

function parseJsonScripts(html, markers) {
  const out = [];
  const text = String(html || '');
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m = null;
  while ((m = re.exec(text))) {
    const attrs = m[1] || '';
    if (!/type\s*=\s*["']application\/json["']/i.test(attrs)) continue;
    const body = (m[2] || '').trim();
    if (!body || (body.charAt(0) !== '{' && body.charAt(0) !== '[')) continue;
    if (markers && markers.length && !markers.some(function (marker) { return body.indexOf(marker) !== -1; })) continue;
    try { out.push(JSON.parse(body)); } catch (err) { /* not a valid JSON payload */ }
  }
  return out;
}

function walkObjects(root, visit) {
  const walk = function (value, depth) {
    if (!value || typeof value !== 'object' || depth > 70) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    const stop = visit(value);
    if (stop === true) return;
    const keys = Object.keys(value);
    for (const key of keys) {
      const child = value[key];
      if (child && typeof child === 'object') walk(child, depth + 1);
    }
  };
  walk(root, 0);
}

function firstString() {
  for (let i = 0; i < arguments.length; i += 1) {
    const v = arguments[i];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function asText(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    if (typeof value.text === 'string') return value.text;
    if (typeof value.title === 'string') return value.title;
  }
  return '';
}

function firstText() {
  for (let i = 0; i < arguments.length; i += 1) {
    const s = asText(arguments[i]);
    if (s && s.trim()) return s.trim();
  }
  return '';
}

function toNumOrNull(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  }
  return null;
}

function toIso(value) {
  if (value === null || value === undefined || value === '') return null;
  let ms = NaN;
  if (typeof value === 'number') ms = value > 1e12 ? value : value * 1000;
  else if (typeof value === 'string') {
    if (/^\d+(?:\.\d+)?$/.test(value)) ms = Number(value) > 1e12 ? Number(value) : Number(value) * 1000;
    else ms = Date.parse(value);
  }
  if (!Number.isFinite(ms)) return null;
  try { return new Date(ms).toISOString(); } catch (err) { return null; }
}

const RESERVED_PROFILE_SEGMENTS = new Set([
  'posts', 'post', 'photo', 'photos', 'photo.php', 'watch', 'reel', 'reels', 'videos', 'video', 'share',
  'search', 'settings', 'login', 'login.php', 'permalink.php', 'story.php', 'l.php', 'help', 'policies', 'groups',
  'profile.php', 'pages', 'events', 'marketplace', 'gaming', 'fundraisers', 'messages', 'notifications', 'friends'
]);

function handleFromUrl(rawUrl, id) {
  let parsed = null;
  try { parsed = new URL(String(rawUrl || ''), 'https://www.facebook.com'); } catch (err) { parsed = null; }
  if (parsed && isFacebookHost(parsed.hostname) && parsed.hostname.toLowerCase().endsWith('facebook.com')) {
    const segs = parsed.pathname.split('/').filter(Boolean);
    const first = segs[0] || '';
    if (first === 'groups' && segs[1] && /^[A-Za-z0-9._-]+$/.test(segs[1])) return 'groups/' + segs[1];
    if (segs.length === 1 && /^[A-Za-z0-9._-]+$/.test(first) && !RESERVED_PROFILE_SEGMENTS.has(first.toLowerCase())) return first;
    const qid = parsed.searchParams.get('id');
    if ((first === 'profile.php' || !first) && qid && /^\d+$/.test(qid)) return 'id:' + qid;
  }
  if (id != null && String(id).trim()) return 'id:' + String(id).trim();
  return '';
}

export function profileHrefFromUrl(rawUrl, id) {
  const handle = handleFromUrl(rawUrl, id);
  return handle ? '/u/' + handle : '';
}

function profileUrlFromHandle(handle) {
  const clean = String(handle == null ? '' : handle).trim().replace(/^\/+|\/+$/g, '');
  if (!clean) throw new FBError(400, 'BAD_REQUEST', '缺少主页地址');
  if (/^id:\d+$/.test(clean)) return 'https://www.facebook.com/profile.php?id=' + clean.slice(3);
  if (/^groups\/[A-Za-z0-9._-]+$/.test(clean)) return 'https://www.facebook.com/' + clean + '/';
  if (/^[A-Za-z0-9._-]+$/.test(clean) && !RESERVED_PROFILE_SEGMENTS.has(clean.toLowerCase())) return 'https://www.facebook.com/' + clean;
  throw new FBError(400, 'BAD_REQUEST', '无效的主页地址');
}

function normalizeFacebookUrl(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) throw new FBError(400, 'BAD_REQUEST', '缺少 Facebook 链接');
  if (/^[A-Za-z0-9_-]{6,}$/.test(s) && s.indexOf('.') === -1) return 'https://www.facebook.com/share/p/' + s + '/';
  if (s.charAt(0) === '/') s = 'https://www.facebook.com' + s;
  else if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u = null;
  try { u = new URL(s); } catch (err) { throw new FBError(400, 'BAD_REQUEST', '无法识别的链接'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new FBError(400, 'BAD_REQUEST', '只支持 http/https 链接');
  if (!isFacebookHost(u.hostname)) throw new FBError(400, 'BAD_REQUEST', '只支持 Facebook 链接（facebook.com / fb.watch）');
  u.protocol = 'https:';
  if (u.hostname.toLowerCase().endsWith('facebook.com')) u.hostname = 'www.facebook.com';
  u.hash = '';
  return u.toString();
}

const TRACKING_PARAMS = ['__cft__', '__tn__', 'mibextid', 'rdid', 'share_url', 'sfnsn', 'extid', '_rdr', 'ref', 'refid', 'checkpoint_src'];

function cleanPostUrl(raw) {
  try {
    const u = new URL(String(raw), 'https://www.facebook.com');
    if (u.hostname.toLowerCase().endsWith('facebook.com')) {
      u.protocol = 'https:';
      u.hostname = 'www.facebook.com';
    }
    for (const key of TRACKING_PARAMS) u.searchParams.delete(key);
    u.hash = '';
    return u.toString();
  } catch (err) {
    return String(raw || '');
  }
}

function unwrapLinkUrl(raw) {
  if (!raw) return '';
  try {
    const u = new URL(String(raw));
    const host = u.hostname.toLowerCase();
    if ((host === 'l.facebook.com' || host === 'lm.facebook.com' || (host.endsWith('facebook.com') && u.pathname === '/l.php'))) {
      const target = u.searchParams.get('u');
      if (target) {
        try {
          const decoded = decodeURIComponent(target);
          const inner = new URL(decoded);
          if (inner.protocol === 'http:' || inner.protocol === 'https:') return inner.toString();
        } catch (err) { /* keep original */ }
      }
    }
    return u.toString();
  } catch (err) {
    return '';
  }
}

function httpUrlOrEmpty(raw) {
  try {
    const u = new URL(String(raw));
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
  } catch (err) {
    return '';
  }
}

function mediaHeaders(env) {
  return {
    'user-agent': (env && env.FB_USER_AGENT) || DEFAULT_UA,
    accept: 'image/avif,image/webp,image/apng,image/*,video/*,*/*;q=0.8',
    'accept-language': 'en-US,en;q=0.9',
    referer: 'https://www.facebook.com/',
    'sec-fetch-dest': 'image',
    'sec-fetch-mode': 'no-cors',
    'sec-fetch-site': 'cross-site'
  };
}

function pageHeaders(env, cookie) {
  const headers = {
    'user-agent': (env && env.FB_USER_AGENT) || DEFAULT_UA,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'accept-language': 'en-US,en;q=0.9',
    'sec-fetch-dest': 'document',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'none',
    'sec-fetch-user': '?1',
    'upgrade-insecure-requests': '1'
  };
  if (cookie) headers.cookie = cookie;
  return headers;
}

function mapFetchError(err) {
  if (err instanceof FBError) return err;
  const name = err && err.name ? String(err.name) : '';
  if (name === 'TimeoutError' || name === 'AbortError') {
    return new FBError(504, 'UPSTREAM_TIMEOUT', '请求 Facebook 超时，请稍后重试');
  }
  const detail = err && err.message ? String(err.message).slice(0, 160) : '网络错误';
  return new FBError(502, 'UPSTREAM_ERROR', '无法连接 Facebook（' + detail + '）');
}

function makeTimeout(ms) {
  try {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  } catch (err) { /* ignore */ }
  return undefined;
}

async function fetchUpstream(ctx, url, headers, options) {
  const opts = options || {};
  const env = ctx.env || {};
  const fetchImpl = typeof ctx.fetchImpl === 'function' ? ctx.fetchImpl : fetch;
  const relay = String(env.UPSTREAM_RELAY || '').trim();
  const signal = makeTimeout(opts.timeoutMs || 25000);

  if (relay) {
    const target = relay.indexOf('{url}') !== -1
      ? relay.split('{url}').join(encodeURIComponent(url))
      : relay + (relay.indexOf('?') === -1 ? '?' : '&') + 'u=' + encodeURIComponent(url);
    let res = null;
    try {
      res = await fetchImpl(target, { method: 'GET', headers: headers, redirect: 'follow', signal: signal });
    } catch (err) {
      throw mapFetchError(err);
    }
    return { res: res, finalUrl: url };
  }

  let current = url;
  for (let hop = 0; hop < 6; hop += 1) {
    if (opts.validate) opts.validate(current);
    let res = null;
    try {
      res = await fetchImpl(current, { method: 'GET', headers: headers, redirect: 'manual', signal: signal });
    } catch (err) {
      throw mapFetchError(err);
    }
    if ([301, 302, 303, 307, 308].indexOf(res.status) !== -1) {
      const location = res.headers.get('location');
      if (!location) return { res: res, finalUrl: current };
      try { if (res.body && typeof res.body.cancel === 'function') res.body.cancel().catch(function () {}); } catch (err) { /* ignore */ }
      let next = '';
      try { next = new URL(location, current).toString(); } catch (err) {
        throw new FBError(502, 'UPSTREAM_ERROR', 'Facebook 返回了无效的重定向地址');
      }
      current = next;
      continue;
    }
    return { res: res, finalUrl: current };
  }
  throw new FBError(502, 'UPSTREAM_ERROR', '重定向次数过多');
}

function validatePageTarget(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !isFacebookHost(u.hostname)) throw new Error('bad host');
  } catch (err) {
    throw new FBError(400, 'BAD_REQUEST', '链接跳转到了 Facebook 之外的地址，已阻止');
  }
}

function validateMediaTarget(url) {
  if (!isAllowedMediaUrl(url)) throw new FBError(400, 'BAD_REQUEST', '不支持的媒体地址');
}

async function fetchHtml(ctx, targetUrl, options) {
  const opts = options || {};
  const cookie = opts.cookie ? normalizeCookie(ctx.env && ctx.env.FB_COOKIE) : '';
  const headers = pageHeaders(ctx.env || {}, cookie);
  const result = await fetchUpstream(ctx, targetUrl, headers, {
    validate: validatePageTarget,
    timeoutMs: opts.timeoutMs || 25000
  });
  const res = result.res;
  let html = '';
  try { html = await res.text(); } catch (err) { throw new FBError(502, 'UPSTREAM_ERROR', '读取 Facebook 响应失败'); }
  const status = res.status;
  if (status === 429) throw new FBError(429, 'RATE_LIMITED', 'Facebook 请求过于频繁，请稍后再试');
  if (status === 404) throw new FBError(404, 'NOT_FOUND', 'Facebook 页面不存在或不可见');
  if (status === 401 || status === 403) throw new FBError(401, 'AUTH_REQUIRED', 'Facebook 需要登录，或登录 Cookie 已失效', true);
  if (!res.ok) throw new FBError(502, 'UPSTREAM_ERROR', 'Facebook 返回错误（HTTP ' + status + '）');
  return {
    html: html,
    status: status,
    finalUrl: result.finalUrl,
    loggedOut: res.headers.get('set-login') === 'logged-out',
    cookieSent: Boolean(cookie)
  };
}

export async function fetchMedia(ctx, absUrl, options) {
  const opts = options || {};
  if (!isAllowedMediaUrl(absUrl)) throw new FBError(400, 'BAD_REQUEST', '不支持的媒体地址');
  const headers = mediaHeaders(ctx.env || {});
  if (opts.range) headers.range = String(opts.range);
  const result = await fetchUpstream(ctx, absUrl, headers, {
    validate: validateMediaTarget,
    timeoutMs: opts.timeoutMs || 30000
  });
  const res = result.res;
  if (!res.ok && res.status !== 206) {
    try { if (res.body && typeof res.body.cancel === 'function') res.body.cancel().catch(function () {}); } catch (err) { /* ignore */ }
    const notFound = res.status === 403 || res.status === 404 || res.status === 410;
    throw new FBError(notFound ? 404 : 502, notFound ? 'NOT_FOUND' : 'UPSTREAM_ERROR', notFound ? '媒体不可访问或链接已过期' : '获取媒体失败（HTTP ' + res.status + '）');
  }
  return res;
}

function looksLikeLogin(html, finalUrl) {
  const url = String(finalUrl || '').toLowerCase();
  if (url.indexOf('/login') !== -1 || url.indexOf('checkpoint') !== -1) return true;
  const text = String(html || '');
  const head = text.slice(0, 80000);
  const strongMarkers = [
    'id="loginform"', "id='loginform'", 'id="login_form"', "id='login_form'",
    'name="email"', "name='email'", 'name="pass"', "name='pass'"
  ];
  if (strongMarkers.some(function (marker) { return head.indexOf(marker) !== -1; })) return true;
  const titleMatch = /<title[^>]*>([^<]*)<\/title>/i.exec(head);
  if (!titleMatch) return false;
  const title = decodeHtml(titleMatch[1]).toLowerCase();
  const titleLooksLogin = title.indexOf('log in') !== -1 || title.indexOf('log into') !== -1 ||
    title.indexOf('登录') !== -1 || title.indexOf('登入') !== -1 || title.indexOf('đăng nhập') !== -1 ||
    title.trim() === 'error' || title.trim() === 'facebook';
  if (!titleLooksLogin) return false;
  const hasData = text.indexOf('comet_sections') !== -1 || text.indexOf('timeline_list_feed_units') !== -1 ||
    text.indexOf('serpResponse') !== -1 || text.indexOf('profile_header_renderer') !== -1;
  return !hasData;
}

function countOf(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value));
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    if (/^\d+$/.test(cleaned)) return Number(cleaned);
    return null;
  }
  if (value && typeof value === 'object') {
    if ('count' in value) return countOf(value.count);
    if ('total_count' in value) return countOf(value.total_count);
    if ('value' in value) return countOf(value.value);
  }
  return null;
}

function normalizeAlt(value) {
  const alt = typeof value === 'string' ? value.trim() : '';
  if (!alt) return '';
  const lower = alt.toLowerCase();
  if (alt === '没有照片描述。' || alt === '沒有相片描述。' || lower === 'no photo description available.' || lower === 'no photo description available') return '';
  return alt;
}

function splitStory(raw) {
  let outer = raw;
  let story = raw;
  if (raw && raw.comet_sections && raw.comet_sections.content && raw.comet_sections.content.story) {
    story = raw.comet_sections.content.story;
  } else if (raw && raw.story && typeof raw.story === 'object' && (raw.story.post_id || raw.story.message || raw.story.comet_sections)) {
    outer = raw;
    story = raw.story;
  }
  if (story && story !== raw && story.comet_sections && story.comet_sections.content && story.comet_sections.content.story) {
    outer = story;
    story = story.comet_sections.content.story;
  }
  return { story: story || raw, outer: outer || raw };
}

function collectPostCandidates(roots) {
  const out = [];
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (o.comet_sections && o.post_id && o.comet_sections.content && o.comet_sections.content.story) {
        out.push(o);
        return true;
      }
      return false;
    });
  }
  if (out.length) return out;
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (typeof o.post_id === 'string' && (o.attachments || o.comet_sections) && (o.message || o.actors || o.creation_time)) {
        out.push(o);
        return true;
      }
      return false;
    });
  }
  return out;
}

function candidateScore(raw) {
  const pair = splitStory(raw);
  let score = 0;
  if (extractPostText(pair.story, pair.outer)) score += 3;
  if (Array.isArray(pair.story.attachments) && pair.story.attachments.length) score += 3;
  else if (Array.isArray(pair.outer.attachments) && pair.outer.attachments.length) score += 2;
  if (extractAuthor(pair.story, pair.outer).name) score += 1;
  if (pair.story.creation_time || pair.outer.creation_time) score += 1;
  if (pair.outer.comet_sections && pair.outer.comet_sections.feedback) score += 2;
  return score;
}

function textFromMessage(message) {
  if (!message) return '';
  if (typeof message === 'string') return message;
  if (typeof message.text === 'string') return message.text;
  return '';
}

function extractPostText(story, outer) {
  const values = [
    textFromMessage(story && story.message),
    textFromMessage(outer && outer.message),
    textFromMessage(story && story.comet_sections && story.comet_sections.message && story.comet_sections.message.story && story.comet_sections.message.story.message),
    textFromMessage(story && story.comet_sections && story.comet_sections.message_container && story.comet_sections.message_container.story && story.comet_sections.message_container.story.message),
    textFromMessage(story && story.message_container && story.message_container.story && story.message_container.story.message),
    textFromMessage(outer && outer.comet_sections && outer.comet_sections.content && outer.comet_sections.content.story && outer.comet_sections.content.story.message)
  ];
  let best = '';
  for (const value of values) {
    if (typeof value === 'string' && value.length > best.length) best = value;
  }
  return best.trim();
}

function pickActor(story, outer) {
  const candidates = [
    story && story.actors,
    outer && outer.actors,
    story && story.comet_sections && story.comet_sections.title && story.comet_sections.title.story && story.comet_sections.title.story.actors,
    outer && outer.comet_sections && outer.comet_sections.title && outer.comet_sections.title.story && outer.comet_sections.title.story.actors,
    outer && outer.comet_sections && outer.comet_sections.context_layout && outer.comet_sections.context_layout.story && outer.comet_sections.context_layout.story.comet_sections && outer.comet_sections.context_layout.story.comet_sections.actor_photo && outer.comet_sections.context_layout.story.comet_sections.actor_photo.story && outer.comet_sections.context_layout.story.comet_sections.actor_photo.story.actors
  ];
  for (const arr of candidates) {
    if (Array.isArray(arr) && arr[0] && typeof arr[0] === 'object' && (arr[0].name || arr[0].profile_picture)) return arr[0];
  }
  return null;
}

function pictureUri(picture) {
  if (!picture) return '';
  if (typeof picture === 'string') return picture;
  if (typeof picture.uri === 'string') return picture.uri;
  if (picture.image && typeof picture.image.uri === 'string') return picture.image.uri;
  return '';
}

function extractAuthor(story, outer) {
  const actor = pickActor(story, outer);
  if (!actor) return { id: '', name: '', href: '', avatar: '', url: '' };
  const id = actor.id != null ? String(actor.id) : '';
  const rawUrl = firstString(actor.url, actor.profile_url, id ? 'https://www.facebook.com/profile.php?id=' + id : '');
  let pic = pictureUri(actor.profile_picture) || pictureUri(actor.profile_picture_for_sticky_bar) || pictureUri(actor.profilePicMedium) || pictureUri(actor.profilePicLarge);
  if (!pic) {
    const contextActor = pickActor(
      outer && outer.comet_sections && outer.comet_sections.context_layout && outer.comet_sections.context_layout.story,
      outer
    );
    if (contextActor) pic = pictureUri(contextActor.profile_picture);
  }
  if (!pic) {
    for (const attachment of listAttachments(story, outer)) {
      for (const media of attachmentMediaObjects(attachment)) {
        const owner = media && media.owner;
        if (!owner || typeof owner !== 'object') continue;
        if (owner.name && actor.name && owner.name !== actor.name) continue;
        pic = pictureUri(owner.displayPicture) || pictureUri(owner.profile_picture) || '';
        if (pic) break;
      }
      if (pic) break;
    }
  }
  return {
    id: id,
    name: firstString(actor.name, actor.short_name),
    href: profileHrefFromUrl(rawUrl, id),
    avatar: proxyMediaUrl(pic) || '',
    url: rawUrl
  };
}

function extractGroup(story, outer) {
  const raw = (story && story.target_group) || (outer && outer.target_group);
  if (!raw || typeof raw !== 'object') return null;
  const name = firstString(raw.name, raw.group_name, raw.title);
  if (!name) return null;
  const rawUrl = firstString(raw.url, raw.profile_url, raw.comet_url, raw.id ? 'https://www.facebook.com/groups/' + raw.id : '');
  return { name: name, href: profileHrefFromUrl(rawUrl, raw.id) };
}

function listAttachments(story, outer) {
  const out = [];
  if (story && Array.isArray(story.attachments)) out.push.apply(out, story.attachments);
  if (outer && outer !== story && Array.isArray(outer.attachments)) out.push.apply(out, outer.attachments);
  return out;
}

function attachmentMediaObjects(attachment) {
  const out = [];
  if (!attachment || typeof attachment !== 'object') return out;
  const style = attachment.styles && typeof attachment.styles === 'object' ? attachment.styles.attachment : null;
  const bodies = [];
  if (style && typeof style === 'object') bodies.push(style);
  bodies.push(attachment);
  for (const body of bodies) {
    if (body.media && typeof body.media === 'object') out.push(body.media);
    for (const sub of subattachmentNodes(body)) {
      const media = sub && (sub.media || sub);
      if (media && typeof media === 'object') out.push(media);
    }
  }
  return out;
}

function subattachmentNodes(body) {
  const nodes = [];
  if (!body || typeof body !== 'object') return nodes;
  if (body.all_subattachments && Array.isArray(body.all_subattachments.nodes)) {
    nodes.push.apply(nodes, body.all_subattachments.nodes);
  }
  for (const key of Object.keys(body)) {
    if (key === 'all_subattachments' || key.indexOf('subattachments') === -1) continue;
    const value = body[key];
    if (value && Array.isArray(value.nodes)) nodes.push.apply(nodes, value.nodes);
  }
  return nodes;
}

function primaryVideoInfo(story, outer) {
  for (const attachment of listAttachments(story, outer)) {
    for (const media of attachmentMediaObjects(attachment)) {
      if (media && media.__typename === 'Video' && media.id != null && /^\d+$/.test(String(media.id))) {
        return { id: String(media.id), permalink: firstString(media.permalink_url) };
      }
    }
  }
  return null;
}

function buildVideoMediaMap(roots) {
  const map = new Map();
  for (const root of roots) {
    walkObjects(root, function (o) {
      const id = o.id != null ? String(o.id) : '';
      if (!id) return false;
      const hasPlayback = Boolean(o.videoDeliveryResponseFragment || o.browser_native_hd_url || o.browser_native_sd_url || o.playable_url || o.playable_url_quality_hd);
      if (!hasPlayback) return false;
      const score = (o.videoDeliveryResponseFragment ? 4 : 0) + (o.first_frame_thumbnail ? 2 : 0) + (o.owner ? 1 : 0) + (o.__typename === 'Video' ? 1 : 0);
      const prev = map.get(id);
      if (!prev || score > prev.score) map.set(id, { score: score, media: o });
      return false;
    });
  }
  return map;
}

function enrichVideoMediaForNode(rawNode, videoMap) {
  if (!videoMap || !videoMap.size) return;
  const pair = splitStory(rawNode);
  for (const attachment of listAttachments(pair.story, pair.outer)) {
    for (const media of attachmentMediaObjects(attachment)) {
      if (!media || media.id == null) continue;
      const hit = videoMap.get(String(media.id));
      if (!hit || hit.media === media) continue;
      const full = hit.media;
      const keys = Object.keys(full);
      for (const key of keys) {
        if (media[key] === undefined || media[key] === null) media[key] = full[key];
      }
    }
  }
}

function thumbnailUri(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value.uri === 'string') return value.uri;
  if (value.image && typeof value.image.uri === 'string') return value.image.uri;
  if (value.thumbnail && typeof value.thumbnail === 'string') return value.thumbnail;
  return '';
}

function findVideoUrls(media) {
  const out = [];
  const add = function (value) {
    if (typeof value === 'string' && value && out.indexOf(value) === -1) out.push(value);
  };
  add(media.browser_native_hd_url);
  add(media.browser_native_sd_url);
  add(media.playable_url_quality_hd);
  add(media.playable_url);
  add(media.playable_url_quality_sd);
  add(media.hd_src);
  add(media.sd_src);
  add(media.progressive_url);
  const delivery = media.videoDeliveryResponseFragment && media.videoDeliveryResponseFragment.videoDeliveryResponseResult;
  if (delivery) {
    if (Array.isArray(delivery.progressive_urls)) {
      const items = delivery.progressive_urls.slice().sort(function (a, b) { return progressiveQuality(a) - progressiveQuality(b); });
      for (const item of items) {
        if (item && typeof item === 'object') add(item.progressive_url || item.url);
        else add(item);
      }
    }
    add(delivery.progressive_url);
  }
  if (!out.length) {
    walkObjects(media, function (o) {
      const keys = ['progressive_url', 'playable_url', 'browser_native_hd_url', 'browser_native_sd_url', 'playable_url_quality_hd'];
      for (const key of keys) {
        if (typeof o[key] === 'string') add(o[key]);
      }
      return false;
    });
  }
  return out.filter(isAllowedMediaUrl);
}

function progressiveQuality(item) {
  if (!item || typeof item !== 'object') return 0;
  const meta = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
  let score = 0;
  const labels = [meta.quality, meta.quality_label, meta.label, meta.video_quality].filter(Boolean).join(' ').toLowerCase();
  if (labels.indexOf('hd') !== -1) score += 10;
  if (labels.indexOf('1080') !== -1) score += 8;
  if (labels.indexOf('720') !== -1) score += 5;
  const bitrate = Number(meta.bitrate || meta.bit_rate || 0);
  if (Number.isFinite(bitrate) && bitrate > 0) score += Math.min(4, bitrate / 1000000);
  return score;
}

function addMediaFromObject(media, state, env) {
  if (!media || typeof media !== 'object') return false;
  const typename = media.__typename || '';
  const looksVideo = typename === 'Video' || media.is_playable === true || Boolean(media.videoDeliveryResponseFragment) ||
    Boolean(media.browser_native_hd_url) || Boolean(media.browser_native_sd_url) || Boolean(media.playable_url) ||
    Boolean(media.playable_url_quality_hd) || Boolean(media.playable_url_quality_sd);
  if (looksVideo) {
    const urls = findVideoUrls(media);
    if (!urls.length) return false;
    let source = '';
    for (const url of urls) {
      const proxied = proxyMediaUrl(url);
      if (proxied) { source = proxied; break; }
    }
    if (!source) return false;
    let identity = '';
    if (media.id != null) identity = 'v:id:' + String(media.id);
    else {
      try { const u = new URL(urls[0]); identity = 'v:url:' + u.origin + u.pathname; } catch (err) { identity = 'v:raw:' + urls[0]; }
    }
    const key = identity;
    if (state.seen.has(key)) return true;
    state.seen.add(key);
    const posterRaw = thumbnailUri(media.first_frame_thumbnail) || thumbnailUri(media.preferred_thumbnail) ||
      thumbnailUri(media.thumbnailImage) || thumbnailUri(media.image) || thumbnailUri(media.thumbnail);
    state.media.push({
      type: 'video',
      src: source,
      poster: proxyMediaUrl(posterRaw) || null,
      width: toNumOrNull(media.width) || toNumOrNull(media.original_width),
      height: toNumOrNull(media.height) || toNumOrNull(media.original_height),
      alt: normalizeAlt(media.accessibility_caption || media.alt_text || '')
    });
    return true;
  }
  const isPhoto = typename === 'Photo' || media.__isNode === 'Photo' || Boolean(media.photo_image) || Boolean(media.viewer_image);
  if (!isPhoto) return false;
  let image = null;
  if (media.viewer_image && typeof media.viewer_image.uri === 'string') image = media.viewer_image;
  else if (media.photo_image && typeof media.photo_image.uri === 'string') image = media.photo_image;
  else if (media.image && typeof media.image.uri === 'string') image = media.image;
  if (!image) return false;
  const source = proxyMediaUrl(image.uri);
  if (!source) return false;
  let identity = '';
  if (media.id != null) identity = 'p:id:' + String(media.id);
  else {
    try { const u = new URL(image.uri); identity = 'p:url:' + u.origin + u.pathname; } catch (err) { identity = 'p:raw:' + image.uri; }
  }
  const key = identity;
  if (state.seen.has(key)) return true;
  state.seen.add(key);
  state.media.push({
    type: 'photo',
    src: source,
    poster: null,
    width: toNumOrNull(image.width) || toNumOrNull(media.width) || toNumOrNull(media.original_width),
    height: toNumOrNull(image.height) || toNumOrNull(media.height) || toNumOrNull(media.original_height),
    alt: normalizeAlt(media.accessibility_caption || media.alt_text || '')
  });
  return true;
}

function linkFromBody(body, env) {
  if (!body || typeof body !== 'object') return null;
  const renderer = body.story_attachment_link_renderer && body.story_attachment_link_renderer.attachment
    ? body.story_attachment_link_renderer.attachment
    : null;
  const webLink = body.web_link || (renderer && renderer.web_link) || null;
  let title = firstText(body.title, body.name, body.link_title, body.title_with_entities, renderer && renderer.title, renderer && renderer.title_with_entities, webLink && webLink.title);
  let description = firstText(body.description, body.summary, body.caption, renderer && renderer.description, webLink && webLink.description);
  let rawUrl = firstString(body.url, webLink && webLink.url, renderer && renderer.url, body.link_url);
  if (!title && !description) return null;
  const url = httpUrlOrEmpty(unwrapLinkUrl(rawUrl));
  const mediaObj = body.media || (renderer && renderer.media) || null;
  let imageRaw = '';
  if (mediaObj && typeof mediaObj === 'object') {
    imageRaw = firstString(
      mediaObj.image && mediaObj.image.uri,
      mediaObj.image && mediaObj.image.url,
      thumbnailUri(mediaObj.thumbnail),
      mediaObj.thumbnail_url,
      thumbnailUri(mediaObj.large_share_image),
      mediaObj.large_share_image && mediaObj.large_share_image.uri,
      typeof mediaObj.uri === 'string' ? mediaObj.uri : ''
    );
  }
  if (!imageRaw) {
    imageRaw = firstString(
      body.image && body.image.uri,
      body.image && body.image.url,
      thumbnailUri(body.thumbnail),
      thumbnailUri(body.large_share_image),
      thumbnailUri(renderer && renderer.image),
      renderer && renderer.original_image && renderer.original_image.uri
    );
  }
  return {
    url: url,
    title: title.slice(0, 300),
    description: description.slice(0, 1200),
    image: proxyMediaUrl(imageRaw) || null
  };
}

function extractMediaAndLink(story, outer, env) {
  const attachments = [];
  if (story && Array.isArray(story.attachments)) attachments.push.apply(attachments, story.attachments);
  if (outer && outer !== story && Array.isArray(outer.attachments)) attachments.push.apply(attachments, outer.attachments);
  const state = { media: [], seen: new Set() };
  let link = null;
  for (const attachment of attachments) {
    if (!attachment || typeof attachment !== 'object') continue;
    const bodies = [];
    if (attachment.styles && typeof attachment.styles === 'object') {
      if (attachment.styles.attachment && typeof attachment.styles.attachment === 'object') bodies.push(attachment.styles.attachment);
      else if (attachment.styles.media || attachment.styles.all_subattachments || attachment.styles.title) bodies.push(attachment.styles);
    }
    if (bodies.indexOf(attachment) === -1) bodies.push(attachment);
    for (const body of bodies) {
      const before = state.media.length;
      const subNodes = subattachmentNodes(body);
      if (subNodes.length) {
        for (const sub of subNodes) {
          const media = sub && (sub.media || sub);
          if (media && typeof media === 'object') addMediaFromObject(media, state, env);
        }
      } else if (body.media && typeof body.media === 'object') {
        addMediaFromObject(body.media, state, env);
      }
      if (state.media.length === before) {
        const found = linkFromBody(body, env);
        if (found && !link) link = found;
      }
    }
  }
  return { media: state.media, link: link };
}

function feedbackRoots(story, outer) {
  const roots = [];
  const push = function (value) {
    if (value && typeof value === 'object' && roots.indexOf(value) === -1) roots.push(value);
  };
  if (outer && outer.comet_sections) push(outer.comet_sections.feedback);
  if (story && story.comet_sections) push(story.comet_sections.feedback);
  if (outer && outer.feedback) push(outer.feedback);
  if (story && story.feedback) push(story.feedback);
  if (outer && outer.comet_sections && outer.comet_sections.feedback && outer.comet_sections.feedback.story) push(outer.comet_sections.feedback.story);
  return roots;
}

function findFirstIn(roots, predicate) {
  for (const root of roots) {
    let found = null;
    walkObjects(root, function (o) {
      if (found) return true;
      if (predicate(o)) { found = o; return true; }
      return false;
    });
    if (found) return found;
  }
  return null;
}

function extractStats(story, outer) {
  const roots = feedbackRoots(story, outer);
  let summaryHost = findFirstIn(roots, function (o) {
    const s = o.comet_ufi_summary_and_actions_renderer && o.comet_ufi_summary_and_actions_renderer.feedback;
    return Boolean(s && typeof s === 'object');
  });
  let summary = summaryHost ? summaryHost.comet_ufi_summary_and_actions_renderer.feedback : null;
  if (!summary) {
    summary = findFirstIn(roots, function (o) {
      return o.reaction_count !== undefined && (o.share_count !== undefined || o.comment_rendering_instance !== undefined);
    });
  }
  let reactions = summary ? countOf(summary.reaction_count) : null;
  if (reactions === null && summary) reactions = countOf(summary.i18n_reaction_count);
  const reactionList = [];
  if (summary && summary.top_reactions && Array.isArray(summary.top_reactions.edges)) {
    for (const edge of summary.top_reactions.edges) {
      if (!edge) continue;
      const node = edge.node || {};
      const count = countOf(edge.reaction_count);
      if (count && count > 0) {
        reactionList.push({ name: firstString(node.localized_name, node.name, 'Reaction'), count: count });
      }
    }
  }
  if (reactions === null && reactionList.length) {
    reactions = reactionList.reduce(function (sum, item) { return sum + item.count; }, 0);
  }
  let shares = countOf(summary && summary.share_count);
  if (shares === null) {
    const shareHost = findFirstIn(roots, function (o) { return o.share_count !== undefined && o.share_count !== null; });
    if (shareHost) shares = countOf(shareHost.share_count);
  }
  let comments = summary && summary.comment_rendering_instance && summary.comment_rendering_instance.comments
    ? countOf(summary.comment_rendering_instance.comments.total_count)
    : null;
  if (comments === null) comments = countOf(summary && summary.comment_count);
  if (comments === null) {
    let max = null;
    for (const root of roots) {
      walkObjects(root, function (o) {
        const value = o.comment_rendering_instance && o.comment_rendering_instance.comments
          ? countOf(o.comment_rendering_instance.comments.total_count)
          : null;
        if (value !== null && (max === null || value > max)) max = value;
        return false;
      });
    }
    comments = max;
  }
  return {
    stats: {
      reactions: reactions === undefined ? null : reactions,
      comments: comments === undefined ? null : comments,
      shares: shares === undefined ? null : shares
    },
    reactions: reactionList
  };
}

function parseComment(node, env, level) {
  if (!node || typeof node !== 'object') return null;
  const author = node.author && typeof node.author === 'object' ? node.author : {};
  const text = firstText(node.body && node.body.text, node.message && node.message.text, node.body);
  if (!text) return null;
  const authorId = author.id != null ? String(author.id) : '';
  const authorUrl = firstString(author.url, authorId ? 'https://www.facebook.com/profile.php?id=' + authorId : '');
  let reactions = countOf(node.feedback && node.feedback.reaction_count);
  if (reactions === null && node.feedback && node.feedback.top_reactions && Array.isArray(node.feedback.top_reactions.edges)) {
    let sum = 0;
    for (const edge of node.feedback.top_reactions.edges) {
      const c = edge ? countOf(edge.reaction_count) : null;
      if (c) sum += c;
    }
    reactions = sum;
  }
  const replies = [];
  if (level === 0 && node.feedback && node.feedback.replies_connection && Array.isArray(node.feedback.replies_connection.edges)) {
    for (const edge of node.feedback.replies_connection.edges) {
      const reply = parseComment(edge && edge.node, env, 1);
      if (reply) replies.push(reply);
    }
  }
  return {
    id: String(node.legacy_fbid || node.id || ''),
    author: {
      name: firstString(author.name, 'Facebook user'),
      href: profileHrefFromUrl(authorUrl, authorId),
    avatar: proxyMediaUrl(pictureUri(author.profile_picture) || pictureUri(author.profile_picture_depth_0)) || ''
    },
    text: text,
    createdAt: toIso(node.created_time),
    reactions: reactions === null ? 0 : reactions,
    replies: replies
  };
}

function extractComments(story, outer, env) {
  const roots = feedbackRoots(story, outer);
  const topHost = findFirstIn(roots, function (o) {
    return o.top_level_comments && Array.isArray(o.top_level_comments.edges);
  });
  let edges = topHost ? topHost.top_level_comments.edges : null;
  if (!edges) {
    const listHost = findFirstIn(roots, function (o) {
      return o.comment_rendering_instance_for_feed_location && o.comment_rendering_instance_for_feed_location.comments &&
        Array.isArray(o.comment_rendering_instance_for_feed_location.comments.edges) &&
        o.comment_rendering_instance_for_feed_location.comments.edges.length;
    });
    if (listHost) edges = listHost.comment_rendering_instance_for_feed_location.comments.edges;
  }
  if (!edges) {
    const fallbackHost = findFirstIn(roots, function (o) {
      return o.comments && Array.isArray(o.comments.edges) && o.comments.edges.length &&
        (o.comments.total_count !== undefined || o.comments.page_info !== undefined);
    });
    if (fallbackHost) edges = fallbackHost.comments.edges;
  }
  if (!edges || !edges.length) return [];
  const comments = [];
  const seen = new Set();
  for (const edge of edges) {
    const comment = parseComment(edge && edge.node, env, 0);
    if (!comment) continue;
    const key = comment.id || (comment.author.name + '|' + comment.createdAt + '|' + comment.text);
    if (seen.has(key)) continue;
    seen.add(key);
    comments.push(comment);
    if (comments.length >= 25) break;
  }
  return comments;
}

function feedbackRootForPost(story, outer) {
  if (outer && outer.comet_sections && outer.comet_sections.feedback) return outer.comet_sections.feedback;
  if (story && story.comet_sections && story.comet_sections.feedback) return story.comet_sections.feedback;
  return outer && outer.feedback ? outer.feedback : null;
}

function extractShared(story, outer, env, depth, currentId) {
  if (depth >= 1) return null;
  const candidates = [];
  const push = function (value) { if (value && typeof value === 'object') candidates.push(value); };
  push(story && story.attached_story);
  push(outer && outer.attached_story);
  push(story && story.work_reposted_story);
  push(outer && outer.work_reposted_story);
  if (story && story.comet_sections && story.comet_sections.attached_story) push(story.comet_sections.attached_story.story || story.comet_sections.attached_story);
  if (outer && outer.comet_sections && outer.comet_sections.attached_story) push(outer.comet_sections.attached_story.story || outer.comet_sections.attached_story);
  for (let raw of candidates) {
    if (raw.story && typeof raw.story === 'object' && !raw.post_id && !raw.message && !raw.comet_sections) raw = raw.story;
    if (!raw || typeof raw !== 'object') continue;
    if (!(raw.post_id || raw.message || raw.comet_sections || raw.actors)) continue;
    const rawId = raw.post_id != null ? String(raw.post_id) : '';
    if (rawId && currentId && rawId === currentId) continue;
    const shared = buildPost(raw, env, { includeComments: false, depth: depth + 1 });
    if (shared && shared.id !== currentId && (shared.text || shared.media.length || shared.link || shared.author.name || shared.shared)) return shared;
  }
  return null;
}

function buildPost(rawNode, env, options) {
  const opts = options || {};
  const depth = opts.depth || 0;
  const pair = splitStory(rawNode);
  const story = pair.story;
  const outer = pair.outer;
  if (!story || typeof story !== 'object') return null;
  const id = String((story.post_id != null ? story.post_id : outer.post_id) || '');
  const text = extractPostText(story, outer);
  const author = extractAuthor(story, outer);
  let rawUrl = firstString(
    story.url, story.permalink_url, story.wwwURL,
    outer.permalink_url, outer.url, outer.wwwURL
  );
  if (!rawUrl) {
    const videoInfo = primaryVideoInfo(story, outer);
    if (videoInfo) rawUrl = videoInfo.permalink || ('https://www.facebook.com/reel/' + videoInfo.id + '/');
  }
  if (!rawUrl && id && author.url) rawUrl = author.url.replace(/\/+$/, '') + '/posts/' + id;
  const url = cleanPostUrl(rawUrl);
  const mediaInfo = extractMediaAndLink(story, outer, env);
  const statsInfo = extractStats(story, outer);
  const comments = opts.includeComments ? extractComments(story, outer, env) : [];
  if (statsInfo.stats.comments === null && opts.includeComments) statsInfo.stats.comments = comments.length || null;
  const feedbackId = opts.includeComments ? extractFeedbackId(story, outer) : null;
  const commentsCursor = opts.includeComments ? extractCommentsCursor(story, outer) : null;
  const time = firstPresentNumber(
    outer.creation_time, story.creation_time,
    story.comet_sections && story.comet_sections.timestamp && story.comet_sections.timestamp.story && story.comet_sections.timestamp.story.creation_time,
    outer.comet_sections && outer.comet_sections.timestamp && outer.comet_sections.timestamp.story && outer.comet_sections.timestamp.story.creation_time
  );
  if (!id && !url && !text && !mediaInfo.media.length && !mediaInfo.link && !author.name) return null;
  const post = {
    id: id,
    href: url ? '/post?url=' + encodeURIComponent(url) : (id ? '/p/' + encodeURIComponent(id) : '/'),
    url: url,
    createdAt: toIso(time),
    text: text,
    author: author,
    group: extractGroup(story, outer),
    stats: statsInfo.stats,
    reactions: statsInfo.reactions,
    media: mediaInfo.media,
    link: mediaInfo.link,
    comments: comments,
    feedbackId: feedbackId,
    commentsCursor: commentsCursor,
    shared: null
  };
  if (depth < 1) {
    const shared = extractShared(story, outer, env, depth, id);
    if (shared) post.shared = shared;
  }
  return post;
}

function firstPresentNumber() {
  for (let i = 0; i < arguments.length; i += 1) {
    const v = arguments[i];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) && Number(v) > 0) return Number(v);
  }
  return null;
}

function extractPostIdFromUrl(raw) {
  try {
    const u = new URL(String(raw || ''), 'https://www.facebook.com');
    const segs = u.pathname.split('/').filter(Boolean);
    const first = segs[0] || '';
    if (first === 'reel' || first === 'videos' || first === 'watch') {
      for (let i = 1; i < segs.length; i += 1) if (/^\d+$/.test(segs[i])) return segs[i];
    }
    const postsIndex = segs.indexOf('posts');
    if (postsIndex !== -1) {
      for (let i = segs.length - 1; i > postsIndex; i -= 1) {
        if (/^\d+$/.test(segs[i])) return segs[i];
      }
    }
    for (let i = segs.length - 1; i >= 0; i -= 1) {
      if (/^\d{6,}$/.test(segs[i])) return segs[i];
    }
    const q = u.searchParams;
    const qid = q.get('story_fbid') || q.get('fbid') || (first === 'permalink.php' ? q.get('id') : '');
    if (qid && /^\d+$/.test(qid)) return qid;
  } catch (err) { /* ignore */ }
  return '';
}

function extractVideoIdFromUrl(raw) {
  try {
    const u = new URL(String(raw || ''), 'https://www.facebook.com');
    const segs = u.pathname.split('/').filter(Boolean);
    const first = segs[0] || '';
    if (first === 'reel' || first === 'videos') {
      for (let i = 1; i < segs.length; i += 1) if (/^\d+$/.test(segs[i])) return segs[i];
    }
    const videoIndex = segs.indexOf('videos');
    if (videoIndex !== -1 && segs[videoIndex + 1] && /^\d+$/.test(segs[videoIndex + 1])) return segs[videoIndex + 1];
    const reelIndex = segs.indexOf('reel');
    if (reelIndex !== -1 && segs[reelIndex + 1] && /^\d+$/.test(segs[reelIndex + 1])) return segs[reelIndex + 1];
    const v = u.searchParams.get('v');
    if (v && /^\d+$/.test(v)) return v;
  } catch (err) { /* ignore */ }
  return '';
}

function postFromMeta(meta, finalUrl) {
  const url = cleanPostUrl(firstString(meta['og:url'], meta.canonical, finalUrl));
  const image = proxyMediaUrl(meta['og:image'] || meta['twitter:image'] || '');
  return {
    id: extractPostIdFromUrl(url),
    href: url ? '/post?url=' + encodeURIComponent(url) : '/',
    url: url,
    createdAt: null,
    text: firstString(meta['og:description'], meta.description),
    author: { id: '', name: firstString(meta['og:title'], meta['twitter:title']), href: '', avatar: '', url: '' },
    group: null,
    stats: { reactions: null, comments: null, shares: null },
    reactions: [],
    media: image ? [{ type: 'photo', src: image, poster: null, width: null, height: null, alt: normalizeAlt(meta['og:image:alt'] || '') }] : [],
    link: null,
    comments: [],
    feedbackId: null,
    commentsCursor: null,
    shared: null
  };
}

export function parsePostHtml(html, finalUrl, env) {
  const meta = parseMeta(html);
  const roots = parseJsonScripts(html, ['post_id', 'comet_sections', 'videoDeliveryResponseFragment', 'progressive_url']);
  const candidates = collectPostCandidates(roots);
  const videoMap = buildVideoMediaMap(roots);
  for (const candidate of candidates) enrichVideoMediaForNode(candidate, videoMap);
  const targetRef = firstString(meta['og:url'], meta.canonical, finalUrl);
  const targetId = extractPostIdFromUrl(targetRef);
  const targetVideoId = extractVideoIdFromUrl(targetRef);
  const pfbidTokens = [];
  const pfbidRe = /pfbid[A-Za-z0-9]+/g;
  let pfbidMatch = null;
  while ((pfbidMatch = pfbidRe.exec(String(targetRef || '')))) {
    if (pfbidTokens.indexOf(pfbidMatch[0]) === -1) pfbidTokens.push(pfbidMatch[0]);
  }
  let chosen = null;
  if (candidates.length) {
    let pool = candidates;
    let matching = [];
    if (targetVideoId) {
      matching = candidates.filter(function (node) {
        const pair = splitStory(node);
        const info = primaryVideoInfo(pair.story, pair.outer);
        return Boolean(info && info.id === targetVideoId);
      });
    }
    if (!matching.length && pfbidTokens.length) {
      matching = candidates.filter(function (node) {
        const pair = splitStory(node);
        const urls = [
          pair.story.url, pair.story.permalink_url, pair.story.wwwURL,
          pair.outer.permalink_url, pair.outer.url, pair.outer.wwwURL
        ].filter(Boolean).join(' ');
        return pfbidTokens.some(function (token) { return urls.indexOf(token) !== -1; });
      });
    }
    if (!matching.length && targetId) {
      matching = candidates.filter(function (node) {
        const pair = splitStory(node);
        const nodeId = String((pair.story.post_id != null ? pair.story.post_id : pair.outer.post_id) || '');
        return nodeId === targetId;
      });
    }
    if (matching.length) pool = matching;
    pool = pool.slice().sort(function (a, b) { return candidateScore(b) - candidateScore(a); });
    chosen = pool[0];
  }
  let post = chosen ? buildPost(chosen, env, { includeComments: true, depth: 0 }) : null;
  if (!post) {
    if (looksLikeLogin(html, finalUrl)) {
      throw new FBError(401, 'AUTH_REQUIRED', '该帖子需要登录后查看，请配置有效的 FB_COOKIE', true);
    }
    if (!meta['og:title'] && !meta['og:description'] && !meta['og:image']) {
      throw new FBError(502, 'UPSTREAM_ERROR', '无法解析该 Facebook 帖子，页面结构可能已变化');
    }
    post = postFromMeta(meta, finalUrl);
  } else {
    if (!post.author.name) post.author.name = firstString(meta['og:title'], meta['twitter:title']);
    if (!post.text) post.text = firstString(meta['og:description'], meta.description);
    if (!post.url) post.url = cleanPostUrl(firstString(meta['og:url'], meta.canonical, finalUrl));
    post.href = post.url ? '/post?url=' + encodeURIComponent(post.url) : post.href;
    if (!post.media.length && !post.link && !post.shared) {
      const image = proxyMediaUrl(meta['og:image'] || meta['twitter:image'] || '');
      if (image) post.media.push({ type: 'photo', src: image, poster: null, width: null, height: null, alt: normalizeAlt(meta['og:image:alt'] || '') });
    }
  }
  if (!post) throw new FBError(502, 'UPSTREAM_ERROR', '无法解析该 Facebook 帖子');
  if (!post.text && !post.media.length && !post.link && !post.shared && !post.author.name) {
    if (looksLikeLogin(html, finalUrl)) {
      throw new FBError(401, 'AUTH_REQUIRED', '该帖子需要登录后查看，请配置有效的 FB_COOKIE', true);
    }
    throw new FBError(404, 'NOT_FOUND', '未找到可读取的帖子内容，可能已删除或不可见');
  }
  return post;
}

export async function getPost(ctx, input) {
  const loaded = await loadPostPage(ctx, input);
  return loaded.post;
}

function stripSiteSuffix(title) {
  let text = String(title || '').trim();
  const suffixes = [' | Facebook', ' - Facebook', ' — Facebook', ' · Facebook'];
  for (const suffix of suffixes) {
    if (text.endsWith(suffix)) {
      text = text.slice(0, -suffix.length).trim();
      break;
    }
  }
  return text;
}

function findProfileHeader(roots) {
  let found = null;
  const headerKeys = ['profile_header_renderer', 'page_header_renderer', 'group_header_renderer', 'profile_tile_header_renderer'];
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (found) return true;
      for (const key of headerKeys) {
        const block = o[key];
        if (!block || typeof block !== 'object') continue;
        const candidates = [block.user, block.page, block.group, block.profile, block.actor, block];
        for (const candidate of candidates) {
          if (candidate && typeof candidate === 'object' && (candidate.name || candidate.id) &&
              (candidate.profile_picture || candidate.profilePicLarge || candidate.profile_picture_for_sticky_bar || candidate.cover_photo || candidate.url || candidate.profile_url)) {
            found = candidate;
            return true;
          }
        }
      }
      return false;
    });
    if (found) break;
  }
  if (found) return found;
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (found) return true;
      if ((o.profilePicLarge || o.profile_picture_for_sticky_bar) && (o.name || o.id) &&
          (o.profile_social_context || o.cover_photo || o.profile_picture_for_sticky_bar)) {
        found = o;
        return true;
      }
      return false;
    });
    if (found) break;
  }
  return found;
}

function findBio(roots, header) {
  let bio = firstText(header && header.bio, header && header.profile_bio, header && header.profile_status_text, header && header.status);
  if (bio) return bio;
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (o && o.profile_status_text) {
        const text = firstText(o.profile_status_text);
        if (text) { bio = text; return true; }
      }
      return false;
    });
    if (bio) break;
  }
  return bio;
}

function socialTexts(header) {
  let followersText = null;
  let followingText = null;
  const extras = [];
  const context = header && header.profile_social_context;
  const items = context && Array.isArray(context.content) ? context.content : [];
  for (const item of items) {
    const text = firstText(item && item.text);
    if (!text) continue;
    const uri = String((item && item.uri) || '').toLowerCase();
    if (uri.indexOf('follower') !== -1 && !followersText) followersText = text;
    else if (uri.indexOf('following') !== -1 && !followingText) followingText = text;
    else extras.push(text);
  }
  if (!followersText && extras.length) followersText = extras.shift();
  if (!followingText && extras.length) followingText = extras.shift();
  const groupCount = firstText(header && header.group_member_profiles && header.group_member_profiles.formatted_count_text);
  return {
    followersText: followersText || groupCount || firstText(header && header.followers_text, header && header.followers) || null,
    followingText: followingText || firstText(header && header.following_text, header && header.following) || null
  };
}

function getProfilePhoto(photo) {
  if (!photo || typeof photo !== 'object') return null;
  let image = null;
  if (photo.viewer_image && typeof photo.viewer_image.uri === 'string') image = photo.viewer_image;
  else if (photo.photo_image && typeof photo.photo_image.uri === 'string') image = photo.photo_image;
  else if (photo.image && typeof photo.image.uri === 'string') image = photo.image;
  if (!image) return null;
  const source = proxyMediaUrl(image.uri);
  if (!source) return null;
  return {
    src: source,
    raw: image.uri,
    width: toNumOrNull(image.width) || toNumOrNull(photo.width) || null,
    height: toNumOrNull(image.height) || toNumOrNull(photo.height) || null
  };
}

function extractCover(header) {
  if (!header || typeof header !== 'object') return null;
  const cover = header.cover_photo;
  let raw = '';
  if (cover && typeof cover === 'object') {
    const photo = cover.photo && typeof cover.photo === 'object' ? cover.photo : cover;
    raw = pictureUri(photo.image) || pictureUri(photo.viewer_image) || pictureUri(cover.image);
  }
  if (!raw && header.cover_renderer && typeof header.cover_renderer === 'object') {
    const content = header.cover_renderer.cover_photo_content;
    const photo = content && content.photo ? content.photo : content;
    if (photo) raw = pictureUri(photo.image) || pictureUri(photo.viewer_image);
  }
  return proxyMediaUrl(raw) || null;
}

function extractBioFromHeader(header) {
  if (!header || typeof header !== 'object') return '';
  return firstText(header.bio, header.profile_bio, header.profile_status_text, header.status);
}

function extractCategory(header) {
  if (!header || typeof header !== 'object') return null;
  const delegate = header.delegate_page && typeof header.delegate_page === 'object' ? header.delegate_page : null;
  const values = [header.category_name, header.page_category, header.category, header.category_type, delegate && delegate.category_name];
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (value && typeof value === 'object') {
      const text = firstText(value.name, value.text, value.title);
      if (text) return text;
    }
  }
  return null;
}

function collectProfilePhotos(roots) {
  const photos = [];
  const seen = new Set();
  for (const root of roots) {
    walkObjects(root, function (section) {
      if (!section || section.profile_tile_section_type !== 'PHOTOS') return false;
      walkObjects(section, function (o) {
        if (o && o.__typename === 'Photo' && (o.viewer_image || o.image || o.photo_image)) {
          const photo = getProfilePhoto(o);
          if (photo && !seen.has(photo.raw)) {
            seen.add(photo.raw);
            photos.push({ id: o.id != null ? String(o.id) : '', src: photo.src, width: photo.width, height: photo.height });
          }
        }
        return false;
      });
      return true;
    });
  }
  photos.sort(function (a, b) { return 0; });
  return photos.slice(0, 12);
}

function collectProfilePostNodes(roots) {
  const pinned = [];
  const timeline = [];
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (o.timeline_list_feed_units && Array.isArray(o.timeline_list_feed_units.edges)) {
        for (const edge of o.timeline_list_feed_units.edges) {
          if (edge && edge.node && typeof edge.node === 'object') timeline.push(edge.node);
        }
      }
      if (o.pinned_post_story && typeof o.pinned_post_story === 'object') pinned.push(o.pinned_post_story);
      return false;
    });
  }
  if (pinned.length || timeline.length) return { pinned: pinned, timeline: timeline };
  const fallback = [];
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (o.post_id && o.comet_sections && o.comet_sections.content && o.comet_sections.content.story && (o.creation_time || o.permalink_url)) {
        fallback.push(o);
        return true;
      }
      return false;
    });
  }
  return { pinned: [], timeline: fallback };
}

function buildProfilePosts(nodes, env) {
  const posts = [];
  const seen = new Set();
  for (const node of nodes) {
    if (posts.length >= 12) break;
    const post = buildPost(node, env, { includeComments: false, depth: 0 });
    if (!post) continue;
    const key = post.id || post.url || (post.author.name + '|' + post.text.slice(0, 80));
    if (seen.has(key)) continue;
    seen.add(key);
    posts.push(post);
  }
  return posts;
}

function fallbackProfileUser(meta, finalUrl, handle, env) {
  const rawUrl = cleanPostUrl(firstString(meta['og:url'], meta.canonical, finalUrl));
  const name = stripSiteSuffix(firstString(meta['og:title'], meta.title));
  const avatar = proxyMediaUrl(meta['og:image'] || meta['twitter:image'] || '') || '';
  return {
    id: extractPostIdFromUrl(rawUrl),
    name: name,
    handle: handle,
    href: handle ? '/u/' + handle : '/',
    avatar: avatar,
    cover: null,
    bio: '',
    category: null,
    followersText: null,
    followingText: null,
    verified: false,
    url: rawUrl
  };
}

export function parseProfileHtml(html, finalUrl, env, options) {
  const opts = options || {};
  const meta = parseMeta(html);
  const roots = parseJsonScripts(html, [
    'profile_header_renderer', 'page_header_renderer', 'group_header_renderer',
    'timeline_list_feed_units', 'pinned_post_story', 'profile_tile_sections', 'profile_tile_view', 'post_id'
  ]);
  const header = findProfileHeader(roots);
  const nodeBuckets = collectProfilePostNodes(roots);
  const nodeList = nodeBuckets.pinned.concat(nodeBuckets.timeline);
  let posts = buildProfilePosts(nodeList, env);
  if (!header && !posts.length) {
    if (looksLikeLogin(html, finalUrl)) {
      throw new FBError(401, 'AUTH_REQUIRED', '读取该 Facebook 主页需要有效的登录 Cookie，请配置 FB_COOKIE', true);
    }
    const title = stripSiteSuffix(firstString(meta['og:title'], meta.title));
    if (!title || title === 'Facebook' || title === 'Error' || title === 'Content not found') {
      throw new FBError(404, 'NOT_FOUND', '未找到该 Facebook 主页，可能不存在或不可见');
    }
  }
  let handle = String(opts.handle || '').trim().replace(/^\/+|\/+$/g, '');
  const headerUrl = firstString(header && header.url, header && header.profile_url, header && header.comet_url);
  if (!handle) handle = handleFromUrl(headerUrl || finalUrl, header && header.id);
  let user = null;
  if (header) {
    const id = header.id != null ? String(header.id) : '';
    const rawUrl = cleanPostUrl(firstString(headerUrl, finalUrl));
    const name = firstString(header.name, header.title, stripSiteSuffix(firstString(meta['og:title'], meta.title)));
    const avatarRaw = pictureUri(header.profilePicLarge) || pictureUri(header.profile_picture) ||
      pictureUri(header.profile_picture_for_sticky_bar) || meta['og:image'] || '';
    const social = socialTexts(header);
    if (!handle) handle = handleFromUrl(rawUrl, id);
    user = {
      id: id,
      name: name,
      handle: handle,
      href: handle ? '/u/' + handle : '/',
      avatar: proxyMediaUrl(avatarRaw) || '',
      cover: extractCover(header),
      bio: findBio(roots, header) || '',
      category: extractCategory(header),
      followersText: social.followersText,
      followingText: social.followingText,
      verified: Boolean(header.is_verified || header.verified || header.show_verified_badge_on_profile),
      url: rawUrl
    };
  } else {
    if (!posts.length) posts = [];
    user = fallbackProfileUser(meta, finalUrl, handle, env);
    if (!user.handle) {
      user.handle = handleFromUrl(user.url || finalUrl, user.id);
      if (user.handle) user.href = '/u/' + user.handle;
    }
  }
  if (!user.name) user.name = firstString(meta['og:title'], meta.title, 'Facebook');
  const photos = collectProfilePhotos(roots);
  const cursor = extractProfileTimelineCursor(roots);
  return { user: user, posts: posts, photos: photos, cursor: cursor || null };
}

export async function getProfile(ctx, handle) {
  const cleanHandle = String(handle == null ? '' : handle).trim().replace(/^\/+|\/+$/g, '');
  const target = profileUrlFromHandle(cleanHandle);
  const result = await fetchHtml(ctx, target, { cookie: true });
  return parseProfileHtml(result.html, result.finalUrl, ctx.env || {}, { handle: cleanHandle });
}

function kindFromRole(role) {
  const r = String(role || '').toUpperCase();
  if (!r || r.indexOf('HCM_') === 0) return '';
  if (r.indexOf('GROUP') !== -1) return 'group';
  if (r.indexOf('PAGE') !== -1) return 'page';
  if (r.indexOf('USER') !== -1 || r.indexOf('PEOPLE') !== -1) return 'user';
  return '';
}

function searchProfileFromProfile(profile, role) {
  if (!profile || typeof profile !== 'object') return null;
  const id = profile.id != null ? String(profile.id) : '';
  const rawUrl = firstString(profile.url, profile.profile_url, profile.comet_url, profile.mobileUrl, id ? 'https://www.facebook.com/profile.php?id=' + id : '');
  let href = profileHrefFromUrl(rawUrl, id);
  if (!href && id) href = '/u/id:' + id;
  const name = firstString(profile.name, profile.title);
  if (!name && !id) return null;
  const avatarRaw = pictureUri(profile.profile_picture) || pictureUri(profile.typeaheadProfilePicture) ||
    pictureUri(profile.profilePicMedium) || pictureUri(profile.profilePicLarge);
  const typename = String(profile.__typename || '');
  let kind = kindFromRole(role);
  if (href.indexOf('/u/groups/') === 0) kind = 'group';
  else if (typename === 'Group') kind = 'group';
  else if (typename === 'Page') kind = 'page';
  if (!kind) kind = 'user';
  const categoryText = profile.category_name || (profile.category && (profile.category.name || profile.category.text)) || '';
  const snippetText = firstText(profile.primary_snippet_text_with_entities, profile.primary_snippet_text);
  const subtitle = firstString(
    asText(profile.bio), asText(profile.description), asText(categoryText), asText(profile.category_type),
    snippetText, asText(profile.work_info), asText(profile.social_context)
  );
  return { id: id, name: name, href: href, avatar: proxyMediaUrl(avatarRaw) || '', kind: kind, subtitle: subtitle };
}

function addSearchPost(story, state, env) {
  if (!story || typeof story !== 'object') return;
  const post = buildPost(story, env, { includeComments: false, depth: 0 });
  if (!post) return;
  const key = post.id || post.url || (post.author.name + '|' + post.text.slice(0, 80));
  if (state.postKeys.has(key)) return;
  state.postKeys.add(key);
  state.posts.push(post);
}

function visitSearchValue(value, role, state, env) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) visitSearchValue(item, role, state, env);
    return;
  }
  const typename = String(value.__typename || '');
  if (typename === 'SearchProfileViewModel') {
    const sp = searchProfileFromProfile(value.profile, role);
    if (sp) {
      const key = sp.id || sp.href || sp.name;
      if (!state.profileKeys.has(key)) {
        state.profileKeys.add(key);
        state.profiles.push(sp);
      }
    }
    return;
  }
  if (typename === 'SearchPostViewModel' || typename === 'SearchNativeVideoViewModel') {
    const story = value.story || (value.click_model && value.click_model.story) ||
      (value.video_click_model && value.video_click_model.story) || null;
    if (story) addSearchPost(story, state, env);
    return;
  }
  if (typename.indexOf('Search') !== -1 && value.story && typeof value.story === 'object' &&
      (value.story.post_id || value.story.comet_sections)) {
    addSearchPost(value.story, state, env);
    return;
  }
  if (value.__isFeedUnit && value.post_id && value.comet_sections) {
    addSearchPost(value, state, env);
    return;
  }
  const keys = Object.keys(value);
  for (const key of keys) {
    const child = value[key];
    if (child && typeof child === 'object') visitSearchValue(child, role, state, env);
  }
}

export function parseSearchHtml(html, tab, env, query) {
  const roots = parseJsonScripts(html, ['serpResponse']);
  const state = createSearchState();
  let sawSerp = false;
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (o.serpResponse && typeof o.serpResponse === 'object' && o.serpResponse.results) {
        if (addSearchSerpResults(o.serpResponse, state, env)) sawSerp = true;
        return true;
      }
      return false;
    });
  }
  if (!sawSerp) {
    if (looksLikeLogin(html, '')) throw new FBError(401, 'AUTH_REQUIRED', 'Facebook 登录 Cookie 无效或已过期，请更新 FB_COOKIE', true);
    throw new FBError(502, 'UPSTREAM_ERROR', '无法解析 Facebook 搜索结果，页面结构可能已变化');
  }
  return {
    query: String(query || ''),
    tab: tab,
    posts: state.posts,
    profiles: state.profiles,
    cursor: state.hasMore ? state.cursor : null
  };
}

export async function search(ctx, query, options) {
  const opts = options || {};
  const q = String(query == null ? '' : query).trim();
  if (!q) throw new FBError(400, 'BAD_REQUEST', '缺少搜索关键词');
  const tab = SEARCH_TABS.indexOf(opts.tab) !== -1 ? opts.tab : 'top';
  if (!hasUsableCookie(ctx.env || {})) {
    throw new FBError(401, 'AUTH_REQUIRED', '搜索需要配置有效的 Facebook 登录 Cookie（FB_COOKIE）', true);
  }
  const target = 'https://www.facebook.com/search/' + tab + '?q=' + encodeURIComponent(q);
  let result = null;
  try {
    result = await fetchHtml(ctx, target, { cookie: true });
  } catch (err) {
    if (err instanceof FBError && err.status === 404) {
      throw new FBError(401, 'AUTH_REQUIRED', 'Facebook 登录 Cookie 无效或已过期，请更新 FB_COOKIE', true);
    }
    throw err;
  }
  if (result.loggedOut || looksLikeLogin(result.html, result.finalUrl)) {
    throw new FBError(401, 'AUTH_REQUIRED', 'Facebook 登录 Cookie 无效或已过期，请更新 FB_COOKIE', true);
  }
  const env = ctx.env || {};
  const initialPage = parseSearchHtml(result.html, tab, env, q);
  const cursor = String(opts.cursor || '');
  if (!cursor) return initialPage;
  const auth = extractPageAuth(result.html, env);
  const initialVars = extractQueryPreloaderVariables(result.html, 'SearchCometResultsInitialResultsQuery');
  if (!initialVars) throw new FBError(502, 'UPSTREAM_ERROR', '无法从搜索页提取翻页参数，页面结构可能已变化');
  const variables = searchPaginationVariables(initialVars, cursor);
  const gql = await postFacebookGraphql(ctx, auth, {
    queryName: SEARCH_PAGINATION_QUERY,
    docId: env.FB_SEARCH_DOC_ID || SEARCH_PAGINATION_DOC_ID,
    variables: variables,
    referer: target
  });
  return parseSearchParts(gql.parts, tab, env, q);
}


/* ------------------------------------------------------------------ */
/* Pagination via Facebook's persisted GraphQL queries                  */
/* ------------------------------------------------------------------ */

function cookieValue(cookieHeader, name) {
  const parts = String(cookieHeader || '').split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.indexOf(name + '=') === 0) {
      return trimmed.slice(name.length + 1).replace(/[\r\n]+/g, ' ').trim();
    }
  }
  return '';
}

function stripForLoopPrefix(text) {
  let value = String(text == null ? '' : text).trim();
  if (value.indexOf('for (;;);') === 0) return value.slice(9).trim();
  if (value.indexOf('for(;;);') === 0) return value.slice(8).trim();
  return value;
}

function extractBalancedJson(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function parseJsonStreamParts(text) {
  const source = stripForLoopPrefix(text);
  const parts = [];
  let cursor = 0;
  while (cursor < source.length && parts.length < 40) {
    const ch = source.charAt(cursor);
    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t') { cursor += 1; continue; }
    if (ch !== '{') {
      const next = source.indexOf('{', cursor);
      if (next === -1) break;
      cursor = next;
    }
    const raw = extractBalancedJson(source, cursor);
    if (!raw) break;
    try { parts.push(JSON.parse(raw)); } catch (err) { break; }
    cursor += raw.length;
  }
  return parts;
}

function tokenValuesAfter(html, marker) {
  const out = [];
  const source = String(html || '');
  let from = 0;
  while (true) {
    const index = source.indexOf(marker, from);
    if (index === -1) break;
    const start = index + marker.length;
    const end = source.indexOf('"', start);
    if (end === -1) break;
    const value = source.slice(start, end);
    if (value && out.indexOf(value) === -1) out.push(value);
    from = end + 1;
  }
  return out;
}

function firstRegexGroup(text, regex) {
  const match = regex.exec(String(text || ''));
  return match ? match[1] : '';
}

function extractPageAuth(html, env) {
  const source = String(html || '');
  const cookieHeader = normalizeCookie(env && env.FB_COOKIE);
  const dtsgList = tokenValuesAfter(source, '["DTSGInitialData",[],{"token":"');
  const lsdList = tokenValuesAfter(source, '["LSD",[],{"token":"');
  const dtsg = dtsgList[0] || '';
  let sum = 0;
  for (let i = 0; i < dtsg.length; i += 1) sum += dtsg.charCodeAt(i);
  const jazoest = dtsg ? '2' + String(sum) : '';
  let efPage = '';
  const efRe = /"ef_page":"([^"]+)"/g;
  let efMatch = null;
  while ((efMatch = efRe.exec(source))) {
    if (efMatch[1] && efMatch[1] !== 'null') { efPage = efMatch[1]; break; }
  }
  const rev = firstRegexGroup(source, /"server_revision":([0-9]+)/) || firstRegexGroup(source, /"__rev":([0-9]+)/);
  const spinR = firstRegexGroup(source, /"__spin_r":([0-9]+)/) || rev;
  return {
    cUser: cookieValue(cookieHeader, 'c_user'),
    dtsg: dtsg,
    jazoest: jazoest,
    lsdList: lsdList,
    lsd: lsdList[0] || '',
    haste: firstRegexGroup(source, /"haste_session":"([^"]+)"/),
    hsi: firstRegexGroup(source, /"hsi":"([^"]+)"/),
    rev: rev,
    spinR: spinR,
    spinT: firstRegexGroup(source, /"__spin_t":([0-9]+)/),
    spinB: firstRegexGroup(source, /"__spin_b":"([^"]+)"/) || 'trunk',
    efPage: efPage
  };
}

function extractQueryPreloaderVariables(html, queryName) {
  const source = String(html || '');
  const needle = '"queryName":"' + queryName + '"';
  let from = 0;
  while (true) {
    const index = source.indexOf(needle, from);
    if (index === -1) break;
    const varKey = source.lastIndexOf('"variables":', index);
    if (varKey !== -1 && index - varKey < 80000) {
      const brace = source.indexOf('{', varKey);
      if (brace !== -1 && brace < index) {
        const raw = extractBalancedJson(source, brace);
        if (raw) {
          try { return JSON.parse(raw); } catch (err) { /* try the next occurrence */ }
        }
      }
    }
    from = index + needle.length;
  }
  return null;
}

function graphqlErrorFromParts(parts) {
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    if (part.error === undefined && !part.errorSummary && !(Array.isArray(part.errors) && part.errors.length)) continue;
    const pieces = [];
    if (part.error !== undefined) pieces.push('error ' + String(part.error));
    if (part.errorSummary) pieces.push(String(part.errorSummary));
    if (part.errorDescription) pieces.push(String(part.errorDescription));
    if (Array.isArray(part.errors)) {
      for (const item of part.errors.slice(0, 2)) {
        if (item && item.message) pieces.push(String(item.message));
        else if (typeof item === 'string') pieces.push(item);
      }
    }
    return {
      code: part.error !== undefined ? Number(part.error) : null,
      message: pieces.join(' / ').slice(0, 300) || 'GraphQL error'
    };
  }
  return null;
}

function randomBase36(length) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < length; i += 1) out += chars.charAt(Math.floor(Math.random() * chars.length));
  return out;
}

async function postFacebookGraphql(ctx, auth, options) {
  if (!auth || !auth.dtsg || !auth.lsdList || !auth.lsdList.length) {
    throw new FBError(502, 'UPSTREAM_ERROR', '无法从 Facebook 页面提取 GraphQL 凭据，页面结构可能已变化');
  }
  const env = ctx.env || {};
  const fetchImpl = typeof ctx.fetchImpl === 'function' ? ctx.fetchImpl : fetch;
  const candidates = auth.lsdList;
  let lastError = null;
  for (let attempt = 0; attempt < candidates.length; attempt += 1) {
    const lsd = candidates[attempt];
    const form = new URLSearchParams();
    form.set('av', auth.cUser);
    form.set('__aaid', '0');
    form.set('__user', auth.cUser);
    form.set('__a', '1');
    form.set('__req', '1' + randomBase36(1));
    if (auth.haste) form.set('__hs', auth.haste);
    form.set('dpr', '3');
    form.set('__ccg', 'EXCELLENT');
    if (auth.rev) form.set('__rev', auth.rev);
    form.set('__s', randomBase36(6) + ':' + randomBase36(6) + ':' + randomBase36(6));
    if (auth.hsi) form.set('__hsi', auth.hsi);
    form.set('__comet_req', '15');
    form.set('fb_dtsg', auth.dtsg);
    form.set('jazoest', auth.jazoest);
    form.set('lsd', lsd);
    if (auth.spinR) form.set('__spin_r', auth.spinR);
    form.set('__spin_b', auth.spinB || 'trunk');
    if (auth.spinT) form.set('__spin_t', auth.spinT);
    if (auth.efPage) form.set('__crn', 'comet.fbweb.' + auth.efPage);
    form.set('fb_api_caller_class', 'RelayModern');
    form.set('fb_api_req_friendly_name', options.queryName);
    form.set('server_timestamps', 'true');
    form.set('variables', JSON.stringify(options.variables));
    form.set('doc_id', String(options.docId));

    const headers = {
      'user-agent': (env && env.FB_USER_AGENT) || DEFAULT_UA,
      accept: '*/*',
      'accept-language': 'en-US,en;q=0.9',
      'content-type': 'application/x-www-form-urlencoded',
      origin: 'https://www.facebook.com',
      referer: options.referer || 'https://www.facebook.com/',
      'x-fb-lsd': lsd,
      'x-asbd-id': GRAPHQL_ASBD_ID,
      'x-fb-friendly-name': options.queryName,
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      cookie: normalizeCookie(env.FB_COOKIE)
    };

    let response = null;
    try {
      response = await fetchImpl(GRAPHQL_URL, { method: 'POST', headers: headers, body: form.toString(), redirect: 'manual', signal: makeTimeout(25000) });
    } catch (err) {
      throw mapFetchError(err);
    }
    let text = '';
    try { text = await response.text(); } catch (err) { throw new FBError(502, 'UPSTREAM_ERROR', '读取 Facebook GraphQL 响应失败'); }
    if (response.status === 401 || response.status === 403) {
      throw new FBError(401, 'AUTH_REQUIRED', 'Facebook GraphQL 需要登录，登录 Cookie 可能已失效', true);
    }
    if (response.status === 429) throw new FBError(429, 'RATE_LIMITED', 'Facebook 请求过于频繁，请稍后再试');
    if (response.status !== 200) throw new FBError(502, 'UPSTREAM_ERROR', 'Facebook GraphQL 返回错误（HTTP ' + response.status + '）');
    const parts = parseJsonStreamParts(text);
    if (!parts.length) throw new FBError(502, 'UPSTREAM_ERROR', 'Facebook GraphQL 响应无法解析');
    const errorInfo = graphqlErrorFromParts(parts);
    if (!errorInfo) return { parts: parts, lsd: lsd, raw: text };
    lastError = errorInfo;
    if ((errorInfo.code === 1357032 || errorInfo.code === 1357054) && attempt < candidates.length - 1) continue;
    throw new FBError(502, 'UPSTREAM_ERROR', 'Facebook GraphQL 请求失败（' + errorInfo.message + '）');
  }
  throw new FBError(502, 'UPSTREAM_ERROR', 'Facebook GraphQL 请求失败（' + (lastError ? lastError.message : '无可用 LSD 令牌') + '）');
}

/* ----------------------------- search ----------------------------- */

function createSearchState() {
  return { posts: [], profiles: [], postKeys: new Set(), profileKeys: new Set(), cursor: null, hasMore: false };
}

function addSearchSerpResults(serp, state, env) {
  if (!serp || typeof serp !== 'object') return false;
  const results = serp.results;
  if (!results || typeof results !== 'object') return false;
  if (Array.isArray(results.edges)) {
    for (const edge of results.edges) {
      if (!edge) continue;
      const role = edge.node && edge.node.role ? edge.node.role : '';
      if (edge.rendering_strategy) visitSearchValue(edge.rendering_strategy, role, state, env);
    }
  }
  if (results.page_info && typeof results.page_info === 'object') {
    const pageInfo = results.page_info;
    if (pageInfo.end_cursor) state.cursor = String(pageInfo.end_cursor);
    state.hasMore = Boolean(pageInfo.has_next_page);
    if (!state.hasMore) state.cursor = null;
  }
  return true;
}

function searchPaginationVariables(initialVars, cursor) {
  const source = initialVars && typeof initialVars === 'object' ? initialVars : {};
  const vars = {};
  for (const key of Object.keys(source)) {
    if (key !== 'cursor') vars[key] = source[key];
  }
  for (const key of Object.keys(SEARCH_PAGINATION_EXTRA_VARS)) {
    if (!(key in vars)) vars[key] = SEARCH_PAGINATION_EXTRA_VARS[key];
  }
  vars.count = 5;
  vars.allow_streaming = false;
  vars.cursor = cursor;
  return vars;
}

function parseSearchParts(parts, tab, env, query) {
  const state = createSearchState();
  let sawSerp = false;
  for (const part of parts) {
    if (!part || !part.data || typeof part.data !== 'object') continue;
    walkObjects(part.data, function (o) {
      if (o.serpResponse && typeof o.serpResponse === 'object') {
        if (addSearchSerpResults(o.serpResponse, state, env)) sawSerp = true;
        return true;
      }
      return false;
    });
  }
  if (!sawSerp) throw new FBError(502, 'UPSTREAM_ERROR', '无法解析 Facebook 搜索翻页响应，页面结构可能已变化');
  return {
    query: String(query || ''),
    tab: tab,
    posts: state.posts,
    profiles: state.profiles,
    cursor: state.hasMore ? state.cursor : null
  };
}

/* ----------------------------- profile ---------------------------- */

function extractProfileTimelineCursor(roots) {
  let found = null;
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (found) return true;
      const pageInfo = o.page_info;
      if (pageInfo && typeof pageInfo === 'object' && pageInfo.end_cursor && pageInfo.has_next_page !== false &&
          String(pageInfo.end_cursor).indexOf(PROFILE_CURSOR_PREFIX) === 0) {
        found = String(pageInfo.end_cursor);
        return true;
      }
      return false;
    });
    if (found) break;
  }
  return found;
}

function profilePaginationVariables(initialVars, id, cursor) {
  const vars = {
    afterTime: null,
    beforeTime: null,
    count: 3,
    cursor: cursor,
    feedLocation: 'TIMELINE',
    feedbackSource: 0,
    focusCommentID: null,
    memorializedSplitTimeFilter: null,
    omitPinnedPost: true,
    postedBy: initialVars && initialVars.postedBy ? initialVars.postedBy : { group: 'OWNER' },
    privacy: null,
    privacySelectorRenderLocation: 'COMET_STREAM',
    referringStoryRenderLocation: null,
    renderLocation: 'timeline',
    run_with_continuation_key: true,
    scale: 3,
    stream_count: 1,
    taggedInOnly: null,
    trackingCode: null,
    useDefaultActor: false,
    id: String(id)
  };
  if (initialVars && typeof initialVars === 'object') {
    for (const key of Object.keys(initialVars)) {
      if (key.indexOf('__relay_internal__pv__') === 0 && !(key in vars)) vars[key] = initialVars[key];
    }
  }
  return vars;
}

function parseProfileTimelineParts(parts, env) {
  const nodes = [];
  let nextCursor = null;
  let hasMore = false;
  for (const part of parts) {
    if (!part || !part.data || typeof part.data !== 'object') continue;
    const data = part.data;
    if (data.page_info && typeof data.page_info === 'object') {
      if (data.page_info.end_cursor) nextCursor = String(data.page_info.end_cursor);
      hasMore = Boolean(data.page_info.has_next_page);
    }
    const node = data.node;
    if (node && typeof node === 'object') {
      if (node.timeline_list_feed_units && Array.isArray(node.timeline_list_feed_units.edges)) {
        for (const edge of node.timeline_list_feed_units.edges) {
          if (edge && edge.node && typeof edge.node === 'object') nodes.push(edge.node);
        }
        const pageInfo = node.timeline_list_feed_units.page_info;
        if (pageInfo && typeof pageInfo === 'object') {
          if (pageInfo.end_cursor) nextCursor = String(pageInfo.end_cursor);
          hasMore = Boolean(pageInfo.has_next_page);
        }
      } else if (node.post_id && node.comet_sections) {
        nodes.push(node);
      }
    }
    if (data.timeline_list_feed_units && Array.isArray(data.timeline_list_feed_units.edges)) {
      for (const edge of data.timeline_list_feed_units.edges) {
        if (edge && edge.node && typeof edge.node === 'object') nodes.push(edge.node);
      }
    }
  }
  const posts = buildProfilePosts(nodes, env);
  return { posts: posts, cursor: hasMore ? nextCursor : null };
}

export async function getProfilePosts(ctx, handle, options) {
  const opts = options || {};
  const cursor = String(opts.cursor || '');
  if (!cursor) throw new FBError(400, 'BAD_REQUEST', '缺少主页翻页游标');
  const env = ctx.env || {};
  const cleanHandle = String(handle == null ? '' : handle).trim().replace(/^\/+|\/+$/g, '');
  const target = profileUrlFromHandle(cleanHandle);
  const result = await fetchHtml(ctx, target, { cookie: true });
  const profile = parseProfileHtml(result.html, result.finalUrl, env, { handle: cleanHandle });
  const userId = profile.user && profile.user.id ? String(profile.user.id) : '';
  if (!userId) throw new FBError(502, 'UPSTREAM_ERROR', '无法从主页页面读取用户 ID');
  const auth = extractPageAuth(result.html, env);
  const initialVars = extractQueryPreloaderVariables(result.html, 'ProfileCometTimelineFeedQuery') || {};
  const variables = profilePaginationVariables(initialVars, userId, cursor);
  const gql = await postFacebookGraphql(ctx, auth, {
    queryName: PROFILE_PAGINATION_QUERY,
    docId: env.FB_PROFILE_DOC_ID || PROFILE_PAGINATION_DOC_ID,
    variables: variables,
    referer: result.finalUrl || target
  });
  return parseProfileTimelineParts(gql.parts, env);
}

/* ----------------------------- comments --------------------------- */

function extractFeedbackId(story, outer) {
  const direct = [outer && outer.feedback && outer.feedback.id, story && story.feedback && story.feedback.id];
  for (const value of direct) {
    if (typeof value === 'string' && value.indexOf('ZmVlZGJhY2s6') === 0) return value;
  }
  const roots = feedbackRoots(story, outer);
  let found = null;
  for (const root of roots) {
    walkObjects(root, function (o) {
      if (found) return true;
      if (typeof o.id === 'string' && o.id.indexOf('ZmVlZGJhY2s6') === 0) { found = o.id; return true; }
      return false;
    });
    if (found) return found;
  }
  return null;
}

function extractCommentsCursor(story, outer) {
  const roots = feedbackRoots(story, outer);
  let best = null;
  for (const root of roots) {
    walkObjects(root, function (o) {
      const candidates = [];
      if (o.comment_rendering_instance_for_feed_location && o.comment_rendering_instance_for_feed_location.comments) {
        candidates.push(o.comment_rendering_instance_for_feed_location.comments);
      }
      if (o.top_level_comments && Array.isArray(o.top_level_comments.edges) && o.top_level_comments.page_info) {
        candidates.push(o.top_level_comments);
      }
      if (o.comments && Array.isArray(o.comments.edges) && o.comments.page_info) candidates.push(o.comments);
      for (const comments of candidates) {
        const pageInfo = comments.page_info;
        if (!pageInfo || typeof pageInfo !== 'object') continue;
        if (!pageInfo.end_cursor || pageInfo.has_next_page === false) continue;
        const total = typeof comments.total_count === 'number' ? comments.total_count : 0;
        if (!best || total > best.total) best = { total: total, cursor: String(pageInfo.end_cursor) };
      }
      return false;
    });
  }
  return best ? best.cursor : null;
}

function commentsPaginationVariables(feedbackId, cursor) {
  return {
    commentsAfterCount: -1,
    commentsAfterCursor: cursor,
    commentsBeforeCount: null,
    commentsBeforeCursor: null,
    commentsIntentToken: null,
    feedLocation: 'POST_PERMALINK_DIALOG',
    focusCommentID: null,
    scale: 3,
    targetDialect: null,
    useDefaultActor: false,
    id: feedbackId,
    __relay_internal__pv__CometUFICommentAutoTranslationTyperelayprovider: 'AUTO_TRANSLATE',
    __relay_internal__pv__IsWorkUserrelayprovider: false,
    __relay_internal__pv__CometUFICommentAvatarStickerAnimatedImagerelayprovider: false,
    __relay_internal__pv__CometUFICommentActionLinksRewriteEnabledrelayprovider: true,
    __relay_internal__pv__CometUFICommentActionLinkStableIDsrelayprovider: false,
    __relay_internal__pv__ShowWorkplaceAgentAttributionrelayprovider: false
  };
}

function parseCommentsParts(parts, env) {
  const state = { comments: [], seen: new Set(), cursor: null, hasMore: false };
  const consume = function (comments) {
    if (!comments || typeof comments !== 'object') return;
    if (Array.isArray(comments.edges)) {
      for (const edge of comments.edges) {
        const comment = parseComment(edge && edge.node, env, 0);
        if (!comment) continue;
        const key = comment.id || (comment.author.name + '|' + comment.createdAt + '|' + comment.text);
        if (state.seen.has(key)) continue;
        state.seen.add(key);
        state.comments.push(comment);
      }
    }
    const pageInfo = comments.page_info;
    if (pageInfo && typeof pageInfo === 'object') {
      if (pageInfo.end_cursor) state.cursor = String(pageInfo.end_cursor);
      state.hasMore = Boolean(pageInfo.has_next_page);
    }
  };
  for (const part of parts) {
    if (!part || !part.data || typeof part.data !== 'object') continue;
    walkObjects(part.data, function (o) {
      if (o.comment_rendering_instance_for_feed_location && o.comment_rendering_instance_for_feed_location.comments) {
        consume(o.comment_rendering_instance_for_feed_location.comments);
        return true;
      }
      if (o.comments && Array.isArray(o.comments.edges) && o.comments.page_info && o.comments.total_count !== undefined) {
        consume(o.comments);
        return true;
      }
      return false;
    });
  }
  return { comments: state.comments, cursor: state.hasMore ? state.cursor : null };
}

function resolvePostTarget(input) {
  const args = input || {};
  if (args.shareCode) {
    const code = String(args.shareCode).trim();
    if (!/^[A-Za-z0-9_-]+$/.test(code)) throw new FBError(400, 'BAD_REQUEST', '无效的分享短码');
    return 'https://www.facebook.com/share/p/' + encodeURIComponent(code) + '/';
  }
  if (args.url) return normalizeFacebookUrl(args.url);
  throw new FBError(400, 'BAD_REQUEST', '缺少 Facebook 帖子链接');
}

async function loadPostPage(ctx, input) {
  const target = resolvePostTarget(input);
  const result = await fetchHtml(ctx, target, { cookie: true });
  const post = parsePostHtml(result.html, result.finalUrl, ctx.env || {});
  return { target: target, result: result, post: post };
}

export async function getPostComments(ctx, input, options) {
  const opts = options || {};
  const env = ctx.env || {};
  const loaded = await loadPostPage(ctx, input);
  const post = loaded.post;
  const feedbackId = post.feedbackId || '';
  if (!feedbackId) throw new FBError(502, 'UPSTREAM_ERROR', '无法定位该帖子的评论 ID，不能继续加载评论');
  const cursor = String(opts.cursor || post.commentsCursor || '');
  if (!cursor) throw new FBError(400, 'BAD_REQUEST', '没有更多评论可加载');
  const auth = extractPageAuth(loaded.result.html, env);
  const variables = commentsPaginationVariables(feedbackId, cursor);
  const gql = await postFacebookGraphql(ctx, auth, {
    queryName: COMMENTS_PAGINATION_QUERY,
    docId: env.FB_COMMENTS_DOC_ID || COMMENTS_PAGINATION_DOC_ID,
    variables: variables,
    referer: loaded.result.finalUrl || loaded.target
  });
  const parsed = parseCommentsParts(gql.parts, env);
  return { comments: parsed.comments, cursor: parsed.cursor || null, feedbackId: feedbackId };
}
