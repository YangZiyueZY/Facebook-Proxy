// Sogou web translation adapter for the Cloudflare Worker.
// Uses the same web endpoints as https://fanyi.sogou.com/text:
//   1) GET the page for cookies + secretCode + uuid
//   2) POST /api/transpc/text/result with md5(from + to + text + secretCode)

import { FBError } from './fbclient.js';

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PAGE_URL = 'https://fanyi.sogou.com/text?keyword=&transfrom=auto&transto=zh-CHS&model=general';
const API_URL = 'https://fanyi.sogou.com/api/transpc/text/result';
export const DEFAULT_TRANSLATE_TARGET = 'zh-CHS';
export const TRANSLATE_TARGETS = [
  { code: 'zh-CHS', label: '简体中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ru', label: 'Русский' },
  { code: 'es', label: 'Español' }
];
const TARGET_ALIASES = {
  zh: 'zh-CHS', 'zh-cn': 'zh-CHS', 'zh_cn': 'zh-CHS', 'zh-hans': 'zh-CHS', 'zh_hans': 'zh-CHS', 'zh_chs': 'zh-CHS', 'zh-chs': 'zh-CHS',
  en: 'en', 'en-us': 'en', 'en-gb': 'en',
  ja: 'ja', jp: 'ja', 'ja-jp': 'ja',
  ko: 'ko', kr: 'ko', 'ko-kr': 'ko',
  fr: 'fr', 'fr-fr': 'fr', de: 'de', 'de-de': 'de', ru: 'ru', 'ru-ru': 'ru', es: 'es', 'es-es': 'es'
};
const MAX_TEXT = 20000;
const CHUNK_SIZE = 1800;
const TRANSLATION_CACHE_TTL = 86400;
const SESSION_TTL = 300000;
const TRANSLATION_CACHE_BASE = 'https://fb-translate.internal/v1/';

let sogouSession = null;

export function resetTranslateState() {
  sogouSession = null;
}

export function normalizeTranslateTarget(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return DEFAULT_TRANSLATE_TARGET;
  return TARGET_ALIASES[raw.toLowerCase()] || '';
}

function normalizeSource(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw || raw.toLowerCase() === 'auto' || raw.toLowerCase() === 'autodetect') return 'auto';
  if (/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(raw)) return raw;
  return 'auto';
}

/* ----------------------------- MD5 (pure JS) ----------------------------- */

const MD5_SHIFT = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];
const MD5_K = new Int32Array(64);
for (let i = 0; i < 64; i += 1) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;

function toHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export function md5Hex(input) {
  const bytes = new TextEncoder().encode(String(input == null ? '' : input));
  const paddedLength = (((bytes.length + 8) >>> 6) + 1) << 6;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bitLen = bytes.length * 8;
  view.setUint32(paddedLength - 8, bitLen >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLen / 4294967296) >>> 0, true);

  let a0 = 0x67452301 | 0;
  let b0 = 0xefcdab89 | 0;
  let c0 = 0x98badcfe | 0;
  let d0 = 0x10325476 | 0;
  const words = new Int32Array(16);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let j = 0; j < 16; j += 1) words[j] = view.getInt32(offset + j * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f;
      let g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const prevD = d;
      d = c;
      c = b;
      const sum = (f + a + MD5_K[i] + words[g]) | 0;
      b = (b + ((sum << MD5_SHIFT[i]) | (sum >>> (32 - MD5_SHIFT[i])))) | 0;
      a = prevD;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const digest = new Uint8Array(16);
  const digestView = new DataView(digest.buffer);
  digestView.setInt32(0, a0, true);
  digestView.setInt32(4, b0, true);
  digestView.setInt32(8, c0, true);
  digestView.setInt32(12, d0, true);
  return toHex(digest);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

function timeoutSignal(ms) {
  try {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  } catch (err) { /* ignore */ }
  return undefined;
}

function getCache() {
  try {
    if (typeof caches !== 'undefined' && caches && caches.default) return caches.default;
  } catch (err) { /* ignore */ }
  return null;
}

function splitTranslationText(text, maxLen) {
  if (text.length <= maxLen) return [{ text: text, sep: '' }];
  const chunks = [];
  let rest = text;
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf('\n\n', maxLen);
    let sepLen = 2;
    if (cut < Math.floor(maxLen * 0.35)) {
      cut = rest.lastIndexOf('\n', maxLen);
      sepLen = 1;
    }
    if (cut < Math.floor(maxLen * 0.35)) {
      const slice = rest.slice(0, maxLen + 1);
      let best = -1;
      for (let i = 0; i < slice.length; i += 1) {
        const ch = slice.charAt(i);
        if (ch === '.' || ch === '!' || ch === '?' || ch === '。' || ch === '！' || ch === '？' || ch === ';' || ch === '；') {
          let end = i + 1;
          while (end < slice.length && end <= maxLen && (slice.charAt(end) === ' ' || slice.charAt(end) === '\n' || slice.charAt(end) === '\t')) end += 1;
          if (end <= maxLen) best = end;
        }
      }
      if (best >= Math.floor(maxLen * 0.3)) {
        cut = best;
        sepLen = 0;
      } else {
        cut = rest.lastIndexOf(' ', maxLen);
        if (cut < Math.floor(maxLen * 0.3)) {
          cut = maxLen;
          sepLen = 0;
        } else {
          sepLen = 1;
        }
      }
    }
    if (cut <= 0) {
      cut = maxLen;
      sepLen = 0;
    }
    chunks.push({ text: rest.slice(0, cut), sep: sepLen ? rest.slice(cut, cut + sepLen) : '' });
    rest = rest.slice(cut + (sepLen ? sepLen : 0));
  }
  if (rest.length) chunks.push({ text: rest, sep: '' });
  return chunks;
}

