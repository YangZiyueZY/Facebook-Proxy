// Cloudflare Worker entry: a read-only Facebook proxy with SSR pages, JSON API and media proxy.

import { FBError, getPost, getProfile, getProfilePosts, getPostComments, search, hasUsableCookie, SEARCH_TABS } from './fbclient.js';
import { translateText } from './translate.js';
import * as pageExtras from './pages/index.js';
import { proxyMedia } from './media.js';
import {
  renderHomePage,
  renderPostPage,
  renderProfilePage,
  renderSearchPage,
  renderDocsPage,
  renderErrorPage
} from './pages/index.js';

const HTML_CACHE_SECONDS = 120;
const SEARCH_CACHE_SECONDS = 60;
const DOCS_CACHE_SECONDS = 300;
const HOME_CACHE_SECONDS = 300;
const API_CACHE_SECONDS = 60;
const MAX_QUERY_LENGTH = 200;
const CURSOR_TTL_SECONDS = 3600;
const CURSOR_CACHE_BASE = 'https://fb-cursor.internal/';
const CURSOR_TOKEN_RE = /^c_[a-f0-9]{24}$/;

const SECURITY_HEADERS = {
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY'
};

const EN_ERROR_MESSAGES = {
  AUTH_REQUIRED: 'Facebook login cookie is missing or invalid. Configure FB_COOKIE on this Worker.',
  BAD_REQUEST: 'The request is invalid. Please check the URL or parameters.',
  NOT_FOUND: 'The requested Facebook content was not found or is not visible.',
  RATE_LIMITED: 'Facebook is rate limiting requests. Please try again later.',
  UPSTREAM_TIMEOUT: 'Facebook took too long to respond. Please try again later.',
  UPSTREAM_ERROR: 'Could not read data from Facebook. Please try again later.',
  METHOD_NOT_ALLOWED: 'Method not allowed.',
  INTERNAL_ERROR: 'Internal error. Please try again later.'
};

export default {
  async fetch(request, env, ctx) {
    const start = Date.now();
    const url = new URL(request.url);
    const runtimeCtx = ctx || {};
    const envObj = env || {};
    const lang = readLang(request);
    const hasCookie = hasUsableCookie(envObj);
    let response;
    try {
      response = await route(request, url, envObj, runtimeCtx, lang, hasCookie);
    } catch (err) {
      response = failureResponse(err, request, url, lang, hasCookie);
    }
    return finalizeResponse(response, start, request.method);
  }
};

function failureResponse(err, request, url, lang, hasCookie) {
  const isApi = url.pathname === '/api' || url.pathname.indexOf('/api/') === 0;
  const isMedia = url.pathname.indexOf('/media/') === 0;
  const known = err instanceof FBError;
  if (!known) {
    try { console.error('[facebook-proxy] unhandled error:', err && err.stack ? err.stack : err); } catch (e) { /* ignore */ }
  }
  const status = known && Number.isFinite(err.status) ? err.status : 500;
  const code = known ? err.code : 'INTERNAL_ERROR';
  const authRequired = known ? Boolean(err.authRequired) : false;
  const message = known ? err.message : 'Internal error';
  if (isApi) {
    return apiError(code, message, status, authRequired);
  }
  if (isMedia) {
    const reason = status === 404 ? 'Not Found' : status === 400 ? 'Bad Request' : status === 429 ? 'Too Many Requests' : 'Bad Gateway';
    return new Response(reason + '\n', {
      status: status,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }
    });
  }
  const opts = pageOptions(url, lang, hasCookie, { authRequired: authRequired });
  const displayMessage = lang === 'en' ? (EN_ERROR_MESSAGES[code] || (status === 404 ? 'Not found.' : 'The request to Facebook failed.')) : message;
  return html(renderErrorPage(status, displayMessage, '', opts), status, 0);
}

function pageOptions(url, lang, hasCookie, extra) {
  const opts = {
    lang: lang,
    hasCookie: hasCookie,
    path: safeBackPath(url.pathname + url.search),
    origin: url.origin
  };
  if (extra) {
    const keys = Object.keys(extra);
    for (const key of keys) opts[key] = extra[key];
  }
  return opts;
}

