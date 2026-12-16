#!/usr/bin/env node
// research/probe-search.mjs — 搜索 6 个 tab 探针：serpResponse 结构、cursor/page_info、结果类型。
// 用法: node research/probe-search.mjs [--q=genshin] [--tabs=top,posts,people,pages,groups,videos] [--json]
import { fetchHtml, extractSjs, deepFind, detectAuth } from './lib/fb.mjs';
import { searchFromSjs } from './lib/parse.mjs';

const ALL_TABS = ['top', 'posts', 'people', 'pages', 'groups', 'videos'];
const argv = process.argv.slice(2);
const opt = Object.fromEntries(argv.filter(a => a.startsWith('--')).map(a => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
const q = opt.q || 'genshin';
const tabs = (opt.tabs ? String(opt.tabs).split(',') : ALL_TABS).filter(t => ALL_TABS.includes(t));
const asJson = !!opt.json;

for (const tab of tabs) {
  const url = 'https://www.facebook.com/search/' + tab + '?q=' + encodeURIComponent(q);
  const res = await fetchHtml(url);
  const auth = detectAuth(res.status, res.headers, res.body, res.url);
  const parsed = extractSjs(res.body);
  const serpHolder = deepFind(parsed, o => o.serpResponse && o.serpResponse.results, { limit: 1 })[0];
  const sr = searchFromSjs(parsed, tab);
  const raw = serpHolder ? serpHolder.obj.serpResponse.results : null;
  const report = {
    url, tab, q,
    http: { status: res.status, finalUrl: res.url, auth: auth.state, setLogin: auth.setLogin, title: auth.title.slice(0, 60) },
    serpPath: serpHolder ? serpHolder.path : null,
    http404Body: res.status === 404 ? res.body.slice(0, 30) : undefined,
    edgeKinds: sr.edgeKinds,
    rawEdges: raw ? raw.edges.length : 0,
    hasNextPage: raw ? raw.page_info && raw.page_info.has_next_page : null,
    cursorLength: raw && raw.page_info && raw.page_info.end_cursor ? String(raw.page_info.end_cursor).length : 0,
    resultKeys: raw ? Object.keys(raw) : [],
    posts: sr.posts.map(p => ({ id: p.id, url: (p.url || '').slice(0, 70), createdAt: p.createdAt, textHead: (p.text || '').slice(0, 30), media: p.media.map(m => m.type), stats: p.stats, comments: p.comments.length })),
    profiles: sr.profiles.map(p => ({ id: p.id, name: p.name, kind: p.kind, url: p.url, subtitle: p.subtitle.slice(0, 40), verified: p.verified })),
  };
  if (asJson) console.log(JSON.stringify(report, null, 2));
  else {
    console.log('================ tab=' + tab + ' q=' + q);
    console.log('HTTP', report.http.status, '| set-login:', report.http.setLogin || '(none)', '| auth:', report.http.auth, report.http404Body ? '| body=' + JSON.stringify(report.http404Body) : '');
    if (!raw) { console.log('NO serpResponse'); continue; }
    console.log('serp path:', report.serpPath);
    console.log('edges:', report.rawEdges, '| kinds:', JSON.stringify(report.edgeKinds));
    console.log('bytab:', 'resultKeys', JSON.stringify(report.resultKeys), '| hasNext:', report.hasNextPage, '| cursorLen:', report.cursorLength);
    console.log('posts:', JSON.stringify(report.posts));
    console.log('profiles:', JSON.stringify(report.profiles.slice(0, 5)));
  }
}
