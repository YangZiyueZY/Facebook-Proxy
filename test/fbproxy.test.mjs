import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import worker from '../src/index.js';
import { resetTranslateState } from '../src/translate.js';
import { parsePostHtml, parseProfileHtml, parseSearchHtml, decodeMediaToken, proxyMediaUrl } from '../src/fbclient.js';
import {
  POST_URL, REEL_URL, MEDIA_BYTES,
  COMMENT_CURSOR, PROFILE_CURSOR, SEARCH_CURSOR, FEEDBACK_ID,
  postHtml, profileHtml, searchHtml, reelHtml,
  searchGqlText, profileGqlText, commentsGqlText
} from './fb-fixtures.mjs';

function makeCache() {
  const store = new Map();
  return {
    default: {
      async match(request) {
        const entry = store.get(request.url);
        if (!entry) return undefined;
        return new Response(entry.body.slice(), { status: entry.status, headers: new Headers(entry.headers) });
      },
      async put(request, response) {
        const body = Buffer.from(await response.arrayBuffer());
        store.set(request.url, { body: body, status: response.status, headers: Array.from(response.headers.entries()) });
      }
    }
  };
}

beforeEach(() => {
  globalThis.caches = makeCache();
  resetTranslateState();
});

after(() => {
  delete globalThis.caches;
});

function makeEnv(options) {
  const opts = options || {};
  const cookie = 'cookie' in opts ? opts.cookie : 'c_user=1001; xs=test-xs; datr=test-datr';
  const calls = { pages: [], media: [], graphql: [], sogou: [] };
  const FETCH_IMPL = async function (url, init) {
    const target = String(url);
    const headers = new Headers((init && init.headers) || {});
    if (target.indexOf('fbcdn.net') !== -1) {
      calls.media.push({ url: target, headers: headers });
      const type = target.indexOf('.mp4') !== -1 ? 'video/mp4' : 'image/jpeg';
      const range = headers.get('range');
      if (range) {
        const found = /^bytes=(\d+)-(\d+)?$/.exec(range);
        const start = found ? Number(found[1]) : 0;
        const end = found && found[2] !== undefined ? Math.min(Number(found[2]), MEDIA_BYTES.length - 1) : MEDIA_BYTES.length - 1;
        const chunk = MEDIA_BYTES.subarray(start, end + 1);
        return new Response(chunk, {
          status: 206,
          headers: {
            'content-type': type,
            'content-length': String(chunk.length),
            'content-range': 'bytes ' + start + '-' + end + '/' + MEDIA_BYTES.length,
            'accept-ranges': 'bytes'
          }
        });
      }
      return new Response(MEDIA_BYTES, {
        status: 200,
        headers: { 'content-type': type, 'content-length': String(MEDIA_BYTES.length), 'accept-ranges': 'bytes' }
      });
    }
    if (target.indexOf('/api/graphql') !== -1) {
      const form = new URLSearchParams((init && init.body) || '');
      const friendly = form.get('fb_api_req_friendly_name') || '';
      let variables = {};
      try { variables = JSON.parse(form.get('variables') || '{}'); } catch (err) { variables = {}; }
      calls.graphql.push({ friendly: friendly, docId: form.get('doc_id') || '', variables: variables, headers: headers, form: form });
      let text = '';
      if (friendly === 'SearchCometResultsPaginatedResultsQuery') text = searchGqlText();
      else if (friendly === 'ProfileCometTimelineFeedRefetchQuery') text = profileGqlText();
      else if (friendly === 'CommentsListComponentsPaginationQuery') text = commentsGqlText();
      else return new Response('unexpected GraphQL operation', { status: 500, headers: { 'content-type': 'text/plain' } });
      return new Response(text, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
    }
    if (target.indexOf('fanyi.sogou.com') !== -1) {
      if (target.indexOf('/api/transpc/text/result') !== -1) {
        const body = JSON.parse((init && init.body) || '{}');
        calls.sogou.push({ kind: 'api', body: body, headers: headers });
        const payload = {
          status: 0, info: 'success',
          data: {
            translate: { errorCode: '0', from: 'en', to: body.to, dit: '[zh]' + body.text },
            detect: { detect: 'en' }
          }
        };
        return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
      }
      calls.sogou.push({ kind: 'page', url: target });
      const pageHeaders = new Headers({ 'content-type': 'text/html; charset=utf-8' });
      pageHeaders.append('set-cookie', 'SUV=test-suv; Path=/; HttpOnly');
      pageHeaders.append('set-cookie', 'SUID=test-suid; Path=/');
      return new Response('<!doctype html><html><script>window.__INITIAL_STATE__={"secretCode":109984457,"uuid":"test-uuid-1234"}</script></html>', { status: 200, headers: pageHeaders });
    }
    calls.pages.push({ url: target, headers: headers });
    if (target.indexOf('EVILREDIRECT') !== -1) {
      return new Response(null, { status: 302, headers: { location: 'https://example.com/leak' } });
    }
    if (target.indexOf('/share/p/GOODSHARE/') !== -1) {
      return new Response(null, { status: 302, headers: { location: POST_URL } });
    }
    const htmlHeaders = { 'content-type': 'text/html; charset=utf-8' };
    if (target.indexOf('/search/') !== -1) return new Response(searchHtml(), { status: 200, headers: htmlHeaders });
    if (target.indexOf('/reel/') !== -1) return new Response(reelHtml(), { status: 200, headers: htmlHeaders });
    if (target.indexOf('profile.php') !== -1 || target === 'https://www.facebook.com/wongchai.kangkeeree.7') {
      return new Response(profileHtml(), { status: 200, headers: htmlHeaders });
    }
    if (target.indexOf('/posts/') !== -1) return new Response(postHtml(), { status: 200, headers: htmlHeaders });
    return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });
  };
  return { FB_COOKIE: cookie, FETCH_IMPL: FETCH_IMPL, calls: calls };
}

