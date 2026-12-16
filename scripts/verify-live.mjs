#!/usr/bin/env node
// Restrained live verification for the deployed Worker.
// Usage: npm run verify:live   (or VERIFY_BASE=https://... node scripts/verify-live.mjs)
// Exits 0 on success, 2 when the Facebook cookie is missing/invalid, 1 on other failures.

import { createProxyFetch } from './proxy-fetch.mjs';

const BASE = (process.env.VERIFY_BASE || 'https://facebook.ailian.kdns.fr').replace(/\/+$/, '');
const proxyUrl = process.env.FB_PROXY_URL || 'http://127.0.0.1:7897';
const useProxy = process.env.FB_PROXY_DISABLE !== '1';
const fetchImpl = useProxy ? createProxyFetch({ proxyUrl: proxyUrl }) : fetch;
const BIG_POST = 'https://www.facebook.com/GenshinImpact.vi/posts/pfbid0zqBh36AHMAPExYyugq4Y9KpdcVJto4gYYCmXqBTAqhuocZJMawQXhnQPeQSKSxpKl';
const SEARCH_Q = process.env.VERIFY_QUERY || 'genshin impact';
const PROFILE_HANDLE = process.env.VERIFY_PROFILE || 'Genshinimpact';
const GAP_MS = Number(process.env.VERIFY_GAP_MS || 1600);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failures = 0;
let authBlocked = false;

function report(label, ok, detail) {
  if (!ok) failures += 1;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail ? ' — ' + detail : ''));
}

async function request(path, options) {
  const url = BASE + path;
  const res = await fetchImpl(url, Object.assign({ method: 'GET', headers: { accept: 'application/json' } }, options || {}));
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (err) { /* HTML or fragment */ }
  return { res: res, status: res.status, headers: res.headers, text: text, json: json };
}

async function api(path) {
  const out = await request(path);
  if (out.status === 401 || (out.json && out.json.error && out.json.error.authRequired)) {
    authBlocked = true;
    console.log('AUTH  ' + path + ' → 401/需要登录：' + ((out.json && out.json.error && out.json.error.message) || 'FB_COOKIE 失效'));
  }
  return out;
}

function dataOf(out) {
  return out && out.json && out.json.ok ? out.json.data : null;
}

