/**
 * test/proxy-fetch.test.mjs
 *
 * 不依赖外网与本机 Clash：测试内自建本地 HTTP 上游、HTTPS 上游和 HTTP 正向代理，
 * 验证 scripts/proxy-fetch.mjs 的代理通道（绝对 URI / CONNECT 隧道 / 压缩 / 重定向 /
 * 流 / 二进制 / AbortSignal / FB_PROXY_DISABLE 开关）以及 scripts/dev.mjs 的本地
 * 开发服务器基本行为（worker 包装、.dev.vars 解析、内存 caches、waitUntil、日志）。
 *
 * 即使 src/index.js 尚未创建本文件也可独立通过。
 * 跑法：node --test test/proxy-fetch.test.mjs
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createProxyFetch } from '../scripts/proxy-fetch.mjs';
import {
  MemoryCache,
  buildEnv,
  createDevServer,
  createMemoryCaches,
  installMemoryCaches,
  loadDevVars,
  loadWorker,
  parseDevVars,
} from '../scripts/dev.mjs';

/* ------------------------------------------------------------------ */
/* 本地测试用自签证书（仅测试；仅 localhost / 127.0.0.1）                 */
/* ------------------------------------------------------------------ */

const TLS_KEY = [
  '-----BEGIN PRIVATE KEY-----',
  'MIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQDT4R6a5bV83+Nt',
  'wgAbtmj5KmcugCcAJGXvBrwhbB8YL8y3gK7cxKW1PLuziXV9E4Sg9Se49KAxEOdd',
  'ubeITs9tPucc09GRp3KWIc7jeXhgUKkD6Hozx7R185GdabaZVPX0Cb0mdKUibj9W',
  'ng2gtzksZvePrAIClasgwXFLa7XQpMhvZeU87X9T1hn22ji6mPSFM0bFJPJiZCWt',
  'q22spUImubRTUTDKrypsMwDk0ciGEBVs6p16xeZLsbxPEBPGWRS9UvCEtOnqs7cA',
  'OTLNKdjDGK5tkNy2lRRksV7zaXWshIBZpBPkr2EiPp0z/eI/+yc0ZKaAFtMJNmXG',
  'g5UiKdqZAgMBAAECggEAIRnN3LgfStN1ZdvFhY7RRn/j38VgkmqdTCLauEP6dZ5e',
  'Fprxdob4NmC3GDzU0IYAld7G5mO9NP0lkCRn8lERockOdRf4aQ9mXOMKPcpnznA7',
  'f2NN2BIOdNDpAlUWFE1MIWR2GvBlLgRYO9F0YpPNSE0LxvPB2qKEOhlOeFBq9p3G',
  'pPa2yguUz4834DkupUeY6bJhB0emkEQrz01sqx8zkhFeO50v8EnCV38XEkQOMnz9',
  'vKyx6mEH+iRbrwDrAg4DiTHp7p9qvdXN9L7qwElRp8Uobb7w0n6jBS+x1cBU+Ob3',
  'rqw1E2mjXOcwxsarsOk5qctQadywrWroMIb/+13YawKBgQD/3PA4gOlIALdkjB4N',
  'KcZ/kb29VHIXTog6reduCI27sVMLRiqzXMziXtPCVgtxjk4NPjFYrTJcJRmQ7Edi',
  'RDmdYikI2MIaXxNYXrOnvFQ+NrBFGSN/YAarwc+G1big5FgeGk6B+TtmeL9HZ6q3',
  'mAG97ucqT1kL/pTXs4deMunBkwKBgQDT/idrYYGmjMpJEKU4V/H4GbHnD/4VTPlb',
  'ncIGJz1GpHwEuk1+jhVsVrJuCxPKG8vHGzj5A9xRACSU96DTI4769SmaDAD6i6AT',
  'J/gyldCKuz6QFn8T92saaq5ccv/DHGmHMwXQidVZWZWYrwwBzFG1tQg2dplVbBSr',
  'ThoEywY+owKBgHFLCEdMtX7/ajUoYeocNFuqUeSyrq4pROMOu+oZ+YBBfW8Bi8jN',
  '757QtF1Zskl+5IqynjEQx7rLZq2oIdeeNBC/NUJIkHIS5UL88/nyxy6hEp4WCoTN',
  'JUcKU3T1z4HWejoiFd8xV58BGlloysvuj97lGRC//8Ly4D8+rFMGokDnAoGASjAc',
  'bXjPHZERzaYUm/YzCMc9OgafvaaVcVlxKCQdTpaLjEAClLJ2jtZ8VQRtZYJ6uvAs',
  '7QBL3tD0/Gj4kEtWYz7e0zk2MnggifOn6VQCijpi95vX1w30HmeNI29fUFGmIJlb',
  'hJJn5n/yWV+RDSQKyFNVT3IL0Rgk15pagqjmQ48CgYBoXyhkGHoTlZlhD86yvO8D',
  'L/3wRlvyMUK+7WNA7liHNbcjCJ4ZRV5mIC8Ed9b3lsOk203dju8v9RrsE2hVp1V0',
  'T6NBbQYRKIt5dbb2eSDDAwiOHgbTneFSwEyV8QtoRpjGXdTgiboatRtztapwTwgg',
  'LOuxPgfblCkpE6s8gb3VMA==',
  '-----END PRIVATE KEY-----',
].join('\n');