function collectCookies(response) {
  let list = [];
  try {
    if (response && response.headers && typeof response.headers.getSetCookie === 'function') list = response.headers.getSetCookie();
  } catch (err) { list = []; }
  if (!list || !list.length) {
    const raw = response && response.headers ? response.headers.get('set-cookie') : '';
    if (raw) list = raw.split(/,(?=\s*[A-Za-z0-9_-]+=)/);
  }
  return list.map(function (item) { return String(item).split(';')[0].trim(); }).filter(Boolean).join('; ');
}

async function fetchSogouSession(ctx) {
  const env = ctx.env || {};
  const fetchImpl = typeof ctx.fetchImpl === 'function' ? ctx.fetchImpl : fetch;
  const ua = (env && env.FB_USER_AGENT) || DEFAULT_UA;
  let res;
  try {
    res = await fetchImpl(PAGE_URL, {
      method: 'GET',
      redirect: 'follow',
      signal: timeoutSignal(15000),
      headers: {
        'user-agent': ua,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none', 'upgrade-insecure-requests': '1'
      }
    });
  } catch (err) {
    throw new FBError(502, 'UPSTREAM_ERROR', '无法连接搜狗翻译服务');
  }
  if (!res || !res.ok) throw new FBError(502, 'UPSTREAM_ERROR', '搜狗翻译初始化失败（HTTP ' + (res ? res.status : '?') + '）');
  let html = '';
  try { html = await res.text(); } catch (err) { throw new FBError(502, 'UPSTREAM_ERROR', '读取搜狗翻译页面失败'); }
  const secretCode = (/"secretCode":(\d+)/.exec(html) || [])[1] || '';
  const uuid = (/"uuid":"([^"]+)"/.exec(html) || [])[1] || '';
  const cookie = collectCookies(res);
  if (!secretCode || !uuid) throw new FBError(502, 'UPSTREAM_ERROR', '搜狗翻译页面结构已变化，无法提取会话参数');
  return { secretCode: secretCode, uuid: uuid, cookie: cookie, ua: ua, expiresAt: Date.now() + SESSION_TTL };
}

async function ensureSogouSession(ctx, force) {
  if (!force && sogouSession && Date.now() < sogouSession.expiresAt) return { session: sogouSession, cached: true };
  sogouSession = await fetchSogouSession(ctx);
  return { session: sogouSession, cached: false };
}

function retryableSessionError(code) {
  return code === 's10' || code === 'http-401' || code === 'http-403';
}

