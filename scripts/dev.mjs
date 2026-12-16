#!/usr/bin/env node
/**
 * scripts/dev.mjs —— Facebook-Proxy 本地开发服务器
 *
 * 把 Cloudflare Worker（src/index.js 的 default.fetch）包进一个 node:http 服务器：
 *   - 默认监听 0.0.0.0:8787（PORT / HOST 可覆盖；PORT 也可写在 .dev.vars 里）
 *   - 读取 .dev.vars（KEY=VALUE，值可用单/双引号包裹）注入 Worker env；
 *     绝不打印其中的值（FB_COOKIE 等）
 *   - 把 globalThis.fetch 换成 scripts/proxy-fetch.mjs 的代理实现，出站请求默认走
 *     本机 HTTP 代理 http://127.0.0.1:7897（Clash）；FB_PROXY_DISABLE=1 可关闭，
 *     FB_PROXY_URL 可覆盖代理地址
 *   - 提供内存版 caches.default 垫片（Cloudflare Cache API 的本地替身）
 *   - ctx.waitUntil 收集 pending promise，异常只记录日志、不产生 unhandledRejection
 *   - 每个请求打印一行日志：[12:34:56] GET /path -> 200 12ms（不打印请求头/Cookie）
 *
 * 用法：
 *   npm run dev
 *   PORT=8787 node scripts/dev.mjs
 *   FB_PROXY_DISABLE=1 node scripts/dev.mjs   # 用 Node 原生 fetch（直连）做对照
 *
 * 注意：src/index.js 尚未落地时 CLI 会给出提示并以退出码 1 结束；
 * 本模块可被测试安全 import（CLI 入口用主模块判断保护，不会自动启动服务器）。
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createProxyFetch } from './proxy-fetch.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_PORT = 8787;
const DEFAULT_HOST = '0.0.0.0';
const DEFAULT_PROXY_URL = 'http://127.0.0.1:7897';

/* ------------------------------------------------------------------ */
/* 日志（不包含任何 env / 请求头 / 响应头内容）                           */
/* ------------------------------------------------------------------ */

const stamp = () => new Date().toTimeString().slice(0, 8);

export function createLogger({ stdout = console.log, stderr = console.error } = {}) {
  return {
    log: (...args) => stdout(`[${stamp()}]`, ...args),
    error: (...args) => stderr(`[${stamp()}]`, ...args),
  };
}

function formatError(err) {
  return err && err.stack ? err.stack : String(err);
}

function displayProxyUrl(raw) {
  if (!raw) return '(未配置)';
  try {
    const u = new URL(raw);
    u.username = '';
    u.password = '';
    return u.href;
  } catch {
    return '(无效代理 URL)';
  }
}

/* ------------------------------------------------------------------ */
/* .dev.vars 读取（只返回值给 Worker，不打印值）                          */
/* ------------------------------------------------------------------ */

export const DEFAULT_DEV_VARS_PATH = path.join(ROOT, '.dev.vars');

/** 解析 KEY=VALUE 文本；支持 # 注释、export 前缀、单/双引号包裹的值。 */
export function parseDevVars(text) {
  const out = {};
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  for (const rawLine of source.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^export\s+/.test(line)) line = line.replace(/^export\s+/, '');
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (value.startsWith('"') || value.startsWith("'")) {
      const quote = value[0];
      let buf = '';
      for (let i = 1; i < value.length; i += 1) {
        const ch = value[i];
        if (ch === '\\' && quote === '"' && i + 1 < value.length) {
          const next = value[i + 1];
          buf += next === 'n' ? '\n' : next === 'r' ? '\r' : next === 't' ? '\t' : next;
          i += 1;
          continue;
        }
        if (ch === quote) break;
        buf += ch;
      }
      value = buf;
    } else {
      // 未加引号的值：去掉行尾注释（空白 + # 开头）
      const hash = value.search(/\s+#/);
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    out[key] = value;
  }
  return out;
}

export function loadDevVars(filePath = DEFAULT_DEV_VARS_PATH) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch {
    return {};
  }
  return parseDevVars(text);
}

const WORKER_ENV_KEYS = ['FB_COOKIE', 'UPSTREAM_RELAY', 'FB_USER_AGENT'];

/** 合并 .dev.vars 与进程环境变量（进程环境变量优先），仅注入 Worker 需要的键。 */
export function buildEnv(devVars = {}, procEnv = process.env) {
  const env = { ...devVars };
  const keys = new Set([...Object.keys(devVars), ...WORKER_ENV_KEYS]);
  for (const key of keys) {
    if (procEnv[key] !== undefined) env[key] = procEnv[key];
  }
  if (env.UPSTREAM_RELAY == null) env.UPSTREAM_RELAY = '';
  return env;
}