const TLS_CERT = [
  '-----BEGIN CERTIFICATE-----',
  'MIIDJzCCAg+gAwIBAgIUXGKn9eyLT6z3ALICv17bde1jzpcwDQYJKoZIhvcNAQEL',
  'BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTIxNjExNTg0MVoYDzIxMjYx',
  'MTIyMTE1ODQxWjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwggEiMA0GCSqGSIb3DQEB',
  'AQUAA4IBDwAwggEKAoIBAQDT4R6a5bV83+NtwgAbtmj5KmcugCcAJGXvBrwhbB8Y',
  'L8y3gK7cxKW1PLuziXV9E4Sg9Se49KAxEOddubeITs9tPucc09GRp3KWIc7jeXhg',
  'UKkD6Hozx7R185GdabaZVPX0Cb0mdKUibj9Wng2gtzksZvePrAIClasgwXFLa7XQ',
  'pMhvZeU87X9T1hn22ji6mPSFM0bFJPJiZCWtq22spUImubRTUTDKrypsMwDk0ciG',
  'EBVs6p16xeZLsbxPEBPGWRS9UvCEtOnqs7cAOTLNKdjDGK5tkNy2lRRksV7zaXWs',
  'hIBZpBPkr2EiPp0z/eI/+yc0ZKaAFtMJNmXGg5UiKdqZAgMBAAGjbzBtMB0GA1Ud',
  'DgQWBBQnPSR1zN3s8jcAvgyTBj4wJ7F7uDAfBgNVHSMEGDAWgBQnPSR1zN3s8jcA',
  'vgyTBj4wJ7F7uDAPBgNVHRMBAf8EBTADAQH/MBoGA1UdEQQTMBGCCWxvY2FsaG9z',
  'dIcEfwAAATANBgkqhkiG9w0BAQsFAAOCAQEAh3SXd32jqT8W52uKZqfUKuwvXzxV',
  'JumqM8swREHQffGX0r8tzErN5+1+tnZEl74IlzakTSw6R2aTxxUecdYILsYS46Sq',
  'm11nx/8jVMCfaHitgz0mOdZ4hI64YD7PvdDn+yZpPne3o4juds277kyOtd8o8Msi',
  'x2VizJD990E8aw3R5+uxqogsyI/neiBOIwLZ56JKXs1bDme1iHio7ha7bgg5A+/l',
  'gx7O6yIOmaoJjJhQ9fExG74u6EjxOm9ifeomnslhOjR/pUM439xwoym8UDfy+vq8',
  'Sapj7UK4OQdc5ONzBIDpq7mEzqSx2e4ZYMjw9+IGKDB72NLvq1cGlyvq3Q==',
  '-----END CERTIFICATE-----',
].join('\n');

const COMPRESSIBLE_TEXT = 'facebook-proxy local test '.repeat(40);

/* ------------------------------------------------------------------ */
/* 测试辅助：本地上游 / 本地正向代理                                   */
/* ------------------------------------------------------------------ */

function listen(server, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const onError = (err) => reject(err);
    server.once('error', onError);
    server.listen(0, host, () => {
      server.removeListener('error', onError);
      resolve(server.address().port);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close(() => resolve());
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  });
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(chunks.length ? Buffer.concat(chunks) : Buffer.alloc(0)));
    req.on('error', reject);
  });
}

function stripBrackets(host) {
  if (host.startsWith('[') && host.endsWith(']')) return host.slice(1, -1);
  return host;
}