async function callSogou(ctx, session, text, from, to) {
  const env = ctx.env || {};
  const fetchImpl = typeof ctx.fetchImpl === 'function' ? ctx.fetchImpl : fetch;
  const signature = md5Hex(from + to + text + session.secretCode);
  const body = JSON.stringify({
    from: from, to: to, text: text, client: 'pc', fr: 'browser_pc', needQc: 1,
    s: signature, uuid: session.uuid, exchange: false
  });
  const headers = {
    'user-agent': session.ua,
    accept: 'application/json, text/plain, */*',
    'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'content-type': 'application/json;charset=UTF-8',
    origin: 'https://fanyi.sogou.com',
    referer: PAGE_URL,
    'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin'
  };
  if (session.cookie) headers.cookie = session.cookie;
  let res;
  try {
    res = await fetchImpl(API_URL, { method: 'POST', headers: headers, body: body, redirect: 'manual', signal: timeoutSignal(15000) });
  } catch (err) {
    throw new FBError(502, 'UPSTREAM_ERROR', '搜狗翻译服务请求失败');
  }
  if (res.status === 429) throw new FBError(429, 'RATE_LIMITED', '翻译服务请求过于频繁，请稍后重试');
  if (res.status === 401 || res.status === 403) return { errorCode: 'http-' + res.status, translation: '', from: '', to: to };
  if (!res.ok) throw new FBError(502, 'UPSTREAM_ERROR', '搜狗翻译服务暂时不可用（HTTP ' + res.status + '）');
  let data;
  try { data = await res.json(); } catch (err) { throw new FBError(502, 'UPSTREAM_ERROR', '搜狗翻译返回了无法解析的响应'); }
  if (!data || data.status !== 0 || data.info !== 'success' || !data.data) {
    return { errorCode: (data && (data.errorCode || data.errorSummary || data.code)) || 'bad-response', translation: '', from: '', to: to };
  }
  const tr = data.data.translate || {};
  const errorCode = tr.errorCode == null ? '' : String(tr.errorCode);
  if (errorCode && errorCode !== '0') return { errorCode: errorCode, translation: '', from: tr.from || '', to: tr.to || to };
  const translation = typeof tr.dit === 'string' ? tr.dit : '';
  const detected = (data.data.detect && data.data.detect.detect) || tr.from || '';
  const target = tr.to || to;
  if (!translation && text.trim()) return { errorCode: 'empty', translation: '', from: detected, to: target };
  return { errorCode: '', translation: translation, from: detected, to: target };
}

async function translateChunk(ctx, text, from, to) {
  const first = await ensureSogouSession(ctx, false);
  let result = await callSogou(ctx, first.session, text, from, to);
  if (result.errorCode && retryableSessionError(result.errorCode)) {
    const refreshed = await ensureSogouSession(ctx, true);
    if (refreshed.session) result = await callSogou(ctx, refreshed.session, text, from, to);
  }
  if (result.errorCode) {
    if (result.errorCode === 's10') sogouSession = null;
    throw new FBError(502, 'UPSTREAM_ERROR', '搜狗翻译失败（' + result.errorCode + '）');
  }
  return result;
}

export async function translateText(ctx, rawText, options) {
  const opts = options || {};
  const text = String(rawText == null ? '' : rawText);
  const to = normalizeTranslateTarget(opts.to);
  if (!to) throw new FBError(400, 'BAD_REQUEST', '不支持的翻译目标语言');
  const from = normalizeSource(opts.from);
  if (!text.trim()) return { translation: '', from: '', to: to, same: true, engine: 'sogou' };
  if (text.length > MAX_TEXT) throw new FBError(400, 'BAD_REQUEST', '文本过长（最多 ' + MAX_TEXT + ' 字符）');

  const hash = await sha256Hex('v1\n' + from + '\n' + to + '\n' + text);
  const cache = getCache();
  const cacheKey = cache ? new Request(TRANSLATION_CACHE_BASE + hash, { method: 'GET' }) : null;
  if (cache && cacheKey) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const cached = await hit.json();
        if (cached && typeof cached.translation === 'string') return cached;
      }
    } catch (err) { /* cache failures are non-fatal */ }
  }

  const chunks = splitTranslationText(text, CHUNK_SIZE);
  let translated = '';
  let detectedFrom = '';
  let actualTo = to;
  for (const chunk of chunks) {
    if (!chunk.text.trim()) {
      translated += chunk.text + chunk.sep;
      continue;
    }
    const result = await translateChunk(ctx, chunk.text, from, to);
    translated += result.translation + chunk.sep;
    if (!detectedFrom && result.from) detectedFrom = result.from;
    if (result.to) actualTo = result.to;
  }
  const output = { translation: translated, from: detectedFrom, to: actualTo, same: translated === text, engine: 'sogou' };
  if (cache && cacheKey) {
    try {
      await cache.put(cacheKey, new Response(JSON.stringify(output), {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=' + TRANSLATION_CACHE_TTL }
      }));
    } catch (err) { /* cache failures are non-fatal */ }
  }
  return output;
}

export { splitTranslationText };
