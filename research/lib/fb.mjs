// research/lib/fb.mjs — 共享工具：受控抓取 + ServerJS/JSON 提取
// 注意：绝不打印/落盘 Cookie 值；Cookie 仅通过进程参数传给 curl。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const NAV_HEADERS = {
  'user-agent': UA,
  'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'upgrade-insecure-requests': '1',
};

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let lastRequestAt = 0;
const MIN_GAP_MS = Number(process.env.FB_MIN_GAP_MS || 1500);

/** 读取 Cookie：优先 FB_COOKIE 环境变量，其次 FB_COOKIE_FILE 或 /tmp/fb-cookie.txt。绝不输出内容。 */
export function readCookie() {
  if (process.env.FB_COOKIE && process.env.FB_COOKIE.trim()) return process.env.FB_COOKIE.trim();
  const file = process.env.FB_COOKIE_FILE || '/tmp/fb-cookie.txt';
  try {
    const v = fs.readFileSync(file, 'utf8').trim();
    if (!v) throw new Error('empty');
    return v;
  } catch {
    throw new Error('Cookie 不可用：设置 FB_COOKIE 或 FB_COOKIE_FILE（默认 /tmp/fb-cookie.txt）；不要打印其值');
  }
}

/** 请求级限速（默认 1.5s 间隔，可用 FB_MIN_GAP_MS 调整）。 */
export async function rateLimit() {
  const wait = lastRequestAt + MIN_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

export function proxyUrl() {
  return process.env.FB_PROXY || 'http://127.0.0.1:7897';
}
export function proxyEnabled() {
  return process.env.FB_PROXY_DISABLE !== '1';
}

/** 用 curl 发请求并返回 {status, headers, body, url}；不暴露 cookie 到日志。 */
export async function curlFetch(url, { cookie = null, headers = {}, method = 'GET', data = null, timeoutSec = 45, rate = true } = {}) {
  if (rate) await rateLimit();
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbp-'));
  const hdrFile = path.join(tmpdir, 'h.txt');
  const outFile = path.join(tmpdir, 'b.txt');
  const args = ['-sS', '--compressed', '--max-time', String(timeoutSec), '-o', outFile, '-D', hdrFile, '-w', '%{http_code}\n%{url_effective}'];
  if (proxyEnabled()) args.push('-x', proxyUrl());
  if (method !== 'GET') args.push('-X', method);
  for (const [k, v] of Object.entries(headers)) args.push('-H', k + ': ' + v);
  if (cookie) args.push('-H', 'cookie: ' + cookie);
  if (data != null) {
    const bodyFile = path.join(tmpdir, 'd.txt');
    fs.writeFileSync(bodyFile, data);
    args.push('--data-binary', '@' + bodyFile);
  }
  args.push(url);
  const result = await new Promise((resolve, reject) => {
    const child = spawn('curl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
  let status = 0, finalUrl = url, headersOut = {}, body = '';
  try {
    const [statusLine, urlLine] = result.stdout.trim().split('\n');
    status = Number(statusLine) || 0;
    finalUrl = urlLine || url;
    const raw = fs.existsSync(hdrFile) ? fs.readFileSync(hdrFile, 'utf8') : '';
    for (const line of raw.split(/\r?\n/)) {
      const m = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
      if (!m) continue;
      const k = m[1].toLowerCase();
      const v = m[2].trim();
      headersOut[k] = headersOut[k] ? headersOut[k] + ', ' + v : v;
    }
    body = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : '';
  } finally {
    fs.rmSync(tmpdir, { recursive: true, force: true });
  }
  if (result.code !== 0 && !body) throw new Error('curl 失败: ' + result.stderr.slice(0, 200));
  return { status, headers: headersOut, body, url: finalUrl };
}

/** 抓取一个 HTML 页面（带完整浏览器导航头）。cookie=true 用已存 Cookie，false 不带。 */
export async function fetchHtml(url, { withCookie = true, cookie = null, extraHeaders = {}, rate = true } = {}) {
  const ck = withCookie ? (cookie ?? readCookie()) : null;
  return curlFetch(url, { cookie: ck, headers: { ...NAV_HEADERS, ...extraHeaders }, rate });
}

/** 提取所有 type="application/json" ... data-sjs 的 <script> 块并 JSON.parse。 */
export function extractSjs(html) {
  const re = /<script\b[^>]*type="application\/json"[^>]*data-sjs[^>]*>([\s\S]*?)<\/script>/g;
  const out = [];
  let m;
  while ((m = re.exec(html))) {
    try { out.push(JSON.parse(m[1])); } catch { /* 个别块可能不是纯 JSON，忽略 */ }
  }
  return out;
}

/** 深度查找所有满足谓词的节点，返回 [{path, obj}]（避免依赖不稳定的块编号）。 */
export function deepFind(root, pred, { path = '$', limit = 50, maxDepth = 60 } = {}) {
  const out = [];
  (function walk(node, p, depth) {
    if (out.length >= limit || depth > maxDepth || node == null || typeof node !== 'object') return;
    let hit = false;
    try { hit = !!pred(node); } catch { hit = false; }
    if (hit) out.push({ path: p, obj: node });
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length && out.length < limit; i++) walk(node[i], p + '[' + i + ']', depth + 1);
    } else {
      for (const k of Object.keys(node)) { if (out.length >= limit) break; walk(node[k], p + '.' + k, depth + 1); }
    }
  })(root, path, 0);
  return out;
}

/** 按点路径取值（支持 a.b[0].c）。 */
export function getPath(obj, p) {
  let cur = obj;
  for (const part of String(p).replace(/\[(\d+)\]/g, '.$1').split('.')) {
    if (part === '' || cur == null) continue;
    cur = cur[part];
    if (cur === undefined) return undefined;
  }
  return cur;
}

/** 判断响应是否登录失效/登录页；返回 {state, loginPage, challenge, note}。 */
export function detectAuth(status, headers, body = '', finalUrl = '') {
  // 首选响应头 set-login（FB 在 HTML/JSON 响应上返回 logged-in / logged-out）。
  // 登录页 body 只在没有 set-login 头时作为兜底：<title>... log in or sign up</title> 或 <form id="login_form">。
  const setLogin = (headers && headers['set-login']) || '';
  const title = (/<title[^>]*>([^<]*)<\/title>/i.exec(body) || [])[1] || '';
  const isLoginTitle = /log in or sign up|登录或注册|登入或註冊/i.test(title);
  const hasLoginForm = /<form[^>]+(?:id|name)=["']login_form["']/i.test(body) || (/id=["']login_form["']/i.test(body) && isLoginTitle);
  const challenge = /\/checkpoint\//i.test(finalUrl || '') || /security check|安全检查|安全验证|需要验证|验证你的身份|checkpoint/i.test(title);
  let state = 'unknown';
  if (/logged-in/i.test(setLogin) && !/logged-out/i.test(setLogin)) state = 'logged-in';
  else if (/logged-out/i.test(setLogin)) state = 'logged-out';
  else if (isLoginTitle || hasLoginForm) state = 'logged-out';
  const loginPage = state === 'logged-out' || (state === 'unknown' && (isLoginTitle || hasLoginForm));
  return {
    state,
    loggedIn: state === 'logged-in',
    setLogin,
    loginPage,
    challenge,
    title,
    httpStatus: status,
  };
}
