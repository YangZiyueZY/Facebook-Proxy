#!/usr/bin/env node
// research/probe-profile.mjs — 主页探针（公共主页 / 个人主页 / 小组）。
// 用法: node research/probe-profile.mjs [url ...] [--json]
import { fetchHtml, extractSjs, deepFind, detectAuth } from './lib/fb.mjs';
import { profileFromSjs } from './lib/parse.mjs';

const DEFAULT_URLS = [
  'https://www.facebook.com/Genshinimpact',
  'https://www.facebook.com/wongchai.kangkeeree.7',
  'https://www.facebook.com/groups/genshinimpactofficial',
];
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const urls = args.filter(a => !a.startsWith('--'));
const list = urls.length ? urls : DEFAULT_URLS;

const compactUrl = (u) => (u ? u.replace(/([?&](oh|oe|_nc_[a-z]+)=[^&]+)/g, '').slice(0, 90) : null);

for (const url of list) {
  const res = await fetchHtml(url);
  const auth = detectAuth(res.status, res.headers, res.body, res.url);
  const parsed = extractSjs(res.body);
  const prof = profileFromSjs(parsed);
  const header = deepFind(parsed, o => o.profile_header_renderer && (o.profile_header_renderer.user || o.profile_header_renderer.group), { limit: 1 })[0];
  const pinned = deepFind(parsed, o => o.profile_pinned_post && o.profile_pinned_post.pinned_post_story, { limit: 1 })[0];
  const tiles = deepFind(parsed, o => o.profile_tile_section_type, { limit: 12 }).map(x => x.obj.profile_tile_section_type);
  const report = {
    url,
    http: { status: res.status, finalUrl: res.url, auth: auth.state, setLogin: auth.setLogin, title: auth.title.slice(0, 70) },
    headerPath: header ? header.path : null,
    kind: prof ? prof.kind : null,
    user: prof ? {
      id: prof.user.id, name: prof.user.name, url: prof.user.url,
      hasAvatar: /fbcdn\.net/.test(prof.user.avatar || ''), hasCover: /fbcdn\.net/.test(prof.user.cover || ''),
      bioLength: (prof.user.bio || '').length, category: prof.user.category,
      followersText: prof.user.followersText, followingText: prof.user.followingText,
      verified: prof.user.verified, privacyText: prof.user.privacyText ?? undefined,
    } : null,
    timeline: prof ? prof.posts.map(p => ({
      id: p.id, pinned: p._pinned || undefined, textHead: (p.text || '').slice(0, 40),
      media: p.media.map(m => m.type), stats: p.stats, group: p.group ? p.group.id : null,
      commentsLoaded: p.comments.length,
    })) : [],
    timelineCursor: prof && prof.timelineCursor ? { hasNext: prof.timelineCursor.has_next_page, cursorLen: String(prof.timelineCursor.end_cursor || '').length } : null,
    pinnedPath: pinned ? pinned.path : null,
    tileTypes: tiles,
    photos: prof ? prof.photos.slice(0, 4).map(p => ({ id: p.id, srcHost: p.src && new URL(p.src).hostname, width: p.width, height: p.height })) : [],
    photoCount: prof ? prof.photos.length : 0,
    sjsBlocks: parsed.length,
  };
  if (asJson) console.log(JSON.stringify(report, null, 2));
  else {
    console.log('================ ' + url);
    console.log('HTTP', report.http.status, '| set-login:', report.http.setLogin || '(none)', '| auth:', report.http.auth, '| title:', report.http.title);
    if (!prof) { console.log('未能解析出 Profile（可能不是主页或页面结构变化）。header:', report.headerPath); continue; }
    console.log('header path:', report.headerPath);
    console.log('user:', JSON.stringify(report.user));
    console.log('timeline:', JSON.stringify(report.timeline, null, 1));
    console.log('timelineCursor:', JSON.stringify(report.timelineCursor), '| pinnedPath:', report.pinnedPath);
    console.log('tiles:', report.tileTypes, '| photos:', report.photoCount, JSON.stringify(report.photos));
  }
}