async function handleUpstream(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;

  if (pathname === '/echo' || pathname === '/method') {
    const body = await readRequestBody(req);
    const payload = JSON.stringify({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: body.toString('utf8'),
    });
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(payload),
      'x-upstream': 'echo',
    });
    res.end(payload);
    return;
  }

  if (pathname === '/compressed') {
    const enc = url.searchParams.get('enc') || '';
    const raw = Buffer.from(COMPRESSIBLE_TEXT + ':' + enc, 'utf8');
    let body;
    let header = enc;
    if (enc === 'gzip') body = zlib.gzipSync(raw);
    else if (enc === 'deflate') body = zlib.deflateSync(raw);
    else if (enc === 'deflate-raw') {
      body = zlib.deflateRawSync(raw);
      header = 'deflate';
    } else if (enc === 'br') body = zlib.brotliCompressSync(raw);
    else {
      res.writeHead(400, { 'content-type': 'text/plain' });
      res.end('bad enc');
      return;
    }
    res.writeHead(200, {
      'content-type': 'text/plain; charset=utf-8',
      'content-encoding': header,
      'content-length': body.length,
      'x-compressed': enc,
    });
    res.end(body);
    return;
  }

  if (pathname === '/chunked') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.write('chunk-1|');
    const timer = setTimeout(() => {
      res.write('chunk-2|');
      setTimeout(() => {
        if (!res.writableEnded) res.end('chunk-3');
      }, 10);
    }, 10);
    res.on('close', () => clearTimeout(timer));
    return;
  }

  if (pathname === '/binary') {
    const bin = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
    ]);
    res.writeHead(200, {
      'content-type': 'image/jpeg',
      'content-length': bin.length,
      'x-binary': '1',
    });
    res.end(bin);
    return;
  }

  if (pathname === '/final') {
    const text = 'final:' + url.search;
    res.writeHead(200, {
      'content-type': 'text/plain; charset=utf-8',
      'content-length': Buffer.byteLength(text),
    });
    res.end(text);
    return;
  }

  if (pathname === '/redirect') {
    res.writeHead(302, { location: '/final?from=redirect', 'content-type': 'text/plain' });
    res.end('redirecting');
    return;
  }

  if (pathname === '/redirect-post') {
    await readRequestBody(req);
    res.writeHead(303, { location: '/method' });
    res.end();
    return;
  }

  if (pathname === '/loop') {
    res.writeHead(302, { location: '/loop' });
    res.end();
    return;
  }

  if (pathname === '/slow') {
    const timer = setTimeout(() => {
      if (!res.destroyed && !res.writableEnded) {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('late');
      }
    }, 2000);
    res.on('close', () => clearTimeout(timer));
    return;
  }

  if (pathname === '/head') {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': '1234' });
    if (req.method === 'HEAD') res.end();
    else res.end(Buffer.alloc(1234, 1));
    return;
  }

  if (pathname === '/status204') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (pathname === '/secure') {
    const text = 'secure-upstream-ok';
    res.writeHead(200, {
      'content-type': 'text/plain; charset=utf-8',
      'content-length': Buffer.byteLength(text),
    });
    res.end(text);
    return;
  }

  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
}

function wrapHandler(handler = handleUpstream) {
  return (req, res) => {
    handler(req, res).catch((err) => {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('upstream error: ' + (err && err.message ? err.message : String(err)));
    });
  };
}

async function startForwardProxy() {
  const hits = [];
  const connectTargets = [];
  const sockets = new Set();

  const server = http.createServer((req, res) => {
    hits.push({ method: req.method, url: req.url, headers: req.headers });
    let target;
    try {
      target = new URL(req.url || '');
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain' });
      res.end('bad proxy request');
      return;
    }
    const headers = { ...req.headers, host: target.host };
    const upstreamReq = http.request(
      {
        hostname: stripBrackets(target.hostname),
        port: Number(target.port || 80),
        path: (target.pathname || '/') + target.search,
        method: req.method,
        headers,
      },
      (upstreamRes) => {
        const outHeaders = {};
        for (let i = 0; i < upstreamRes.rawHeaders.length; i += 2) {
          const name = upstreamRes.rawHeaders[i];
          const lower = name.toLowerCase();
          if (
            lower === 'connection' ||
            lower === 'keep-alive' ||
            lower === 'proxy-connection' ||
            lower === 'transfer-encoding' ||
            lower === 'upgrade'
          ) {
            continue;
          }
          const value = upstreamRes.rawHeaders[i + 1];
          if (outHeaders[name] === undefined) outHeaders[name] = value;
          else outHeaders[name] = [].concat(outHeaders[name], value);
        }
        res.writeHead(upstreamRes.statusCode || 502, upstreamRes.statusMessage, outHeaders);
        upstreamRes.pipe(res);
      },
    );
    upstreamReq.on('error', (err) => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('proxy upstream error: ' + err.message);
    });
    req.on('error', () => upstreamReq.destroy());
    req.pipe(upstreamReq);
  });

  server.on('connect', (req, clientSocket, head) => {
    connectTargets.push(req.url);
    sockets.add(clientSocket);
    clientSocket.on('close', () => sockets.delete(clientSocket));
    const idx = req.url.lastIndexOf(':');
    const host = stripBrackets(idx > 0 ? req.url.slice(0, idx) : req.url);
    const port = idx > 0 ? Number(req.url.slice(idx + 1)) : 443;
    const upstreamSocket = net.connect({ host, port }, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) upstreamSocket.write(head);
      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    });
    sockets.add(upstreamSocket);
    upstreamSocket.on('close', () => sockets.delete(upstreamSocket));
    upstreamSocket.on('error', () => {
      try {
        clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      } catch {}
    });
    clientSocket.on('error', () => upstreamSocket.destroy());
    clientSocket.on('close', () => upstreamSocket.destroy());
  });

  const port = await listen(server);
  return {
    server,
    port,
    hits,
    connectTargets,
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        if (!server.listening) {
          resolve();
          return;
        }
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      }),
  };
}