function readLang(request) {
  const cookie = request.headers.get('cookie') || '';
  const parts = cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.indexOf('fbp_lang=') === 0) {
      const value = trimmed.slice('fbp_lang='.length).toLowerCase();
      if (value === 'en') return 'en';
      if (value === 'zh') return 'zh';
    }
  }
  return 'zh';
}

function safeBackPath(raw) {
  const value = String(raw == null ? '/' : raw);
  if (!value || value.charAt(0) !== '/' || value.indexOf('//') === 0) return '/';
  if (value.indexOf('\\') !== -1 || value.indexOf('\r') !== -1 || value.indexOf('\n') !== -1) return '/';
  try {
    const parsed = new URL(value, 'https://example.invalid');
    if (parsed.origin !== 'https://example.invalid') return '/';
    return parsed.pathname + parsed.search;
  } catch (err) {
    return '/';
  }
}

function dataContext(env, ctx) {
  return {
    env: env || {},
    fetchImpl: env && env.FETCH_IMPL ? env.FETCH_IMPL : undefined,
    waitUntil: ctx && typeof ctx.waitUntil === 'function' ? function (promise) { ctx.waitUntil(promise); } : undefined
  };
}

function preflight() {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400'
    }
  });
}

function normalizePath(pathname) {
  if (!pathname || pathname === '/') return '/';
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

function decodePathPart(value, label) {
  try { return decodeURIComponent(value); } catch (err) {
    throw new FBError(400, 'BAD_REQUEST', '无效的' + label + '编码');
  }
}

async function route(request, url, env, ctx, lang, hasCookie) {
  if (request.method === 'OPTIONS') return preflight();

  const path = normalizePath(url.pathname);
  if (path === '/favicon.ico') return favicon();
  if (path === '/robots.txt') {
    return new Response('User-agent: *\nDisallow: /\n', {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' }
    });
  }

  const isApi = path === '/api' || path.indexOf('/api/') === 0;
  const isTranslatePost = isApi && path === '/api/translate' && request.method === 'POST';
  if (request.method !== 'GET' && request.method !== 'HEAD' && !isTranslatePost) {
    throw new FBError(405, 'METHOD_NOT_ALLOWED', '只支持 GET / HEAD 请求（/api/translate 另支持 POST）');
  }

  if (path === '/health') return health(env, url);
  if (path === '/settings') return settings(url);
  if (url.pathname.indexOf('/media/') === 0) return proxyMedia(request, url, env, ctx);

  if (isApi) return apiRoute(request, url, path, env, ctx);

  if (path === '/') {
    return cachedRender(request, ctx, { lang: lang, hasCookie: hasCookie }, HOME_CACHE_SECONDS, function () {
      return html(renderHomePage(pageOptions(url, lang, hasCookie)), 200, HOME_CACHE_SECONDS);
    });
  }

  if (path === '/docs') {
    return cachedRender(request, ctx, { lang: lang, hasCookie: hasCookie }, DOCS_CACHE_SECONDS, function () {
      return html(renderDocsPage(pageOptions(url, lang, hasCookie)), 200, DOCS_CACHE_SECONDS);
    });
  }

  if (path === '/post') {
    const raw = url.searchParams.get('url') || url.searchParams.get('u') || '';
    if (!raw.trim()) throw new FBError(400, 'BAD_REQUEST', '缺少帖子链接');
    return postPage(request, url, env, ctx, lang, hasCookie, { url: raw }, { lang: lang, hasCookie: hasCookie });
  }

  if (path === '/post/comments') {
    return commentsFragmentPage(request, url, env, ctx, lang, hasCookie);
  }

  const shareMatch = /^\/p\/([^/]+)$/.exec(path);
  if (shareMatch) {
    const code = decodePathPart(shareMatch[1], '分享短码');
    return postPage(request, url, env, ctx, lang, hasCookie, { shareCode: code }, { lang: lang, hasCookie: hasCookie });
  }

  if (path.indexOf('/u/') === 0) {
    const handle = normalizeHandle(decodePathPart(path.slice('/u/'.length), '主页地址'));
    if (!handle) throw new FBError(400, 'BAD_REQUEST', '缺少主页地址');
    return profilePage(request, url, handle, env, ctx, lang, hasCookie);
  }

  if (path === '/search') {
    return searchPage(request, url, env, ctx, lang, hasCookie);
  }

  throw new FBError(404, 'NOT_FOUND', '页面不存在');
}

async function postPage(request, url, env, ctx, lang, hasCookie, input, cacheFlags) {
  const isFragment = url.searchParams.get('fragment') === '1';
  const commentsToken = (url.searchParams.get('comments_after') || '').trim();
  let key = null;
  if (!isFragment) {
    key = await cacheRequest(request, cacheFlags);
    const hit = await cacheRead(ctx, key);
    if (hit) return hit;
  }
  const dataCtx = dataContext(env, ctx);
  const opts = pageOptions(url, lang, hasCookie);

  if (isFragment) {
    if (!commentsToken) throw new FBError(400, 'BAD_REQUEST', '缺少评论翻页游标');
    const payload = await decodeCommentsCursor(ctx, commentsToken);
    const more = await getPostComments(dataCtx, { url: payload.url }, { cursor: payload.cursor });
    let nextToken = '';
    if (more.cursor) nextToken = await storeCursor(ctx, { kind: 'comments', url: payload.url, cursor: more.cursor });
    return fragmentResponse(renderFragment('renderCommentItems', [more.comments, opts]), nextToken);
  }

  let post = await getPost(dataCtx, input);
  if (commentsToken) {
    const payload = await decodeCommentsCursor(ctx, commentsToken);
    const more = await getPostComments(dataCtx, { url: payload.url || post.url }, { cursor: payload.cursor });
    post.comments = more.comments;
    post.commentsCursor = more.cursor || null;
    await encodeCommentsCursor(ctx, post, payload.url || post.url || '');
  } else {
    await encodeCommentsCursor(ctx, post, post.url || '');
  }
  const response = html(renderPostPage(post, opts), 200, HTML_CACHE_SECONDS);
  cacheWrite(ctx, key, response, HTML_CACHE_SECONDS);
  return response;
}

async function commentsFragmentPage(request, url, env, ctx, lang, hasCookie) {
  const token = (url.searchParams.get('cursor') || url.searchParams.get('comments_after') || '').trim();
  if (!token) throw new FBError(400, 'BAD_REQUEST', '缺少评论翻页游标');
  const payload = await decodeCommentsCursor(ctx, token);
  if (!payload.url) throw new FBError(400, 'BAD_REQUEST', '评论翻页状态缺少帖子地址，请重新加载');
  const more = await getPostComments(dataContext(env, ctx), { url: payload.url }, { cursor: payload.cursor });
  let nextToken = '';
  if (more.cursor) nextToken = await storeCursor(ctx, { kind: 'comments', url: payload.url, cursor: more.cursor });
  const opts = pageOptions(url, lang, hasCookie);
  return fragmentResponse(renderFragment('renderCommentItems', [more.comments, opts]), nextToken);
}

async function profilePage(request, url, handle, env, ctx, lang, hasCookie) {
  const isFragment = url.searchParams.get('fragment') === '1';
  const cursorToken = (url.searchParams.get('cursor') || '').trim();
  const cleanHandle = normalizeHandle(handle);
  let key = null;
  if (!isFragment) {
    key = await cacheRequest(request, { lang: lang, hasCookie: hasCookie });
    const hit = await cacheRead(ctx, key);
    if (hit) return hit;
  }
  const dataCtx = dataContext(env, ctx);
  const opts = pageOptions(url, lang, hasCookie);

  if (isFragment) {
    if (!cursorToken) throw new FBError(400, 'BAD_REQUEST', '缺少主页翻页游标');
    const rawCursor = await decodeProfileCursor(ctx, cursorToken, cleanHandle);
    const next = await getProfilePosts(dataCtx, cleanHandle, { cursor: rawCursor });
    let nextToken = '';
    if (next.cursor) nextToken = await storeCursor(ctx, { kind: 'profile', handle: cleanHandle, cursor: next.cursor });
    return fragmentResponse(renderFragment('renderProfilePostsFragment', [next.posts, opts]), nextToken);
  }

  let profile = null;
  if (cursorToken) {
    const rawCursor = await decodeProfileCursor(ctx, cursorToken, cleanHandle);
    profile = await getProfile(dataCtx, cleanHandle);
    const next = await getProfilePosts(dataCtx, cleanHandle, { cursor: rawCursor });
    profile.posts = next.posts;
    profile.cursor = next.cursor || null;
  } else {
    profile = await getProfile(dataCtx, cleanHandle);
  }
  await encodeProfileCursor(ctx, profile, cleanHandle);
  const response = html(renderProfilePage(profile, opts), 200, HTML_CACHE_SECONDS);
  cacheWrite(ctx, key, response, HTML_CACHE_SECONDS);
  return response;
}

async function searchPage(request, url, env, ctx, lang, hasCookie) {
  const q = (url.searchParams.get('q') || '').trim();
  const rawTab = (url.searchParams.get('tab') || 'top').toLowerCase();
  const tab = SEARCH_TABS.indexOf(rawTab) !== -1 ? rawTab : 'top';
  const isFragment = url.searchParams.get('fragment') === '1';
  const cursorToken = (url.searchParams.get('cursor') || '').trim();

  if (!q) {
    if (isFragment) throw new FBError(400, 'BAD_REQUEST', '缺少搜索关键词');
    return html(renderSearchPage({ query: '', tab: tab, posts: [], profiles: [], cursor: null }, pageOptions(url, lang, hasCookie)), 200, 0);
  }
  if (q.length > MAX_QUERY_LENGTH) {
    throw new FBError(400, 'BAD_REQUEST', '搜索关键词过长（最多 ' + MAX_QUERY_LENGTH + ' 个字符）');
  }
  let key = null;
  if (!isFragment) {
    key = await cacheRequest(request, { lang: lang, hasCookie: hasCookie });
    const hit = await cacheRead(ctx, key);
    if (hit) return hit;
  }
  const dataCtx = dataContext(env, ctx);
  let rawCursor = '';
  if (cursorToken) rawCursor = await decodeSearchCursor(ctx, cursorToken, q, tab);
  const page = await search(dataCtx, q, { tab: tab, cursor: rawCursor || undefined });
  await encodeSearchCursor(ctx, page, q, tab);
  const opts = pageOptions(url, lang, hasCookie);

  if (isFragment) {
    return fragmentResponse(renderFragment('renderSearchResultsFragment', [page, opts]), page.cursor || '');
  }

  const cacheable = page.posts.length > 0 || page.profiles.length > 0;
  const ttl = cacheable ? SEARCH_CACHE_SECONDS : 0;
  const response = html(renderSearchPage(page, opts), 200, ttl);
  if (cacheable && key) cacheWrite(ctx, key, response, ttl);
  return response;
}

async function handleTranslate(request, url, env, ctx) {
  let payload = null;
  if (request.method === 'POST') {
    const contentType = (request.headers.get('content-type') || '').toLowerCase();
    if (contentType.indexOf('application/json') === -1) {
      throw new FBError(400, 'BAD_REQUEST', 'POST /api/translate 需要 Content-Type: application/json');
    }
    let raw = '';
    try { raw = await request.text(); } catch (err) { throw new FBError(400, 'BAD_REQUEST', '读取请求体失败'); }
    if (raw.length > 200000) throw new FBError(400, 'BAD_REQUEST', '请求体过大');
    try { payload = JSON.parse(raw || '{}'); } catch (err) { throw new FBError(400, 'BAD_REQUEST', '请求体不是有效的 JSON'); }
  } else {
    payload = {
      text: url.searchParams.get('text') || '',
      to: url.searchParams.get('to') || undefined,
      from: url.searchParams.get('from') || undefined
    };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new FBError(400, 'BAD_REQUEST', '请求体必须是 JSON 对象');
  }
  const text = typeof payload.text === 'string' ? payload.text : '';
  if (!text.trim()) throw new FBError(400, 'BAD_REQUEST', '缺少要翻译的文本（text）');
  if (text.length > 20000) throw new FBError(400, 'BAD_REQUEST', '文本过长（最多 20000 字符）');
  const tctx = {
    env: env || {},
    fetchImpl: env && env.FETCH_IMPL ? env.FETCH_IMPL : undefined,
    waitUntil: ctx && typeof ctx.waitUntil === 'function' ? function (promise) { ctx.waitUntil(promise); } : undefined
  };
  const result = await translateText(tctx, text, { to: payload.to, from: payload.from });
  return apiOk(result);
}

async function apiRoute(request, url, path, env, ctx) {
  if (path === '/api/translate') return handleTranslate(request, url, env, ctx);
  const dataCtx = dataContext(env, ctx);

  if (path === '/api/post/comments') {
    const token = (url.searchParams.get('cursor') || '').trim();
    let targetUrl = '';
    let cursor = '';
    if (token) {
      const payload = await decodeCommentsCursor(ctx, token);
      targetUrl = payload.url || '';
      cursor = payload.cursor;
    }
    if (!cursor) {
      const raw = url.searchParams.get('url') || url.searchParams.get('u') || '';
      if (!raw.trim()) throw new FBError(400, 'BAD_REQUEST', '缺少 cursor 或 url 参数');
      const post = await getPost(dataCtx, { url: raw });
      if (!post.commentsCursor) return apiOk({ comments: [], cursor: null });
      targetUrl = post.url || raw;
      cursor = post.commentsCursor;
    }
    if (!targetUrl) throw new FBError(400, 'BAD_REQUEST', '评论翻页状态缺少帖子地址，请重新加载');
    const more = await getPostComments(dataCtx, { url: targetUrl }, { cursor: cursor });
    const next = more.cursor ? await storeCursor(ctx, { kind: 'comments', url: targetUrl, cursor: more.cursor }) : null;
    return apiOk({ comments: more.comments, cursor: next });
  }

  if (path === '/api/post') {
    const raw = url.searchParams.get('url') || url.searchParams.get('u') || '';
    if (!raw.trim()) throw new FBError(400, 'BAD_REQUEST', '缺少帖子链接（url 参数）');
    const post = await getPost(dataCtx, { url: raw });
    await encodeCommentsCursor(ctx, post, raw);
    return apiOk(post);
  }

  const shareMatch = /^\/api\/p\/([^/]+)$/.exec(path);
  if (shareMatch) {
    const code = decodePathPart(shareMatch[1], '分享短码');
    const post = await getPost(dataCtx, { shareCode: code });
    await encodeCommentsCursor(ctx, post, post.url || ('https://www.facebook.com/share/p/' + encodeURIComponent(code) + '/'));
    return apiOk(post);
  }

  if (path.indexOf('/api/profile/') === 0) {
    const handle = normalizeHandle(decodePathPart(path.slice('/api/profile/'.length), '主页地址'));
    if (!handle) throw new FBError(400, 'BAD_REQUEST', '缺少主页地址');
    const cursorToken = (url.searchParams.get('cursor') || '').trim();
    let profile = null;
    if (cursorToken) {
      const rawCursor = await decodeProfileCursor(ctx, cursorToken, handle);
      profile = await getProfile(dataCtx, handle);
      const next = await getProfilePosts(dataCtx, handle, { cursor: rawCursor });
      profile.posts = next.posts;
      profile.cursor = next.cursor || null;
    } else {
      profile = await getProfile(dataCtx, handle);
    }
    await encodeProfileCursor(ctx, profile, handle);
    return apiOk(profile);
  }

  if (path === '/api/search') {
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) throw new FBError(400, 'BAD_REQUEST', '缺少搜索关键词（q 参数）');
    if (q.length > MAX_QUERY_LENGTH) throw new FBError(400, 'BAD_REQUEST', '搜索关键词过长');
    const rawTab = (url.searchParams.get('tab') || 'top').toLowerCase();
    const tab = SEARCH_TABS.indexOf(rawTab) !== -1 ? rawTab : 'top';
    const cursorToken = (url.searchParams.get('cursor') || '').trim();
    let rawCursor = '';
    if (cursorToken) rawCursor = await decodeSearchCursor(ctx, cursorToken, q, tab);
    const page = await search(dataCtx, q, { tab: tab, cursor: rawCursor || undefined });
    await encodeSearchCursor(ctx, page, q, tab);
    return apiOk(page);
  }

  throw new FBError(404, 'NOT_FOUND', '接口不存在');
}