/* ------------------------------------------------------------------ */
/* Cloudflare Cache API 的内存版垫片                                    */
/* ------------------------------------------------------------------ */

export class MemoryCache {
  #store = new Map();

  static keyOf(request) {
    const url = typeof request === 'string' ? request : request && request.url;
    return String(url);
  }

  get size() {
    return this.#store.size;
  }

  async match(request) {
    const entry = this.#store.get(MemoryCache.keyOf(request));
    if (!entry) return undefined;
    const bodyless =
      entry.status === 204 ||
      entry.status === 205 ||
      entry.status === 304 ||
      (entry.status >= 100 && entry.status < 200);
    return new Response(bodyless ? null : entry.body.slice(), {
      status: entry.status,
      statusText: entry.statusText,
      headers: new Headers(entry.headers),
    });
  }

  async put(request, response) {
    const body = Buffer.from(await response.arrayBuffer());
    this.#store.set(MemoryCache.keyOf(request), {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers.entries()],
      body,
    });
  }

  async delete(request) {
    return this.#store.delete(MemoryCache.keyOf(request));
  }

  async add(request) {
    const res = await fetch(request);
    if (!res.ok) throw new TypeError('caches.add: 上游返回非 2xx');
    await this.put(request, res);
  }

  async matchAll(request) {
    if (!request) {
      const out = [];
      for (const [url, entry] of this.#store) {
        out.push(await this.match(url));
      }
      return out;
    }
    const hit = await this.match(request);
    return hit ? [hit] : [];
  }

  async keys() {
    return [...this.#store.keys()].map((url) => new Request(url));
  }
}

export function createMemoryCaches() {
  return {
    default: new MemoryCache(),
    open: async () => new MemoryCache(),
    delete: async () => false,
    has: async () => false,
  };
}

/** 仅在运行时没有 caches 时安装内存垫片；返回是否安装。 */
export function installMemoryCaches(target = globalThis) {
  if (target.caches) return false;
  target.caches = createMemoryCaches();
  return true;
}

/* ------------------------------------------------------------------ */
/* Worker / 出站 fetch 安装                                             */
/* ------------------------------------------------------------------ */

export async function loadWorker(workerPath = path.join(ROOT, 'src', 'index.js')) {
  if (!fs.existsSync(workerPath)) {
    const err = new Error(`找不到 worker 入口：${workerPath}`);
    err.code = 'WORKER_NOT_FOUND';
    throw err;
  }
  const mod = await import(pathToFileURL(workerPath).href);
  const worker = mod.default;
  if (!worker || typeof worker.fetch !== 'function') {
    const err = new Error('src/index.js 必须 export default { async fetch(request, env, ctx) { ... } }');
    err.code = 'INVALID_WORKER';
    throw err;
  }
  return worker;
}

/** 安装代理版 fetch 到 globalThis（或指定 target）；返回 proxyFetch。 */
export function installProxyFetch({ proxyUrl, timeout, tlsOptions, target = globalThis } = {}) {
  const proxyFetch = createProxyFetch({ proxyUrl, timeout, tlsOptions });
  target.fetch = proxyFetch;
  return proxyFetch;
}

/* ------------------------------------------------------------------ */
/* HTTP 服务器                                                         */
/* ------------------------------------------------------------------ */

const REQUEST_SKIP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-connection', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length',
]);
const RESPONSE_SKIP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(chunks.length ? Buffer.concat(chunks) : undefined));
    req.on('error', reject);
  });
}

function buildRequestHeaders(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value == null) continue;
    const lower = name.toLowerCase();
    if (REQUEST_SKIP_HEADERS.has(lower)) continue;
    if (Array.isArray(value)) for (const v of value) headers.append(name, v);
    else headers.set(name, String(value));
  }
  return headers;
}

function collectResponseHeaders(headers) {
  const raw = [];
  let setCookies = null;
  if (typeof headers.getSetCookie === 'function') {
    try {
      const list = headers.getSetCookie();
      if (Array.isArray(list) && list.length) setCookies = list;
    } catch {
      setCookies = null;
    }
  }
  for (const [name, value] of headers) {
    const lower = name.toLowerCase();
    if (RESPONSE_SKIP_HEADERS.has(lower)) continue;
    if (lower === 'set-cookie' && setCookies) continue;
    raw.push(name, value);
  }
  if (setCookies) for (const cookie of setCookies) raw.push('set-cookie', cookie);
  return raw;
}