async function call(path, options) {
  const opts = options || {};
  const env = opts.env || makeEnv();
  const url = /^https?:\/\//.test(path) ? path : 'https://proxy.test' + path;
  const init = { method: opts.method || 'GET', headers: opts.headers || {} };
  if (opts.body !== undefined) init.body = opts.body;
  const pending = [];
  const ctx = {
    waitUntil: function (promise) { pending.push(Promise.resolve(promise)); },
    passThroughOnException: function () {}
  };
  const response = await worker.fetch(new Request(url, init), env, ctx);
  const body = Buffer.from(await response.arrayBuffer());
  await Promise.allSettled(pending);
  const noBody = response.status === 204 || response.status === 205 || response.status === 304 || init.method === 'HEAD';
  return new Response(noBody ? null : body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

async function jsonOf(response) {
  return JSON.parse(await response.text());
}

/* ------------------------------------------------------------------ */
/* Data layer: pure parsers                                            */
/* ------------------------------------------------------------------ */

test('parsePostHtml: album photos, stats, reactions and nested comment', function () {
  const post = parsePostHtml(postHtml(), POST_URL, {});
  assert.equal(post.id, '2925874727788672');
  assert.equal(post.author.name, 'Wongchai Kangkeeree');
  assert.equal(post.author.href, '/u/wongchai.kangkeeree.7');
  assert.match(post.author.avatar, /^\/media\//);
  assert.match(post.text, /Qiqi is here/);
  assert.equal(post.media.length, 2);
  assert.deepEqual(post.media.map(function (m) { return m.type; }), ['photo', 'photo']);
  assert.equal(post.media[0].width, 801);
  assert.equal(post.media[1].height, 1002);
  assert.ok(post.media[0].src.indexOf('/media/') === 0);
  assert.match(decodeMediaToken(post.media[0].src.slice('/media/'.length)), /^https:\/\/scontent-/);
  assert.deepEqual(post.stats, { reactions: 216, comments: 9, shares: 13 });
  assert.deepEqual(post.reactions[0], { name: 'Like', count: 143 });
  assert.equal(post.comments.length, 1);
  assert.equal(post.comments[0].text, 'Beautiful!');
  assert.equal(post.comments[0].replies.length, 1);
  assert.equal(post.comments[0].replies[0].text, 'Thank you!');
  assert.match(post.comments[0].replies[0].author.href, /^\/u\/id:1001$/);
  assert.equal(post.url, POST_URL);
  assert.equal(post.href, '/post?url=' + encodeURIComponent(POST_URL));
  assert.equal(post.commentsCursor, COMMENT_CURSOR);
  assert.equal(post.feedbackId, FEEDBACK_ID);
});

test('parsePostHtml: album and reel video media', function () {
  const post = parsePostHtml(postHtml(), POST_URL, {});
  assert.ok(post.media.length >= 1);
  const p = parsePostHtml(reelHtml(), REEL_URL, {});
  assert.equal(p.id, '2751570758552404');
  assert.equal(p.url, REEL_URL);
  assert.equal(p.author.name, 'Wongchai Kangkeeree');
  assert.match(p.author.avatar, /^\/media\//);
  assert.match(p.text, /Reel caption/);
  assert.equal(p.media.length, 1);
  assert.equal(p.media[0].type, 'video');
  assert.equal(p.media[0].width, 720);
  assert.match(p.media[0].poster, /^\/media\//);
  assert.match(decodeMediaToken(p.media[0].src.slice('/media/'.length)), /video\.mp4/);
});

test('parseProfileHtml: header, social text, timeline and photos', function () {
  const profile = parseProfileHtml(profileHtml(), 'https://www.facebook.com/wongchai.kangkeeree.7', {}, { handle: 'wongchai.kangkeeree.7' });
  assert.equal(profile.user.name, 'Wongchai Kangkeeree');
  assert.equal(profile.user.href, '/u/wongchai.kangkeeree.7');
  assert.equal(profile.user.followersText, '27K followers');
  assert.equal(profile.user.followingText, 'Following 2,791');
  assert.equal(profile.user.bio, 'Cosplay and photography');
  assert.equal(profile.user.verified, true);
  assert.match(profile.user.avatar, /^\/media\//);
  assert.match(profile.user.cover, /^\/media\//);
  assert.equal(profile.posts.length, 1);
  assert.equal(profile.posts[0].id, '2925874727788672');
  assert.equal(profile.posts[0].comments.length, 0);
  assert.equal(profile.posts[0].media.length, 2);
  assert.equal(profile.photos.length, 1);
  assert.match(profile.photos[0].src, /^\/media\//);
  assert.equal(profile.cursor, PROFILE_CURSOR);
});

test('parseSearchHtml: post results, profile results and cursor', function () {
  const page = parseSearchHtml(searchHtml(), 'posts', {}, 'genshin');
  assert.equal(page.query, 'genshin');
  assert.equal(page.posts.length, 1);
  assert.equal(page.posts[0].text, 'Search result from Genshin Impact');
  assert.equal(page.profiles.length, 1);
  assert.equal(page.profiles[0].name, 'Genshin Impact');
  assert.equal(page.profiles[0].kind, 'page');
  assert.equal(page.profiles[0].href, '/u/Genshinimpact');
  assert.match(page.profiles[0].avatar, /^\/media\//);
  assert.equal(page.cursor, SEARCH_CURSOR);
});

test('media helpers: allowlist and token round-trip', function () {
  const allowed = 'https://scontent-sin6-2.xx.fbcdn.net/v/t39/test.jpg?x=1';
  assert.match(proxyMediaUrl(allowed), /^\/media\//);
  assert.equal(proxyMediaUrl('https://example.com/a.jpg'), '');
  assert.equal(proxyMediaUrl('http://scontent.xx.fbcdn.net/a.jpg'), '');
  assert.equal(decodeMediaToken(proxyMediaUrl(allowed).slice('/media/'.length)), allowed);
  assert.equal(decodeMediaToken('not-valid'), '');
});

/* ------------------------------------------------------------------ */
/* Worker: SSR pages, API, errors                                      */
/* ------------------------------------------------------------------ */

test('worker: post page renders target content and HTML cache HITs', async function () {
  const env = makeEnv();
  const path = '/post?url=' + encodeURIComponent(POST_URL);
  const first = await call(path, { env: env });
  assert.equal(first.status, 200);
  assert.match(first.headers.get('content-type'), /text\/html/);
  assert.equal(first.headers.get('cache-control'), 'public, max-age=120, s-maxage=120');
  const html = await first.text();
  assert.match(html, /Qiqi is here/);
  assert.match(html, /\/media\//);
  assert.match(html, /216/); // reaction total rendered somewhere
  const pageFetchesBefore = env.calls.pages.length;
  const second = await call(path, { env: env });
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('x-proxy-cache'), 'HIT');
  await second.text();
  assert.equal(env.calls.pages.length, pageFetchesBefore, 'cache HIT must not fetch Facebook again');
});

test('worker: follows a Facebook redirect and blocks an off-platform redirect', async function () {
  const env = makeEnv();
  const share = await call('/api/post?url=' + encodeURIComponent('https://www.facebook.com/share/p/GOODSHARE/'), { env: env });
  assert.equal(share.status, 200);
  const shared = await jsonOf(share);
  assert.equal(shared.ok, true);
  assert.equal(shared.data.id, '2925874727788672');

  const env2 = makeEnv();
  const evil = await call('/api/post?url=' + encodeURIComponent('https://www.facebook.com/EVILREDIRECT'), { env: env2 });
  assert.equal(evil.status, 400);
  const body = await jsonOf(evil);
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'BAD_REQUEST');
  assert.match(body.error.message, /Facebook 之外/);
});

test('worker: home, search, profile, docs and reel routes render', async function () {
  const env = makeEnv();
  const home = await call('/', { env: env });
  assert.equal(home.status, 200);
  assert.match(await home.text(), /FB Proxy/);

  const searchRes = await call('/search?q=genshin&tab=posts', { env: env });
  assert.equal(searchRes.status, 200);
  assert.match(await searchRes.text(), /Search result from Genshin Impact/);

  const profileRes = await call('/u/wongchai.kangkeeree.7', { env: env });
  assert.equal(profileRes.status, 200);
  assert.match(await profileRes.text(), /Cosplay and photography/);

  const docs = await call('/docs', { env: env });
  assert.equal(docs.status, 200);
  assert.match(await docs.text(), /\/api\/post/);

  const reel = await call('/api/post?url=' + encodeURIComponent(REEL_URL), { env: env });
  assert.equal(reel.status, 200);
  const reelData = await jsonOf(reel);
  assert.equal(reelData.ok, true);
  assert.equal(reelData.data.media[0].type, 'video');
});

test('worker: JSON API envelope, CORS headers and error codes', async function () {
  const env = makeEnv();
  const postRes = await call('/api/post?url=' + encodeURIComponent(POST_URL), { env: env });
  assert.equal(postRes.status, 200);
  assert.equal(postRes.headers.get('access-control-allow-origin'), '*');
  assert.equal(postRes.headers.get('cache-control'), 'public, max-age=60');
  const post = await jsonOf(postRes);
  assert.equal(post.ok, true);
  assert.equal(post.data.id, '2925874727788672');
  assert.equal(post.data.media.length, 2);

  const profileRes = await call('/api/profile/wongchai.kangkeeree.7', { env: env });
  assert.equal(profileRes.status, 200);
  const profile = await jsonOf(profileRes);
  assert.equal(profile.ok, true);
  assert.equal(profile.data.user.name, 'Wongchai Kangkeeree');

  const searchRes = await call('/api/search?q=genshin&tab=posts', { env: env });
  assert.equal(searchRes.status, 200);
  const search = await jsonOf(searchRes);
  assert.equal(search.ok, true);
  assert.equal(search.data.posts.length, 1);
  assert.equal(search.data.profiles.length, 1);

  const missing = await call('/api/search', { env: env });
  assert.equal(missing.status, 400);
  const missingBody = await jsonOf(missing);
  assert.equal(missingBody.ok, false);
  assert.equal(missingBody.error.code, 'BAD_REQUEST');
  assert.equal(missingBody.error.status, 400);
  assert.equal(missingBody.error.authRequired, false);

  const nope = await call('/api/nope', { env: env });
  assert.equal(nope.status, 404);
  assert.equal((await jsonOf(nope)).error.code, 'NOT_FOUND');
});

test('worker: bad inputs do not reach Facebook', async function () {
  const env = makeEnv();
  const badHost = await call('/api/post?url=' + encodeURIComponent('https://example.com/foo'), { env: env });
  assert.equal(badHost.status, 400);
  assert.equal((await jsonOf(badHost)).error.code, 'BAD_REQUEST');

  const emptyPost = await call('/post', { env: env });
  assert.equal(emptyPost.status, 400);
  assert.match(await emptyPost.text(), /缺少帖子链接/);

  const badProfile = await call('/api/profile/id%3A%2F%2Fbad', { env: env });
  assert.equal(badProfile.status, 400);
  assert.equal((await jsonOf(badProfile)).error.code, 'BAD_REQUEST');

  assert.equal(env.calls.pages.length, 0, 'invalid inputs must not trigger upstream requests');
});

test('worker: search needs a cookie, public posts still work logged out', async function () {
  const env = makeEnv({ cookie: '' });
  const page = await call('/search?q=genshin', { env: env, headers: { cookie: 'fbp_lang=zh' } });
  assert.equal(page.status, 401);
  const html = await page.text();
  assert.match(html, /FB_COOKIE/);
  assert.equal(env.calls.pages.length, 0);

  const api = await call('/api/search?q=genshin', { env: env });
  assert.equal(api.status, 401);
  const body = await jsonOf(api);
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'AUTH_REQUIRED');
  assert.equal(body.error.authRequired, true);

  const post = await call('/api/post?url=' + encodeURIComponent(POST_URL), { env: env });
  assert.equal(post.status, 200);
  assert.equal((await jsonOf(post)).ok, true);
});

/* ------------------------------------------------------------------ */
/* Worker: media, settings, cache, method handling                     */
/* ------------------------------------------------------------------ */

test('worker: media proxy caches full images, passes Range through and blocks bad hosts', async function () {
  const env = makeEnv();
  const postRes = await call('/api/post?url=' + encodeURIComponent(POST_URL), { env: env });
  const post = await jsonOf(postRes);
  const photo = post.data.media[0];

  const first = await call(photo.src, { env: env });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'image/jpeg');
  assert.equal(first.headers.get('x-proxy-cache'), null);
  assert.deepEqual(Buffer.from(await first.arrayBuffer()), MEDIA_BYTES);
  assert.equal(env.calls.media.length, 1);
  assert.equal(env.calls.media[0].headers.get('cookie'), null, 'media requests must not carry the Facebook cookie');

  const second = await call(photo.src, { env: env });
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('x-proxy-cache'), 'HIT');
  await second.arrayBuffer();
  assert.equal(env.calls.media.length, 1, 'cached media should not hit upstream');

  const ranged = await call(photo.src, { env: env, headers: { range: 'bytes=0-9' } });
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get('content-range'), 'bytes 0-9/' + MEDIA_BYTES.length);
  assert.equal((await ranged.arrayBuffer()).byteLength, 10);
  assert.equal(env.calls.media.length, 2, 'range requests bypass the cache');

  const badToken = Buffer.from('https://example.com/x.jpg').toString('base64url');
  const bad = await call('/media/' + badToken, { env: env });
  assert.equal(bad.status, 400);
  await bad.text();
});

test('worker: settings cookie, language-aware pages, health and preflight', async function () {
  const env = makeEnv();
  const settings = await call('/settings?lang=en&back=%2Fsearch%3Fq%3Dtest', { env: env });
  assert.equal(settings.status, 302);
  assert.equal(settings.headers.get('location'), '/search?q=test');
  assert.match(settings.headers.get('set-cookie'), /fbp_lang=en/);
  await settings.text();

  const unsafe = await call('/settings?lang=zh&back=//evil.example/x', { env: env });
  assert.equal(unsafe.status, 302);
  assert.equal(unsafe.headers.get('location'), '/');
  await unsafe.text();

  const homeEn = await call('/', { env: env, headers: { cookie: 'fbp_lang=en' } });
  assert.equal(homeEn.status, 200);
  assert.match(await homeEn.text(), /<html lang="en"/);

  const homeZh = await call('/', { env: env });
  assert.match(await homeZh.text(), /<html lang="zh-CN"/);

  const health = await call('/health', { env: env });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  const healthBody = await health.text();
  const healthJson = JSON.parse(healthBody);
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.service, 'facebook-proxy');
  assert.equal(healthJson.cookieConfigured, true);
  assert.equal(healthJson.relayConfigured, false);
  assert.equal(healthBody.indexOf('xs=test-xs'), -1, 'health must not leak cookie values');

  const preflight = await call('/api/search', { env: env, method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.match(preflight.headers.get('access-control-allow-methods'), /GET/);
  await preflight.text();
});

test('worker: unsupported methods and unknown pages return correct error formats', async function () {
  const env = makeEnv();
  const apiPost = await call('/api/search', { env: env, method: 'POST' });
  assert.equal(apiPost.status, 405);
  assert.match(apiPost.headers.get('content-type'), /application\/json/);
  const apiBody = await jsonOf(apiPost);
  assert.equal(apiBody.ok, false);
  assert.equal(apiBody.error.code, 'METHOD_NOT_ALLOWED');

  const pagePost = await call('/post', { env: env, method: 'POST' });
  assert.equal(pagePost.status, 405);
  assert.match(pagePost.headers.get('content-type'), /text\/html/);
  assert.match(await pagePost.text(), /405/);

  const missing = await call('/does-not-exist', { env: env });
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /404/);

  const favicon = await call('/favicon.ico', { env: env });
  assert.equal(favicon.status, 200);
  assert.match(favicon.headers.get('content-type'), /image\/svg/);
  await favicon.text();
});


/* ------------------------------------------------------------------ */
/* Pagination (opaque cursors + GraphQL replay)                        */
/* ------------------------------------------------------------------ */

test('worker: search pagination uses opaque cursors and GraphQL', async function () {
  const env = makeEnv();
  const base = '/api/search?q=genshin&tab=posts';
  let res = await call(base, { env: env });
  let body = await jsonOf(res);
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.data.posts.length, 1);
  assert.match(body.data.cursor, /^c_[a-f0-9]{24}$/);
  const token = body.data.cursor;

  res = await call(base + '&cursor=' + token, { env: env });
  body = await jsonOf(res);
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.data.posts.length, 1);
  assert.equal(body.data.posts[0].text, 'Search page two post');
  assert.equal(body.data.cursor, null);
  assert.equal(env.calls.graphql.length, 1);
  const gql = env.calls.graphql[0];
  assert.equal(gql.friendly, 'SearchCometResultsPaginatedResultsQuery');
  assert.equal(gql.docId, '30075047865515231');
  assert.equal(gql.variables.cursor, SEARCH_CURSOR);
  assert.equal(gql.variables.args.text, 'genshin');
  assert.equal(gql.variables.args.experience.type, 'POSTS_TAB');
  assert.equal(gql.variables.feedLocation, 'SEARCH');
  assert.equal(gql.headers.get('x-fb-lsd'), 'test-lsd-token');
  assert.equal(gql.headers.get('x-asbd-id'), '359341');
  assert.equal(gql.headers.get('cookie'), env.FB_COOKIE);
  assert.equal(gql.form.get('fb_dtsg'), 'test-dtsg');
  assert.equal(gql.form.get('jazoest'), '2' + String(Array.from('test-dtsg').reduce(function (sum, ch) { return sum + ch.charCodeAt(0); }, 0)));

  const mismatchQ = await call('/api/search?q=other&tab=posts&cursor=' + token, { env: env });
  assert.equal(mismatchQ.status, 400);
  assert.equal((await jsonOf(mismatchQ)).error.code, 'BAD_REQUEST');
  const mismatchTab = await call('/api/search?q=genshin&tab=videos&cursor=' + token, { env: env });
  assert.equal(mismatchTab.status, 400);
  const missing = await call(base + '&cursor=c_000000000000000000000000', { env: env });
  assert.equal(missing.status, 400);
  assert.match((await jsonOf(missing)).error.message, /翻页状态已过期/);
});

test('worker: search HTML, fragment endpoints and no-JS fallback', async function () {
  const env = makeEnv();
  const first = await call('/api/search?q=genshin&tab=posts', { env: env });
  const token = (await jsonOf(first)).data.cursor;

  let res = await call('/search?q=genshin&tab=posts&cursor=' + token, { env: env });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Search page two post/);

  res = await call('/search?q=genshin&tab=posts&cursor=' + token + '&fragment=1', { env: env });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-fb-next-cursor'), '');
  const fragment = await res.text();
  assert.match(fragment, /Search page two post/);
  assert.doesNotMatch(fragment, /<html/i);
});

test('worker: profile pagination via opaque cursor and fragment', async function () {
  const env = makeEnv();
  let res = await call('/api/profile/wongchai.kangkeeree.7', { env: env });
  let body = await jsonOf(res);
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.data.posts.length, 1);
  assert.match(body.data.cursor, /^c_[a-f0-9]{24}$/);
  const token = body.data.cursor;

  res = await call('/api/profile/wongchai.kangkeeree.7?cursor=' + token, { env: env });
  body = await jsonOf(res);
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.data.posts.length, 2);
  assert.equal(body.data.posts[0].text, 'Profile page two post one');
  assert.equal(body.data.posts[1].text, 'Profile page two post two');
  assert.match(body.data.cursor, /^c_/);
  assert.equal(env.calls.graphql.length, 1);
  const gql = env.calls.graphql[0];
  assert.equal(gql.friendly, 'ProfileCometTimelineFeedRefetchQuery');
  assert.equal(gql.docId, '29561801190145173');
  assert.equal(gql.variables.id, '1001');
  assert.equal(gql.variables.cursor, PROFILE_CURSOR);
  assert.equal(gql.variables.omitPinnedPost, true);
  assert.equal(gql.variables.__relay_internal__pv__TestFlagrelayprovider, true);
  assert.equal(gql.variables.postedBy.group, 'OWNER');
  assert.equal(gql.headers.get('x-fb-lsd'), 'test-lsd-token');

  res = await call('/u/wongchai.kangkeeree.7?cursor=' + token + '&fragment=1', { env: env });
  assert.equal(res.status, 200);
  const fragment = await res.text();
  assert.match(fragment, /Profile page two post one/);
  assert.match(fragment, /Profile page two post two/);
  assert.match(res.headers.get('x-fb-next-cursor'), /^c_/);
  assert.doesNotMatch(fragment, /<html/i);

  res = await call('/u/wongchai.kangkeeree.7?cursor=' + token, { env: env });
  assert.equal(res.status, 200);
  const full = await res.text();
  assert.match(full, /Profile page two post one/);
  assert.match(full, /<html/i);
});