/* ------------------------------------------------------------------ */
/* 共享测试环境                                                        */
/* ------------------------------------------------------------------ */

const hadGlobalCaches = Object.prototype.hasOwnProperty.call(globalThis, 'caches');
const savedGlobalCaches = globalThis.caches;

let savedProxyDisable;
let savedProxyUrl;
let httpServer;
let httpsServer;
let httpPort;
let httpsPort;
let proxy;
let proxyUrl;
let proxyFetch;

before(async () => {
  savedProxyDisable = process.env.FB_PROXY_DISABLE;
  savedProxyUrl = process.env.FB_PROXY_URL;
  delete process.env.FB_PROXY_DISABLE;
  delete process.env.FB_PROXY_URL;

  httpServer = http.createServer(wrapHandler());
  httpPort = await listen(httpServer);
  httpsServer = https.createServer({ key: TLS_KEY, cert: TLS_CERT }, wrapHandler());
  httpsPort = await listen(httpsServer);
  proxy = await startForwardProxy();
  proxyUrl = 'http://127.0.0.1:' + proxy.port;
  proxyFetch = createProxyFetch({
    proxyUrl,
    timeout: 5000,
    tlsOptions: { rejectUnauthorized: false },
  });
});

after(async () => {
  if (savedProxyDisable === undefined) delete process.env.FB_PROXY_DISABLE;
  else process.env.FB_PROXY_DISABLE = savedProxyDisable;
  if (savedProxyUrl === undefined) delete process.env.FB_PROXY_URL;
  else process.env.FB_PROXY_URL = savedProxyUrl;

  if (proxy) await proxy.close();
  if (httpsServer) await closeServer(httpsServer);
  if (httpServer) await closeServer(httpServer);

  if (hadGlobalCaches) globalThis.caches = savedGlobalCaches;
  else delete globalThis.caches;
});

/* ------------------------------------------------------------------ */
/* scripts/proxy-fetch.mjs 用例                                        */
/* ------------------------------------------------------------------ */

test('默认代理地址 127.0.0.1:7897；proxyUrl 为空时回退原生 fetch', async () => {
  const def = createProxyFetch();
  assert.equal(def.proxyUrl, 'http://127.0.0.1:7897/');

  process.env.FB_PROXY_URL = 'http://127.0.0.1:12345';
  try {
    assert.equal(createProxyFetch().proxyUrl, 'http://127.0.0.1:12345/');
  } finally {
    delete process.env.FB_PROXY_URL;
  }

  const directFetch = createProxyFetch({ proxyUrl: '', timeout: 5000 });
  assert.equal(directFetch.proxyUrl, null);
  const hitsBefore = proxy.hits.length;
  const res = await directFetch('http://127.0.0.1:' + httpPort + '/final?direct=1');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'final:?direct=1');
  assert.equal(proxy.hits.length, hitsBefore, 'proxyUrl 为空时不应经过代理');
});

test('HTTP 目标经代理（绝对 URI）：方法/路径/自定义头/POST body/URLSearchParams/Request 输入', async () => {
  const hitsBefore = proxy.hits.length;
  const url = 'http://127.0.0.1:' + httpPort + '/echo?x=1&y=2';
  const res = await proxyFetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-proxy-test': 'yes' },
    body: JSON.stringify({ hello: 'world', n: 42 }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(res.headers.get('x-upstream'), 'echo');
  assert.equal(res.url, url);
  const json = await res.json();
  assert.equal(json.method, 'POST');
  assert.equal(json.url, '/echo?x=1&y=2');
  assert.equal(json.headers['x-proxy-test'], 'yes');
  assert.equal(json.headers.host, '127.0.0.1:' + httpPort);
  assert.ok(String(json.headers['accept-encoding']).includes('gzip'));
  assert.ok(String(json.headers['user-agent']).length > 0);
  assert.deepEqual(JSON.parse(json.body), { hello: 'world', n: 42 });

  assert.equal(proxy.hits.length, hitsBefore + 1);
  const hit = proxy.hits[proxy.hits.length - 1];
  assert.equal(hit.method, 'POST');
  assert.equal(hit.url, url, 'HTTP 经代理应以绝对 URI 请求代理');
  assert.equal(hit.headers['x-proxy-test'], 'yes');

  const formRes = await proxyFetch('http://127.0.0.1:' + httpPort + '/echo', {
    method: 'POST',
    body: new URLSearchParams({ a: '1', b: '2' }),
  });
  const form = await formRes.json();
  assert.equal(form.headers['content-type'], 'application/x-www-form-urlencoded;charset=UTF-8');
  assert.equal(form.body, 'a=1&b=2');

  const requestRes = await proxyFetch(
    new Request('http://127.0.0.1:' + httpPort + '/echo', { headers: { 'x-from-request': '1' } }),
  );
  const requestJson = await requestRes.json();
  assert.equal(requestJson.method, 'GET');
  assert.equal(requestJson.headers['x-from-request'], '1');
});

test('HTTPS 目标经代理 CONNECT 隧道 + TLS：返回 200，且默认校验证书', async () => {
  const connectsBefore = proxy.connectTargets.length;
  const res = await proxyFetch('https://127.0.0.1:' + httpsPort + '/secure');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'secure-upstream-ok');
  assert.equal(proxy.connectTargets.length, connectsBefore + 1);
  assert.equal(proxy.connectTargets[proxy.connectTargets.length - 1], '127.0.0.1:' + httpsPort);

  const strictFetch = createProxyFetch({ proxyUrl, timeout: 5000 });
  await assert.rejects(
    () => strictFetch('https://127.0.0.1:' + httpsPort + '/secure'),
    (err) => {
      const text = String((err && err.message) || err);
      assert.ok(text.includes('self-signed') || text.includes('certificate') || text.includes('verify'), text);
      return true;
    },
  );
});