async function handleRequest(req, res, state) {
  const started = Date.now();
  let status = 500;

  try {
    const headers = buildRequestHeaders(req);
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const body = hasBody ? await readBody(req) : undefined;

    // Worker 看到的是本地 URL；路由只关心 path + query
    const base = state.origin || `http://localhost:${state.getPort()}`;
    const rawUrl = req.url || '/';
    const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `${base}${rawUrl}`;
    const init = { method: req.method, headers };
    if (body && body.length) {
      init.body = body;
      init.duplex = 'half';
    }

    let request;
    try {
      request = new Request(url, init);
    } catch (err) {
      status = 400;
      if (!res.destroyed) {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(`Bad Request: ${err.message}\n`);
      }
      return;
    }

    // Cloudflare Worker ctx 的最小替身：waitUntil 收集 promise 并兜底异常
    const pending = state.pending;
    const ctx = {
      waitUntil(promise) {
        const tracked = Promise.resolve(promise)
          .catch((err) => {
            state.logger.error('waitUntil 中的任务失败：', formatError(err));
          })
          .finally(() => {
            pending.delete(tracked);
          });
        pending.add(tracked);
      },
      passThroughOnException() {},
    };

    const response = await state.worker.fetch(request, state.env, ctx);
    if (!(response instanceof Response)) {
      throw new Error(`worker.fetch 返回值不是 Response（实际是 ${Object.prototype.toString.call(response)}）`);
    }

    status = response.status;
    const rawHeaders = collectResponseHeaders(response.headers);
    if (response.statusText) res.writeHead(response.status, response.statusText, rawHeaders);
    else res.writeHead(response.status, rawHeaders);

    const noBody =
      req.method === 'HEAD' ||
      response.body == null ||
      response.status === 204 ||
      response.status === 205 ||
      response.status === 304 ||
      (response.status >= 100 && response.status < 200);

    if (noBody) {
      if (response.body) response.body.cancel().catch(() => {});
      res.end();
    } else {
      const stream = Readable.fromWeb(response.body);
      stream.on('error', (err) => {
        state.logger.error('响应流错误：', formatError(err));
        res.destroy();
      });
      stream.pipe(res);
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          res.off('close', onClose);
          resolve();
        };
        const onClose = () => {
          if (settled) return;
          settled = true;
          res.off('finish', finish);
          stream.destroy();
          resolve();
        };
        res.once('finish', finish);
        res.once('close', onClose);
      });
    }
  } catch (err) {
    const detail = formatError(err);
    if (!res.headersSent && !res.destroyed && !res.writableEnded) {
      state.logger.error(`处理 ${req.method} ${req.url} 时出错：`);
      state.logger.error(detail);
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`500 Internal Server Error\n\n${detail}\n`);
    } else {
      state.logger.error(`处理 ${req.method} ${req.url} 时出错（响应已开始或连接已断开）：`);
      state.logger.error(detail);
      if (!res.destroyed) res.destroy();
    }
  } finally {
    state.logger.log(`${req.method} ${req.url} -> ${status} ${Date.now() - started}ms`);
  }
}

/**
 * 创建（但不自动 listen）本地开发服务器。
 * @param {{
 *   worker: { fetch(request: Request, env: any, ctx: any): Promise<Response> | Response },
 *   env?: Record<string, any>,
 *   host?: string,
 *   port?: number,
 *   origin?: string,
 *   logger?: { log: (...a: any[]) => void, error: (...a: any[]) => void },
 *   installCaches?: boolean,
 * }} options
 */