test('worker: comment pagination via opaque cursor and fragment', async function () {
  const env = makeEnv();
  const postPath = '/api/post?url=' + encodeURIComponent(POST_URL);
  let res = await call(postPath, { env: env });
  let body = await jsonOf(res);
  assert.equal(res.status, 200);
  assert.equal(body.data.comments.length, 1);
  assert.equal(body.data.feedbackId, 'ZmVlZGJhY2s6dGVzdGZlZWRiYWNr');
  assert.match(body.data.commentsCursor, /^c_[a-f0-9]{24}$/);
  const token = body.data.commentsCursor;

  res = await call('/api/post/comments?cursor=' + token, { env: env });
  body = await jsonOf(res);
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.data.comments.length, 2);
  assert.equal(body.data.comments[0].text, 'More comments loaded');
  assert.equal(body.data.comments[1].author.name, 'Second Commenter');
  assert.match(body.data.cursor, /^c_/);
  assert.equal(env.calls.graphql.length, 1);
  const gql = env.calls.graphql[0];
  assert.equal(gql.friendly, 'CommentsListComponentsPaginationQuery');
  assert.equal(gql.docId, '28308743072135464');
  assert.equal(gql.variables.id, 'ZmVlZGJhY2s6dGVzdGZlZWRiYWNr');
  assert.equal(gql.variables.commentsAfterCursor, COMMENT_CURSOR);
  assert.equal(gql.variables.commentsAfterCount, -1);
  assert.equal(gql.variables.feedLocation, 'POST_PERMALINK_DIALOG');

  res = await call('/post/comments?cursor=' + token + '&fragment=1', { env: env });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.match(res.headers.get('x-fb-next-cursor'), /^c_/);
  const fragment = await res.text();
  assert.match(fragment, /More comments loaded/);
  assert.match(fragment, /Another loaded comment/);
  assert.doesNotMatch(fragment, /<html/i);

  res = await call('/api/post/comments?url=' + encodeURIComponent(POST_URL), { env: env });
  assert.equal(res.status, 200);
  body = await jsonOf(res);
  assert.equal(body.data.comments.length, 2);
  assert.equal(body.data.comments[0].text, 'More comments loaded');

  const bad = await call('/post/comments?cursor=c_000000000000000000000000&fragment=1', { env: env });
  assert.equal(bad.status, 400);
});


