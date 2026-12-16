import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { createMemoryCaches } from '../scripts/dev.mjs';
import {
  translateText, resetTranslateState, normalizeTranslateTarget,
  md5Hex, splitTranslationText, TRANSLATE_TARGETS
} from '../src/translate.js';

beforeEach(() => {
  globalThis.caches = createMemoryCaches();
  resetTranslateState();
});

after(() => {
  delete globalThis.caches;
});

const SECRET = '109984457';
const UUID = 'test-uuid-1234';

function makeMock(options) {
  const opts = options || {};
  const state = { pageCalls: 0, apiCalls: 0, apiBodies: [], apiHeaders: [], cookies: [], authFailures: opts.authFailures || 0 };
  const fetchImpl = async function (url, init) {
    const target = String(url);
    const req = init || {};
    if (target.indexOf('fanyi.sogou.com/text') !== -1) {
      state.pageCalls += 1;
      const headers = new Headers({ 'content-type': 'text/html; charset=utf-8' });
      headers.append('set-cookie', 'SUV=test-suv; Path=/; HttpOnly');
      headers.append('set-cookie', 'SUID=test-suid; Path=/');
      return new Response('<!doctype html><html><script>window.__INITIAL_STATE__={"secretCode":' + SECRET + ',"uuid":"' + UUID + '"}</script></html>', { status: 200, headers: headers });
    }
    if (target.indexOf('/api/transpc/text/result') !== -1) {
      state.apiCalls += 1;
      const headers = req.headers || {};
      state.apiHeaders.push(headers);
      const body = JSON.parse(req.body || '{}');
      state.apiBodies.push(body);
      state.cookies.push(headers.cookie || '');
      if (state.authFailures > 0) {
        state.authFailures -= 1;
        return new Response(JSON.stringify({ status: 0, info: 'success', data: { translate: { errorCode: 's10', dit: '' } } }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const source = opts.source || (body.to === 'zh-CHS' ? 'en' : 'zh-CHS');
      let dit;
      if (opts.translate) dit = opts.translate(body.text, body.to);
      else if (opts.upper) dit = body.text.toUpperCase();
      else dit = '译文:' + body.text;
      const response = { status: 0, info: 'success', data: { translate: { errorCode: opts.errorCode || '0', from: source, to: body.to, dit: dit }, detect: { detect: source } } };
      return new Response(JSON.stringify(response), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    throw new Error('unexpected URL: ' + target);
  };
  return { ctx: { env: {}, fetchImpl: fetchImpl }, state: state };
}

test('translation: MD5 vectors and Sogou signature match captured request', function () {
  assert.equal(md5Hex(''), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(md5Hex('hello'), '5d41402abc4b2a76b9719d911017c592');
  assert.equal(md5Hex('auto' + 'zh-CHS' + 'Hello world, this is a test for translation.' + '109984457'), '38fc04cf79af5133e9ab6c2936e93cff');
});

test('translation: target normalization defaults to Simplified Chinese', function () {
  assert.deepEqual(TRANSLATE_TARGETS.map(function (x) { return x.code; }), ['zh-CHS', 'en', 'ja', 'ko', 'fr', 'de', 'ru', 'es']);
  assert.equal(normalizeTranslateTarget(undefined), 'zh-CHS');
  assert.equal(normalizeTranslateTarget(''), 'zh-CHS');
  assert.equal(normalizeTranslateTarget('zh-CN'), 'zh-CHS');
  assert.equal(normalizeTranslateTarget('zh_hans'), 'zh-CHS');
  assert.equal(normalizeTranslateTarget('EN'), 'en');
  assert.equal(normalizeTranslateTarget('ja'), 'ja');
  assert.equal(normalizeTranslateTarget('ko'), 'ko');
  assert.equal(normalizeTranslateTarget('fr'), 'fr');
  assert.equal(normalizeTranslateTarget('de'), 'de');
  assert.equal(normalizeTranslateTarget('ru'), 'ru');
  assert.equal(normalizeTranslateTarget('es'), 'es');
  assert.equal(normalizeTranslateTarget('xx'), '');
});

test('translation: sends Sogou page cookies + signed JSON API request and defaults to zh-CHS', async function () {
  const mock = makeMock();
  const result = await translateText(mock.ctx, 'Hello world.');
  assert.equal(result.translation, '译文:Hello world.');
  assert.equal(result.from, 'en');
  assert.equal(result.to, 'zh-CHS');
  assert.equal(result.same, false);
  assert.equal(result.engine, 'sogou');
  assert.equal(mock.state.pageCalls, 1);
  assert.equal(mock.state.apiCalls, 1);
  const body = mock.state.apiBodies[0];
  assert.equal(body.from, 'auto');
  assert.equal(body.to, 'zh-CHS');
  assert.equal(body.text, 'Hello world.');
  assert.equal(body.client, 'pc');
  assert.equal(body.fr, 'browser_pc');
  assert.equal(body.needQc, 1);
  assert.equal(body.uuid, UUID);
  assert.equal(body.exchange, false);
  assert.equal(body.s, md5Hex('auto' + 'zh-CHS' + 'Hello world.' + SECRET));
  const headers = mock.state.apiHeaders[0];
  assert.equal(headers.origin, 'https://fanyi.sogou.com');
  assert.match(headers.referer, /fanyi\.sogou\.com\/text/);
  assert.equal(headers['content-type'], 'application/json;charset=UTF-8');
  assert.match(mock.state.cookies[0], /SUV=test-suv/);
  assert.match(mock.state.cookies[0], /SUID=test-suid/);
});

test('translation: explicit target, empty text, invalid target and errors', async function () {
  const mock = makeMock();
  const toEn = await translateText(mock.ctx, '你好，世界。', { to: 'en' });
  assert.equal(toEn.translation, '译文:你好，世界。');
  assert.equal(toEn.to, 'en');
  assert.equal(mock.state.apiBodies[0].to, 'en');

  const empty = await translateText(mock.ctx, '   ');
  assert.equal(empty.translation, '');
  assert.equal(empty.same, true);

  await assert.rejects(() => translateText(mock.ctx, 'Hello', { to: 'invalid' }), function (err) {
    return err && err.status === 400 && err.code === 'BAD_REQUEST';
  });

  const failing = makeMock({ errorCode: 's10' });
  await assert.rejects(() => translateText(failing.ctx, 'Hello'), function (err) {
    return err && err.status === 502 && err.code === 'UPSTREAM_ERROR' && /s10/.test(err.message);
  });
});

test('translation: long text is chunked, translated per chunk and rejoined', async function () {
  const mock = makeMock({ upper: true });
  const original = ('A quick brown fox jumps over the lazy dog. ').repeat(70).trim();
  assert.ok(original.length > 1800);
  const chunks = splitTranslationText(original, 1800);
  assert.ok(chunks.length >= 2);
  assert.equal(chunks.map(function (c) { return c.text + c.sep; }).join(''), original);
  const result = await translateText(mock.ctx, original);
  assert.equal(mock.state.apiCalls, chunks.length);
  assert.equal(result.translation, original.toUpperCase());
  assert.equal(result.same, false);
});

test('translation: result cache avoids repeat Sogou calls', async function () {
  const mock = makeMock();
  const first = await translateText(mock.ctx, 'Good morning, world.');
  const callsAfterFirst = mock.state.apiCalls;
  const second = await translateText(mock.ctx, 'Good morning, world.');
  assert.equal(second.translation, first.translation);
  assert.equal(mock.state.apiCalls, callsAfterFirst);
  const other = await translateText(mock.ctx, 'Good morning, world.', { to: 'en' });
  assert.notEqual(other.to, 'zh-CHS');
  assert.equal(mock.state.apiCalls, callsAfterFirst + 1);
});

test('translation: expired/rotated Sogou session is refreshed once on s10', async function () {
  const mock = makeMock();
  await translateText(mock.ctx, 'First text.');
  assert.equal(mock.state.pageCalls, 1);
  assert.equal(mock.state.apiCalls, 1);
  mock.state.authFailures = 1;
  const result = await translateText(mock.ctx, 'Second text.');
  assert.equal(result.translation, '译文:Second text.');
  assert.equal(mock.state.pageCalls, 2);
  assert.equal(mock.state.apiCalls, 3);
});

test('translation: same-language result keeps same=true', async function () {
  const mock = makeMock({ translate: function (text) { return text; } });
  const result = await translateText(mock.ctx, '已经是中文');
  assert.equal(result.translation, '已经是中文');
  assert.equal(result.same, true);
});