test('压缩响应：gzip / br / deflate / raw-deflate 自动解压并移除压缩头', async () => {
  for (const enc of ['gzip', 'br', 'deflate', 'deflate-raw']) {
    const res = await proxyFetch('http://127.0.0.1:' + httpPort + '/compressed?enc=' + enc);
    assert.equal(res.status, 200, enc);
    assert.equal(res.headers.get('x-compressed'), enc);
    assert.equal(res.headers.get('content-encoding'), null, enc + ' 解压后不应保留 content-encoding');
    assert.equal(res.headers.get('content-length'), null, enc + ' 解压后不应保留 content-length');
    assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(await res.text(), COMPRESSIBLE_TEXT + ':' + enc);
  }
  const secureRes = await proxyFetch('https://127.0.0.1:' + httpsPort + '/compressed?enc=gzip');
  assert.equal(secureRes.status, 200);
  assert.equal(secureRes.headers.get('content-encoding'), null);
  assert.equal(await secureRes.text(), COMPRESSIBLE_TEXT + ':gzip');
});

test('重定向：follow/manual/error、303 后 POST 变 GET、循环超限报错', async () => {
  const target = 'http://127.0.0.1:' + httpPort;
  const followed = await proxyFetch(target + '/redirect', { redirect: 'follow' });
  assert.equal(followed.status, 200);
  assert.ok(followed.url.endsWith('/final?from=redirect'), followed.url);
  assert.equal(await followed.text(), 'final:?from=redirect');

  const manual = await proxyFetch(target + '/redirect', { redirect: 'manual' });
  assert.equal(manual.status, 302);
  assert.equal(manual.headers.get('location'), '/final?from=redirect');
  assert.equal(manual.url, target + '/redirect');
  await manual.text();

  await assert.rejects(() => proxyFetch(target + '/redirect', { redirect: 'error' }), /重定向/);

  const post = await proxyFetch(target + '/redirect-post', {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: 'payload',
  });
  assert.equal(post.status, 200);
  const postJson = await post.json();
  assert.equal(postJson.method, 'GET');
  assert.equal(postJson.body, '');
  assert.equal(postJson.url, '/method');

  await assert.rejects(() => proxyFetch(target + '/loop'), /重定向次数超过/);
});

test('流式 chunked 响应与二进制字节原样透传（HTTP 与 HTTPS）', async () => {
  const chunked = await proxyFetch('http://127.0.0.1:' + httpPort + '/chunked');
  assert.equal(chunked.status, 200);
  assert.equal(chunked.headers.get('transfer-encoding'), null);
  assert.equal(await chunked.text(), 'chunk-1|chunk-2|chunk-3');

  const expected = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff]),
    Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
  ]);
  for (const base of ['http://127.0.0.1:' + httpPort, 'https://127.0.0.1:' + httpsPort]) {
    const res = await proxyFetch(base + '/binary');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/jpeg');
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.ok(bytes.equals(expected), '二进制字节应原样透传: ' + base);
  }
});

test('HEAD 无 body 保留 content-length；204 无 body', async () => {
  const head = await proxyFetch('http://127.0.0.1:' + httpPort + '/head', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(head.headers.get('content-length'), '1234');
  assert.equal(await head.text(), '');

  const noContent = await proxyFetch('http://127.0.0.1:' + httpPort + '/status204');
  assert.equal(noContent.status, 204);
  assert.equal(noContent.body, null);
  assert.equal(await noContent.text(), '');
});

test('AbortSignal：预取消与请求中取消以 AbortError 快速失败', async () => {
  const pre = new AbortController();
  pre.abort();
  await assert.rejects(
    () => proxyFetch('http://127.0.0.1:' + httpPort + '/final', { signal: pre.signal }),
    (err) => err && err.name === 'AbortError',
  );

  const ac = new AbortController();
  const started = Date.now();
  const promise = proxyFetch('http://127.0.0.1:' + httpPort + '/slow', { signal: ac.signal });
  setTimeout(() => ac.abort(), 50);
  await assert.rejects(promise, (err) => err && err.name === 'AbortError');
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 1500, 'abort 应快速生效，实际 ' + elapsed + 'ms');
});