/* ------------------------------------------------------------------ */
/* Translation API (Sogou)                                             */
/* ------------------------------------------------------------------ */

test('worker: /api/translate POST defaults to zh-CHS and calls Sogou without FB cookie', async function () {
  const env = makeEnv({ cookie: '' });
  const res = await call('/api/translate', {
    method: 'POST', env: env,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Hello world' })
  });
  const body = await jsonOf(res);
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.data.translation, '[zh]Hello world');
  assert.equal(body.data.to, 'zh-CHS');
  assert.equal(body.data.from, 'en');
  assert.equal(body.data.same, false);
  assert.equal(body.data.engine, 'sogou');
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(env.calls.sogou.length, 2);
  assert.equal(env.calls.sogou[0].kind, 'page');
  const apiCall = env.calls.sogou[1];
  assert.equal(apiCall.kind, 'api');
  assert.equal(apiCall.body.to, 'zh-CHS');
  assert.equal(apiCall.body.text, 'Hello world');
  assert.equal(apiCall.body.s, '83f11075acebaaa19360211ce78d1822');
});

test('worker: /api/translate target selection, GET fallback and validation', async function () {
  const env = makeEnv();
  const postEn = await call('/api/translate', {
    method: 'POST', env: env, headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ text: '你好，世界。', to: 'en' })
  });
  const enBody = await jsonOf(postEn);
  assert.equal(postEn.status, 200);
  assert.equal(enBody.data.to, 'en');
  assert.equal(enBody.data.translation, '[zh]你好，世界。');

  const getRes = await call('/api/translate?text=' + encodeURIComponent('Good morning') + '&to=ja', { env: env });
  const getBody = await jsonOf(getRes);
  assert.equal(getRes.status, 200);
  assert.equal(getBody.data.to, 'ja');
  assert.equal(getBody.data.translation, '[zh]Good morning');

  const badTarget = await call('/api/translate', {
    method: 'POST', env: env, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Hello', to: 'klingon' })
  });
  assert.equal(badTarget.status, 400);
  assert.equal((await jsonOf(badTarget)).error.code, 'BAD_REQUEST');

  const missing = await call('/api/translate', {
    method: 'POST', env: env, headers: { 'content-type': 'application/json' }, body: JSON.stringify({})
  });
  assert.equal(missing.status, 400);
  assert.equal((await jsonOf(missing)).error.code, 'BAD_REQUEST');

  const wrongType = await call('/api/translate', {
    method: 'POST', env: env, headers: { 'content-type': 'text/plain' }, body: 'Hello'
  });
  assert.equal(wrongType.status, 400);
  assert.equal((await jsonOf(wrongType)).error.code, 'BAD_REQUEST');

  const badJson = await call('/api/translate', {
    method: 'POST', env: env, headers: { 'content-type': 'application/json' }, body: '{bad'
  });
  assert.equal(badJson.status, 400);

  const preflight = await call('/api/translate', { method: 'OPTIONS', env: env, headers: { origin: 'https://example.com', 'access-control-request-method': 'POST' } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-methods'), /POST/);
  assert.match(preflight.headers.get('access-control-allow-headers'), /content-type/i);

  const badMethod = await call('/api/search?q=test&tab=posts', { method: 'POST', env: env, headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(badMethod.status, 405);
  assert.equal((await jsonOf(badMethod)).error.code, 'METHOD_NOT_ALLOWED');
});