function health(env, url) {
  const body = {
    ok: true,
    service: 'facebook-proxy',
    cookieConfigured: hasUsableCookie(env),
    relayConfigured: Boolean(env && String(env.UPSTREAM_RELAY || '').trim()),
    ts: new Date().toISOString()
  };
  return new Response(JSON.stringify(body, null, 2), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }
  });
}

function settings(url) {
  const rawLang = (url.searchParams.get('lang') || '').toLowerCase();
  const lang = rawLang === 'en' ? 'en' : 'zh';
  const back = safeBackPath(url.searchParams.get('back'));
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  const headers = new Headers({
    location: back,
    'cache-control': 'no-store',
    'set-cookie': 'fbp_lang=' + lang + '; Path=/; Max-Age=31536000; SameSite=Lax' + secure
  });
  return new Response(null, { status: 302, headers: headers });
}

function html(body, status, cacheSeconds) {
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8' });
  if (cacheSeconds > 0) headers.set('cache-control', 'public, max-age=' + cacheSeconds + ', s-maxage=' + cacheSeconds);
  else headers.set('cache-control', 'no-store');
  for (const key of Object.keys(SECURITY_HEADERS)) headers.set(key, SECURITY_HEADERS[key]);
  return new Response(body, { status: status || 200, headers: headers });
}