export function createDevServer({
  worker,
  env = {},
  host = DEFAULT_HOST,
  port = DEFAULT_PORT,
  origin,
  logger = createLogger(),
  installCaches = true,
} = {}) {
  if (!worker || typeof worker.fetch !== 'function') {
    throw new TypeError('createDevServer: 需要 { fetch(request, env, ctx) } 形式的 worker');
  }
  if (installCaches) installMemoryCaches();

  const pending = new Set();
  const state = {
    worker,
    env,
    origin,
    logger,
    pending,
    getPort: () => controller.port,
  };

  const server = http.createServer((req, res) => {
    handleRequest(req, res, state).catch((err) => {
      logger.error('未捕获的请求处理异常：', formatError(err));
      try {
        if (!res.headersSent && !res.destroyed) {
          res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('500 Internal Server Error\n');
        } else if (!res.destroyed) {
          res.destroy();
        }
      } catch {
        res.destroy();
      }
    });
  });

  server.on('clientError', (err, socket) => {
    logger.error('客户端连接错误：', err && err.message ? err.message : String(err));
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  });

  const controller = {
    server,
    host,
    pending,
    listening: false,
    get port() {
      const address = server.address();
      return address && typeof address === 'object' ? address.port : port;
    },
    get origin() {
      return origin || `http://localhost:${controller.port}`;
    },
    listen() {
      if (server.listening) return Promise.resolve(controller);
      return new Promise((resolve, reject) => {
        const onError = (err) => {
          server.removeListener('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.removeListener('error', onError);
          controller.listening = true;
          resolve(controller);
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
    },
    close() {
      controller.listening = false;
      return new Promise((resolve) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    },
    async waitForIdle() {
      while (pending.size > 0) {
        await Promise.all([...pending]);
      }
    },
  };

  server.on('error', (err) => {
    if (controller.listening) logger.error('服务器错误：', formatError(err));
  });

  return controller;
}

/* ------------------------------------------------------------------ */
/* CLI 入口                                                             */
/* ------------------------------------------------------------------ */

export async function main() {
  const logger = createLogger();
  const procEnv = process.env;
  const devVars = loadDevVars();
  const rawPort = procEnv.PORT || devVars.PORT || String(DEFAULT_PORT);
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    logger.error(`非法 PORT：${rawPort}（应为 1-65535）`);
    process.exitCode = 1;
    return;
  }
  const host = procEnv.HOST || DEFAULT_HOST;
  const env = buildEnv(devVars, procEnv);
  const proxyUrl = procEnv.FB_PROXY_URL || devVars.FB_PROXY_URL || DEFAULT_PROXY_URL;
  const proxyDisabled = procEnv.FB_PROXY_DISABLE === '1';

  const cachesInstalled = installMemoryCaches();
  installProxyFetch({ proxyUrl });

  let worker;
  try {
    worker = await loadWorker();
  } catch (err) {
    if (err && err.code === 'WORKER_NOT_FOUND') {
      logger.error('找不到 src/index.js —— 路由 / 页面层还在实现中，本地服务器暂不可用。');
      logger.error('等 src/index.js 落地后再运行：npm run dev');
    } else if (err && err.code === 'INVALID_WORKER') {
      logger.error(err.message);
    } else {
      logger.error('加载 src/index.js 失败：');
      logger.error(formatError(err));
    }
    process.exitCode = 1;
    return;
  }

  const controller = createDevServer({ worker, env, host, port, logger });
  try {
    await controller.listen();
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      logger.error(`端口 ${port} 已被占用；换一个端口再试：PORT=${port + 1} npm run dev`);
    } else {
      logger.error('启动失败：', formatError(err));
    }
    process.exitCode = 1;
    return;
  }

  logger.log('Facebook-Proxy dev server');
  logger.log(`  local:  http://localhost:${controller.port}/`);
  logger.log(`  bind:   ${host}:${controller.port}`);
  logger.log('  worker: src/index.js');
  logger.log(
    env.FB_COOKIE && String(env.FB_COOKIE).trim()
      ? '  auth:   FB_COOKIE 已配置（值来自 .dev.vars / 环境变量，不打印）'
      : '  auth:   FB_COOKIE 未配置（搜索/主页等需要登录的接口会返回 401）',
  );
  logger.log(
    proxyDisabled
      ? '  fetch:  原生 fetch（FB_PROXY_DISABLE=1，直连，不走代理）'
      : `  fetch:  代理 ${displayProxyUrl(proxyUrl)}（FB_PROXY_DISABLE=1 可关闭）`,
  );
  if (cachesInstalled) logger.log('  cache:  内存版 caches 垫片（Cloudflare Cache API 的本地替身）');
  logger.log(`  listen: listening on ${host}:${controller.port}`);

  /* 优雅退出 */
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.once(sig, () => {
      logger.log(`收到 ${sig}，正在关闭...`);
      controller.close().finally(() => process.exit(0));
      setTimeout(() => process.exit(0), 1000).unref();
    });
  }

  /* 不因为未捕获异常就退出：保持开发服务器活着 */
  process.on('uncaughtException', (err) => {
    logger.error('未捕获异常（服务器继续运行）：');
    logger.error(formatError(err));
  });
  process.on('unhandledRejection', (err) => {
    logger.error('未处理的 Promise 拒绝（服务器继续运行）：');
    logger.error(formatError(err));
  });
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  main().catch((err) => {
    createLogger().error('启动失败：', formatError(err));
    process.exitCode = 1;
  });
}
