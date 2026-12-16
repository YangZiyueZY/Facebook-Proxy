#!/usr/bin/env node
// research/probe-graphql.mjs — 复现 GraphQL 翻页尝试（不打印 token/cookie）。
// 结论（2026-12）：/api/graphql/ 需要 fb_dtsg/lsd，但用 HTML 中取到的 token 仍返回 error 1357032。
// 用法: node research/probe-graphql.mjs [--q=genshin]
import { fetchHtml, extractSjs, deepFind, curlFetch, UA, readCookie } from './lib/fb.mjs';

const q = (process.argv.slice(2).find(a => a.startsWith('--q=')) || '--q=genshin').slice(4);
const url = 'https://www.facebook.com/search/posts?q=' + encodeURIComponent(q);
const page = await fetchHtml(url);
const html = page.body;
const get = (re) => { const m = html.match(re); return m && m[1]; };
const tokens = {
  dtsg: get(/\["DTSGInitialData",\[],\{"token":"([^"]+)"\}/),
  lsd: get(/\["LSD",\[],\{"token":"([^"]+)"\}/),
  user: get(/\["CurrentUserInitialData",\[],\{"ACCOUNT_ID":"(\d+)"/),
  jazoest: get(/jazoest=(\d+)/),
  hs: get(/\["SiteData",\[],\{.*?"haste_session":"([^"]+)"/),
  rev: get(/\["SiteData",\[],\{.*?"server_revision":(\d+)/),
  hsi: get(/\["SiteData",\[],\{.*?"hsi":"([^"]+)"/),
  spinR: get(/\["SiteData",\[],\{.*?"__spin_r":(\d+)/),
  spinT: get(/\["SiteData",\[],\{.*?"__spin_t":(\d+)/),
};
const parsed = extractSjs(html);
// 从 expectedPreloaders 里拿初始搜索查询的 doc_id（queryID）和 variables
const pre = deepFind(parsed, o => o.queryID && o.preloaderID && /SearchCometResultsInitialResultsQueryRelayPreloader/.test(o.preloaderID), { limit: 1 })[0];
const friendlyName = 'SearchCometResultsInitialResultsQuery';
if (!pre) { console.log('未找到 expectedPreloaders 中的 SearchCometResultsInitialResultsQuery'); process.exit(0); }
const vars = pre.obj.variables;
const body = new URLSearchParams({
  av: tokens.user, __user: '0', __a: '1', __req: '1', __hs: tokens.hs || '', dpr: '1', __ccg: 'UNKNOWN',
  __rev: tokens.rev || '', __s: '::', __hsi: tokens.hsi || '', __comet_req: '15',
  fb_dtsg: tokens.dtsg, lsd: tokens.lsd, jazoest: tokens.jazoest,
  __spin_r: tokens.spinR || '', __spin_b: 'trunk', __spin_t: tokens.spinT || '',
  fb_api_caller_class: 'RelayModern', fb_api_req_friendly_name: friendlyName,
  variables: JSON.stringify(vars), server_timestamps: 'true', doc_id: pre.obj.queryID,
}).toString();

console.log(JSON.stringify({
  step: 'fetch search page',
  httpStatus: page.status,
  setLogin: page.headers['set-login'] || null,
  tokensFound: { dtsg: !!tokens.dtsg, lsd: !!tokens.lsd, user: !!tokens.user, jazoest: tokens.jazoest },
  docId: pre.obj.queryID,
  friendlyName,
  variablesBytes: JSON.stringify(vars).length,
  note: '仅打印脱敏信息，不打印 token/lsd/dtsg/cookie',
}, null, 2));

const res = await curlFetch('https://www.facebook.com/api/graphql/', {
  cookie: readCookie(),
  method: 'POST',
  headers: {
    'user-agent': UA, 'accept': '*/*', 'accept-language': 'en-US,en;q=0.9',
    'content-type': 'application/x-www-form-urlencoded',
    'origin': 'https://www.facebook.com', 'referer': url,
    'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin',
    'x-fb-friendly-name': friendlyName,
    'x-fb-lsd': tokens.lsd || '',
  },
  data: body,
});
const text = (res.body || '').replace(/^for \(;;\);/, '');
let parsedRes = null; try { parsedRes = JSON.parse(text); } catch { /* ignore */ }
console.log(JSON.stringify({
  step: 'POST /api/graphql/ (SearchCometResultsInitialResultsQuery)',
  httpStatus: res.status,
  contentType: res.headers['content-type'] || null,
  response: parsedRes ? { error: parsedRes.error, errorSummary: parsedRes.errorSummary, errorDescription: parsedRes.errorDescription, rid: parsedRes.rid, hasPayload: !!parsedRes.payload } : text.slice(0, 200),
  conclusion: parsedRes && parsedRes.error ? 'GraphQL 调用被拒（含 token 仍失败）；HTML 中也没有 SearchCometResultsPaginatedResults_searchQuery 的 doc_id，只有模块元数据 => SSR 翻页不可用，建议 cursor=null。' : 'GraphQL 可调用，可尝试用分页 query 的 doc_id 继续。',
}, null, 2));