function apiOk(data) {
  return new Response(JSON.stringify({ ok: true, data: data }, null, 2), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=' + API_CACHE_SECONDS,
      'access-control-allow-origin': '*'
    }
  });
}

function apiError(code, message, status, authRequired) {
  const body = {
    ok: false,
    error: {
      status: status,
      code: code,
      message: message,
      authRequired: Boolean(authRequired)
    }
  };
  return new Response(JSON.stringify(body, null, 2), {
    status: status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*'
    }
  });
}

function finalizeResponse(response, startMs, method) {
  const headers = new Headers(response.headers);
  headers.set('x-proxy-ms', String(Date.now() - startMs));
  for (const key of Object.keys(SECURITY_HEADERS)) {
    if (!headers.has(key)) headers.set(key, SECURITY_HEADERS[key]);
  }
  let body = response.body;
  if (method === 'HEAD' || response.status === 204 || response.status === 205 || response.status === 304) body = null;
  if (body && response.body) {
    try { /* keep stream */ } catch (err) { /* ignore */ }
  }
  return new Response(body, { status: response.status, statusText: response.statusText, headers: headers });
}

/* ------------------------------------------------------------------ */
/* Opaque pagination cursors stored in Cache API                       */
/* ------------------------------------------------------------------ */

function normalizeHandle(raw) {
  let value = String(raw == null ? '' : raw).trim();
  while (value.charAt(0) === '/') value = value.slice(1);
  while (value.charAt(value.length - 1) === '/') value = value.slice(0, -1);
  return value;
}