test('FB_PROXY_DISABLE=1 退化为原生 fetch，不经过代理', async () => {
  const directServer = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('direct-ok');
  });
  const directPort = await listen(directServer);
  const hitsBefore = proxy.hits.length;
  process.env.FB_PROXY_DISABLE = '1';
  try {
    const res = await proxyFetch('http://127.0.0.1:' + directPort + '/ping');
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'direct-ok');
    assert.equal(proxy.hits.length, hitsBefore, 'FB_PROXY_DISABLE=1 时不应访问代理');
  } finally {
    delete process.env.FB_PROXY_DISABLE;
    await closeServer(directServer);
  }
});

test('代理不可达时报错清晰，且错误信息不包含代理凭据', async () => {
  const tmp = net.createServer();
  const deadPort = await new Promise((resolve) => {
    tmp.listen(0, '127.0.0.1', () => {
      const port = tmp.address().port;
      tmp.close(() => resolve(port));
    });
  });
  const deadFetch = createProxyFetch({
    proxyUrl: 'http://testuser:testpass@127.0.0.1:' + deadPort,
    timeout: 1000,
  });
  await assert.rejects(
    () => deadFetch('http://127.0.0.1:' + httpPort + '/final'),
    (err) => {
      const text = String((err && err.message) || err);
      assert.ok(text.includes('无法连接代理'), text);
      assert.ok(!text.includes('testpass'), text);
      assert.ok(!text.includes('testuser'), text);
      return true;
    },
  );
});

/* ------------------------------------------------------------------ */
/* scripts/dev.mjs 用例                                                */
/* ------------------------------------------------------------------ */

function spyLogger() {
  const logs = [];
  const errors = [];
  return {
    logs,
    errors,
    logger: {
      log: (...args) => logs.push(args.map(String).join(' ')),
      error: (...args) => errors.push(args.map(String).join(' ')),
    },
  };
}

