// Media proxy for Facebook CDN assets. Only https://*.fbcdn.net is allowed.

import { fetchMedia, decodeMediaToken, FBError } from './fbclient.js';

const MEDIA_CACHE_SECONDS = 86400;
const MAX_CACHE_BYTES = 20 * 1024 * 1024;

const FORWARDED_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];

function plainError(status, message) {
  return new Response(message + '\n', {
    status: status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*'
    }
  });
}

function getDefaultCache() {
  try {
    if (typeof caches !== 'undefined' && caches && caches.default) return caches.default;
  } catch (err) { /* ignore */ }
  return null;
}

export async function proxyMedia(request, url, env, ctx) {
  const token = url.pathname.slice('/media/'.length);
  if (!token || token.indexOf('/') !== -1) return plainError(400, 'Bad media request');
  let target = '';
  try { target = decodeMediaToken(token); } catch (err) { target = ''; }
  if (!target) return plainError(400, 'Unsupported or malformed media URL');

  const range = request.headers.get('range') || '';
  const cache = getDefaultCache();
  const cacheKey = new Request(target, { method: 'GET' });

  if (!range && cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const headers = new Headers(hit.headers);
        headers.set('x-proxy-cache', 'HIT');
        headers.set('cache-control', 'public, max-age=' + MEDIA_CACHE_SECONDS + ', immutable');
        headers.set('access-control-allow-origin', '*');
        return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers: headers });
      }
    } catch (err) { /* cache failures must not break media */ }
  }

  let upstream = null;
  try {
    upstream = await fetchMedia(
      {
        env: env || {},
        fetchImpl: env && env.FETCH_IMPL ? env.FETCH_IMPL : undefined,
        waitUntil: ctx && ctx.waitUntil
      },
      target,
      { range: range || null }
    );
  } catch (err) {
    if (err instanceof FBError) return plainError(err.status, err.message);
    return plainError(502, 'Failed to fetch media');
  }

  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has('accept-ranges')) headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', range ? 'no-store' : 'public, max-age=' + MEDIA_CACHE_SECONDS + ', immutable');
  headers.set('access-control-allow-origin', '*');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('cross-origin-resource-policy', 'cross-origin');

  const response = new Response(upstream.body, { status: upstream.status, headers: headers });

  if (!range && upstream.status === 200 && cache && ctx && typeof ctx.waitUntil === 'function') {
    const length = Number(headers.get('content-length') || 0);
    if (length > 0 && length <= MAX_CACHE_BYTES) {
      const copy = response.clone();
      try { ctx.waitUntil(cache.put(cacheKey, copy).catch(function () {})); } catch (err) { /* ignore */ }
    }
  }
  return response;
}