function newCursorToken() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
  return 'c_' + hex;
}

function isCursorToken(value) {
  return CURSOR_TOKEN_RE.test(String(value || ''));
}

async function storeCursor(ctx, payload) {
  const cache = getCache();
  if (!cache) throw new FBError(500, 'INTERNAL_ERROR', '翻页缓存不可用');
  const token = newCursorToken();
  const key = new Request(CURSOR_CACHE_BASE + token, { method: 'GET' });
  const body = JSON.stringify(payload);
  try {
    await cache.put(key, new Response(body, {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=' + CURSOR_TTL_SECONDS }
    }));
  } catch (err) {
    throw new FBError(500, 'INTERNAL_ERROR', '无法保存翻页状态，请稍后重试');
  }
  return token;
}

async function loadCursor(ctx, token) {
  if (!isCursorToken(token)) return null;
  const cache = getCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(new Request(CURSOR_CACHE_BASE + token, { method: 'GET' }));
    if (!hit) return null;
    const parsed = JSON.parse(await hit.text());
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    return null;
  }
}

function cursorExpiredError(kind) {
  const label = kind === 'search' ? '搜索' : kind === 'profile' ? '主页' : '评论';
  return new FBError(400, 'BAD_REQUEST', label + '翻页状态已过期，请重新加载列表');
}