test('parseDevVars / loadDevVars：支持注释、引号与行尾注释，缺失文件返回空对象', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbp-dev-vars-'));
  const file = path.join(dir, '.dev.vars');
  try {
    fs.writeFileSync(
      file,
      [
        '# comment',
        'SAMPLE_QUOTED="hello world"',
        'SINGLE_QUOTED=\'a=b; c=d\'',
        'PLAIN_VALUE=abc123',
        'INLINE_COMMENT=value # trailing comment',
        'export EXPORTED=yes',
        'EMPTY_VALUE=',
        'SPACED = " padded " ',
        'BAD KEY=ignored',
        '',
      ].join('\n'),
      'utf8',
    );
    const vars = loadDevVars(file);
    assert.equal(vars.SAMPLE_QUOTED, 'hello world');
    assert.equal(vars.SINGLE_QUOTED, 'a=b; c=d');
    assert.equal(vars.PLAIN_VALUE, 'abc123');
    assert.equal(vars.INLINE_COMMENT, 'value');
    assert.equal(vars.EXPORTED, 'yes');
    assert.equal(vars.EMPTY_VALUE, '');
    assert.equal(vars.SPACED, ' padded ');
    assert.ok(!Object.prototype.hasOwnProperty.call(vars, 'BAD KEY'));
    assert.deepEqual(loadDevVars(path.join(dir, 'missing')), {});
    assert.deepEqual(parseDevVars(''), {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildEnv：合并 .dev.vars 与进程环境变量，进程优先，默认 UPSTREAM_RELAY 为空串', () => {
  const env = buildEnv(
    { SAMPLE_KEY: 'from-file', FB_USER_AGENT: 'file-ua', UPSTREAM_RELAY: '' },
    { SAMPLE_KEY: 'from-env', FB_USER_AGENT: 'env-ua' },
  );
  assert.equal(env.SAMPLE_KEY, 'from-env');
  assert.equal(env.FB_USER_AGENT, 'env-ua');
  assert.equal(env.UPSTREAM_RELAY, '');
  assert.equal(buildEnv({}, {}).UPSTREAM_RELAY, '');
});

test('MemoryCache：put/match/delete/matchAll/keys/add 与 204 无 body', async () => {
  const cache = new MemoryCache();
  const key = 'https://example.test/cached';
  await cache.put(
    key,
    new Response('cached-body', {
      status: 200,
      headers: { 'content-type': 'text/plain', 'x-cache': 'hit' },
    }),
  );
  const hit = await cache.match(key);
  assert.ok(hit instanceof Response);
  assert.equal(hit.status, 200);
  assert.equal(hit.headers.get('x-cache'), 'hit');
  assert.equal(await hit.text(), 'cached-body');
  assert.equal(await cache.match('https://example.test/missing'), undefined);
  assert.equal(cache.size, 1);
  assert.equal((await cache.matchAll()).length, 1);
  assert.deepEqual((await cache.keys()).map((r) => r.url), [key]);
  assert.equal(await cache.delete(key), true);
  assert.equal(await cache.match(key), undefined);
  assert.equal(await cache.delete(key), false);

  await cache.put('https://example.test/204', new Response(null, { status: 204 }));
  const noContent = await cache.match('https://example.test/204');
  assert.equal(noContent.status, 204);
  assert.equal(noContent.body, null);

  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response('added', { status: 200, headers: { 'x-add': '1' } });
  try {
    await cache.add('https://example.test/added');
    const added = await cache.match('https://example.test/added');
    assert.equal(await added.text(), 'added');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('installMemoryCaches：缺失时安装内存版 caches.default，重复调用幂等', () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'caches');
  const saved = globalThis.caches;
  try {
    delete globalThis.caches;
    assert.equal(installMemoryCaches(), true);
    assert.ok(globalThis.caches);
    assert.ok(globalThis.caches.default instanceof MemoryCache);
    const first = globalThis.caches.default;
    assert.equal(installMemoryCaches(), false);
    assert.equal(globalThis.caches.default, first);
    const fresh = createMemoryCaches();
    assert.ok(fresh.default instanceof MemoryCache);
    assert.notEqual(fresh.default, first);
  } finally {
    if (had) globalThis.caches = saved;
    else delete globalThis.caches;
  }
});

test('dev server：包装 worker.fetch，处理 query/POST/Cookie/日志/waitUntil/caches', async () => {
  const spy = spyLogger();
  let seenUrl;
  let seenMethod;
  let seenHeader;
  let seenEnv;
  let seenWaitUntil;
  let seenCaches;
  let bgDone = false;

  const worker = {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (url.pathname === '/hello') {
        seenUrl = request.url;
        seenMethod = request.method;
        seenHeader = request.headers.get('x-test-header');
        seenEnv = env;
        seenWaitUntil = typeof ctx.waitUntil;
        seenCaches = typeof caches.default.match;
        let cached = await caches.default.match('http://localhost/cache-key');
        if (!cached) {
          await caches.default.put(
            'http://localhost/cache-key',
            new Response('cache-value', { status: 200, headers: { 'x-cache': 'stored' } }),
          );
          cached = await caches.default.match('http://localhost/cache-key');
        }
        ctx.waitUntil(
          new Promise((resolve) => {
            setTimeout(() => {
              bgDone = true;
              resolve();
            }, 40);
          }),
        );
        const headers = new Headers({
          'content-type': 'text/plain; charset=utf-8',
          'x-worker': 'hello',
        });
        headers.append('set-cookie', 'a=1; Path=/');
        headers.append('set-cookie', 'b=2; Path=/');
        return new Response('hello:' + (await cached.text()) + ':' + env.SAMPLE_KEY, {
          status: 201,
          headers,
        });
      }
      if (url.pathname === '/echo') {
        const body = await request.text();
        return new Response(
          JSON.stringify({
            method: request.method,
            body,
            header: request.headers.get('x-post-header'),
            url: request.url,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.pathname === '/wait-error') {
        ctx.waitUntil(Promise.reject(new Error('background boom')));
        return new Response('ok');
      }
      return new Response('not found', { status: 404 });
    },
  };

  const controller = createDevServer({
    worker,
    env: { SAMPLE_KEY: 'env-value' },
    host: '127.0.0.1',
    port: 0,
    logger: spy.logger,
  });
  await controller.listen();
  try {
    const base = 'http://127.0.0.1:' + controller.port;
    const res = await fetch(base + '/hello?q=1', { headers: { 'x-test-header': 'abc' } });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('x-worker'), 'hello');
    assert.equal(await res.text(), 'hello:cache-value:env-value');
    assert.deepEqual(res.headers.getSetCookie(), ['a=1; Path=/', 'b=2; Path=/']);
    assert.equal(seenUrl, 'http://localhost:' + controller.port + '/hello?q=1');
    assert.equal(seenMethod, 'GET');
    assert.equal(seenHeader, 'abc');
    assert.equal(seenEnv.SAMPLE_KEY, 'env-value');
    assert.equal(seenWaitUntil, 'function');
    assert.equal(seenCaches, 'function');

    const post = await fetch(base + '/echo?x=1', {
      method: 'POST',
      headers: { 'content-type': 'text/plain', 'x-post-header': 'p' },
      body: 'post-body-内容',
    });
    assert.equal(post.status, 200);
    assert.deepEqual(await post.json(), {
      method: 'POST',
      body: 'post-body-内容',
      header: 'p',
      url: 'http://localhost:' + controller.port + '/echo?x=1',
    });

    await controller.waitForIdle();
    assert.equal(bgDone, true);

    const waitErrRes = await fetch(base + '/wait-error');
    assert.equal(waitErrRes.status, 200);
    assert.equal(await waitErrRes.text(), 'ok');
    await controller.waitForIdle();
    assert.ok(
      spy.errors.some((line) => line.includes('waitUntil 中的任务失败：') && line.includes('background boom')),
      JSON.stringify(spy.errors),
    );

    const helloLog = spy.logs.find((line) => line.startsWith('GET /hello?q=1 -> 201 '));
    assert.ok(helloLog && helloLog.endsWith('ms'), JSON.stringify(spy.logs));
    const postLog = spy.logs.find((line) => line.startsWith('POST /echo?x=1 -> 200 '));
    assert.ok(postLog && postLog.endsWith('ms'), JSON.stringify(spy.logs));
    const allLogs = spy.logs.concat(spy.errors).join('\n');
    assert.ok(!allLogs.includes('a=1; Path=/'), '日志不应包含 Cookie 值');
    assert.ok(!allLogs.includes('x-test-header'), '日志不应包含请求头');
  } finally {
    await controller.close();
  }
});

test('dev server：worker 抛错或返回非 Response 时 500，服务继续可用，HEAD/204 无 body', async () => {
  const spy = spyLogger();
  const worker = {
    async fetch(request) {
      const pathname = new URL(request.url).pathname;
      if (pathname === '/throw') throw new Error('worker boom');
      if (pathname === '/bad') return { nope: true };
      if (pathname === '/head') {
        return new Response('should-not-send', { headers: { 'content-length': '14' } });
      }
      if (pathname === '/204') return new Response(null, { status: 204 });
      return new Response('alive');
    },
  };
  const controller = createDevServer({
    worker,
    host: '127.0.0.1',
    port: 0,
    logger: spy.logger,
  });
  await controller.listen();
  try {
    const base = 'http://127.0.0.1:' + controller.port;
    const r1 = await fetch(base + '/throw');
    assert.equal(r1.status, 500);
    assert.ok((await r1.text()).includes('worker boom'));
    assert.ok(spy.errors.some((line) => line.includes('worker boom')));

    const r2 = await fetch(base + '/bad');
    assert.equal(r2.status, 500);
    assert.ok((await r2.text()).includes('不是 Response'));

    const r3 = await fetch(base + '/alive');
    assert.equal(r3.status, 200);
    assert.equal(await r3.text(), 'alive');

    const r4 = await fetch(base + '/head', { method: 'HEAD' });
    assert.equal(r4.status, 200);
    assert.equal(await r4.text(), '');

    const r5 = await fetch(base + '/204');
    assert.equal(r5.status, 204);
    assert.equal(await r5.text(), '');

    assert.ok(spy.logs.some((line) => line.startsWith('GET /throw -> 500 ') && line.endsWith('ms')));
    assert.ok(spy.logs.some((line) => line.startsWith('GET /alive -> 200 ') && line.endsWith('ms')));
  } finally {
    await controller.close();
  }
});

test('dev server：日志与响应不泄露 env 中的秘密值', async () => {
  const spy = spyLogger();
  const secret = 'fake-secret-value-not-real';
  const worker = {
    async fetch(request, env) {
      const pathname = new URL(request.url).pathname;
      if (pathname === '/health') {
        return new Response(JSON.stringify({ hasSecret: Boolean(env.SAMPLE_SECRET) }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('ok');
    },
  };
  const controller = createDevServer({
    worker,
    env: { SAMPLE_SECRET: secret },
    host: '127.0.0.1',
    port: 0,
    logger: spy.logger,
  });
  await controller.listen();
  try {
    const base = 'http://127.0.0.1:' + controller.port;
    const res = await fetch(base + '/health');
    assert.deepEqual(await res.json(), { hasSecret: true });
    const res2 = await fetch(base + '/other');
    await res2.text();
    const all = spy.logs.concat(spy.errors).join('\n');
    assert.ok(!all.includes(secret), '日志不应包含 env 秘密值');
  } finally {
    await controller.close();
  }
});

test('loadWorker：不存在返回 WORKER_NOT_FOUND；合法/非法 ESM worker 分别加载或报错', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbp-worker-'));
  try {
    await assert.rejects(
      () => loadWorker(path.join(dir, 'missing.js')),
      (err) => err && err.code === 'WORKER_NOT_FOUND',
    );
    const goodFile = path.join(dir, 'worker.mjs');
    fs.writeFileSync(
      goodFile,
      'export default { async fetch() { return new Response(\'x\'); } };\n',
      'utf8',
    );
    const worker = await loadWorker(goodFile);
    assert.equal(typeof worker.fetch, 'function');
    assert.equal(await (await worker.fetch()).text(), 'x');
    const badFile = path.join(dir, 'invalid.mjs');
    fs.writeFileSync(badFile, 'export default {};\n', 'utf8');
    await assert.rejects(
      () => loadWorker(badFile),
      (err) => err && err.code === 'INVALID_WORKER',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