async function main() {
  console.log('[verify] base=' + BASE + ' proxy=' + (useProxy ? proxyUrl : 'disabled'));
  const health = await request('/health');
  const h = health.json || {};
  report('health', health.status === 200 && h.ok === true && h.service === 'facebook-proxy', 'cookieConfigured=' + h.cookieConfigured);
  if (!h.cookieConfigured) { authBlocked = true; console.log('AUTH  /health 报告 cookieConfigured=false'); }

  // 0) Translation (Sogou; does not need a Facebook cookie)
  const tr = await request('/api/translate', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'The quick brown fox jumps over the lazy dog.' })
  });
  const trData = tr.json && tr.json.ok ? tr.json.data : null;
  report('translate POST (default zh-CHS)', tr.status === 200 && Boolean(trData) && trData.to === 'zh-CHS' && typeof trData.translation === 'string' && trData.translation.length > 0 && trData.translation !== 'The quick brown fox jumps over the lazy dog.' && trData.same !== true,
    trData ? ('translation=' + JSON.stringify(trData.translation) + ' from=' + trData.from) : ('HTTP ' + tr.status + (tr.json && tr.json.error ? ' ' + tr.json.error.message : '')));

  // 1) Search pagination
  let searchToken = null;
  if (!authBlocked) {
    const s1 = await api('/api/search?q=' + encodeURIComponent(SEARCH_Q) + '&tab=posts');
    const d1 = dataOf(s1);
    report('search initial', s1.status === 200 && Boolean(d1), d1 ? ('posts=' + d1.posts.length + ' cursor=' + Boolean(d1.cursor)) : ('HTTP ' + s1.status));
    if (d1 && d1.cursor) {
      searchToken = d1.cursor;
      await sleep(GAP_MS);
      const s2 = await api('/api/search?q=' + encodeURIComponent(SEARCH_Q) + '&tab=posts&cursor=' + encodeURIComponent(searchToken));
      const d2 = dataOf(s2);
      report('search page 2 (GraphQL)', s2.status === 200 && d2 && d2.posts.length > 0, d2 ? ('posts=' + d2.posts.length + ' next=' + Boolean(d2.cursor)) : ('HTTP ' + s2.status + (s2.json && s2.json.error ? ' ' + s2.json.error.message : '')));
      if (d2 && d2.cursor) {
        await sleep(GAP_MS);
        const frag = await request('/search?q=' + encodeURIComponent(SEARCH_Q) + '&tab=posts&cursor=' + encodeURIComponent(searchToken) + '&fragment=1', { headers: { accept: 'text/html' } });
        report('search fragment', frag.status === 200 && frag.text.indexOf('<html') === -1 && frag.headers.get('x-fb-next-cursor') !== null, 'HTTP ' + frag.status + ' next=' + Boolean(frag.headers.get('x-fb-next-cursor')));
      }
    } else if (!authBlocked) {
      report('search cursor present', false, '首屏没有 cursor，无法测试翻页');
    }
  }

  // 2) Profile pagination
  if (!authBlocked) {
    await sleep(GAP_MS);
    const p1 = await api('/api/profile/' + encodeURIComponent(PROFILE_HANDLE));
    const pd1 = dataOf(p1);
    report('profile initial', p1.status === 200 && Boolean(pd1), pd1 ? ('posts=' + pd1.posts.length + ' cursor=' + Boolean(pd1.cursor)) : ('HTTP ' + p1.status));
    if (pd1 && pd1.cursor) {
      await sleep(GAP_MS);
      const p2 = await api('/api/profile/' + encodeURIComponent(PROFILE_HANDLE) + '?cursor=' + encodeURIComponent(pd1.cursor));
      const pd2 = dataOf(p2);
      report('profile page 2 (GraphQL)', p2.status === 200 && pd2 && pd2.posts.length > 0, pd2 ? ('posts=' + pd2.posts.length + ' next=' + Boolean(pd2.cursor)) : ('HTTP ' + p2.status + (p2.json && p2.json.error ? ' ' + p2.json.error.message : '')));
    } else {
      report('profile cursor present', false, '主页没有 cursor，无法测试翻页');
    }
  }

  // 3) Comment pagination
  if (!authBlocked) {
    await sleep(GAP_MS);
    const post = await api('/api/post?url=' + encodeURIComponent(BIG_POST));
    const postData = dataOf(post);
    report('post initial', post.status === 200 && Boolean(postData), postData ? ('comments=' + postData.comments.length + ' commentsCursor=' + Boolean(postData.commentsCursor)) : ('HTTP ' + post.status + (post.json && post.json.error ? ' ' + post.json.error.message : '')));
    if (postData && postData.commentsCursor) {
      await sleep(GAP_MS);
      const c2 = await api('/api/post/comments?cursor=' + encodeURIComponent(postData.commentsCursor));
      const cd2 = dataOf(c2);
      report('comments page 2 (GraphQL)', c2.status === 200 && cd2 && cd2.comments.length > 0, cd2 ? ('comments=' + cd2.comments.length + ' next=' + Boolean(cd2.cursor)) : ('HTTP ' + c2.status + (c2.json && c2.json.error ? ' ' + c2.json.error.message : '')));
      await sleep(GAP_MS);
      const frag = await request('/post/comments?cursor=' + encodeURIComponent(postData.commentsCursor) + '&fragment=1', { headers: { accept: 'text/html' } });
      report('comments fragment', frag.status === 200 && frag.text.indexOf('<html') === -1 && frag.headers.get('x-fb-next-cursor') !== null, 'HTTP ' + frag.status + ' next=' + Boolean(frag.headers.get('x-fb-next-cursor')));
    } else {
      report('comments cursor present', false, '帖子没有 commentsCursor，无法测试翻页');
    }
  }

  if (authBlocked) {
    console.log('RESULT auth required: 请更新 FB_COOKIE（本地 .dev.vars 与 wrangler secret put FB_COOKIE）后重跑。');
    process.exit(2);
  }
  console.log('RESULT ' + (failures === 0 ? 'ALL PASS' : failures + ' failure(s)'));
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('[verify] exception:', err && err.stack ? err.stack : err);
  process.exit(1);
});