async function decodeSearchCursor(ctx, token, q, tab) {
  const payload = await loadCursor(ctx, token);
  if (!payload || payload.kind !== 'search' || payload.q !== q || payload.tab !== tab || !payload.cursor) {
    throw cursorExpiredError('search');
  }
  return payload.cursor;
}

async function encodeSearchCursor(ctx, page, q, tab) {
  if (page && page.cursor) page.cursor = await storeCursor(ctx, { kind: 'search', q: q, tab: tab, cursor: page.cursor });
  else if (page) page.cursor = null;
  return page;
}

async function decodeProfileCursor(ctx, token, handle) {
  const payload = await loadCursor(ctx, token);
  if (!payload || payload.kind !== 'profile' || payload.handle !== handle || !payload.cursor) {
    throw cursorExpiredError('profile');
  }
  return payload.cursor;
}

async function encodeProfileCursor(ctx, profile, handle) {
  if (profile && profile.cursor) profile.cursor = await storeCursor(ctx, { kind: 'profile', handle: handle, cursor: profile.cursor });
  else if (profile) profile.cursor = null;
  return profile;
}

async function decodeCommentsCursor(ctx, token) {
  const payload = await loadCursor(ctx, token);
  if (!payload || payload.kind !== 'comments' || !payload.cursor) throw cursorExpiredError('comments');
  return payload;
}

async function encodeCommentsCursor(ctx, post, fallbackUrl) {
  if (post && post.commentsCursor) {
    post.commentsCursor = await storeCursor(ctx, { kind: 'comments', url: post.url || fallbackUrl || '', cursor: post.commentsCursor });
  } else if (post) {
    post.commentsCursor = null;
  }
  return post;
}

function fragmentResponse(bodyHtml, nextCursor) {
  return new Response(bodyHtml, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-fb-next-cursor': nextCursor || ''
    }
  });
}

function renderFragment(name, args) {
  const fn = pageExtras[name];
  if (typeof fn !== 'function') throw new FBError(500, 'INTERNAL_ERROR', '分页片段渲染尚未就绪');
  return fn.apply(null, args);
}

function getCache() {
  try {
    if (typeof caches !== 'undefined' && caches && caches.default) return caches.default;
  } catch (err) { /* ignore */ }
  return null;
}

async function cacheRequest(request, flags) {
  const u = new URL(request.url);
  u.searchParams.set('__lang', flags.lang || 'zh');
  u.searchParams.set('__hc', flags.hasCookie ? '1' : '0');
  return new Request(u.toString(), { method: 'GET' });
}

async function cacheRead(ctx, key) {
  const cache = getCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(key);
    if (!hit) return null;
    const headers = new Headers(hit.headers);
    headers.set('x-proxy-cache', 'HIT');
    return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers: headers });
  } catch (err) {
    return null;
  }
}

function cacheWrite(ctx, key, response, ttl) {
  const cache = getCache();
  if (!cache || !ctx || typeof ctx.waitUntil !== 'function') return;
  try {
    const copy = response.clone();
    ctx.waitUntil(cache.put(key, copy).catch(function () {}));
  } catch (err) { /* ignore */ }
}

async function cachedRender(request, ctx, flags, ttl, render) {
  const key = await cacheRequest(request, flags);
  const hit = await cacheRead(ctx, key);
  if (hit) return hit;
  const response = render();
  if (response.status === 200) cacheWrite(ctx, key, response, ttl);
  return response;
}

function favicon() {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1877f2"/><path fill="#fff" d="M21.6 17.2h-3.4v10.1h-4.2V17.2h-2.4v-3.6H14v-2.3c0-2.8 1.7-4.4 4.3-4.4 1.2 0 2.3.1 2.6.14v3.1h-1.8c-1.4 0-1.7.7-1.7 1.7v1.8h3.5l-.5 3.6z"/></svg>';
  return new Response(svg, {
    headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=604800' }
  });
}
