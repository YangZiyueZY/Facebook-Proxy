#!/usr/bin/env node
// research/probe-posts.mjs — 帖子页探针：抓取帖子 HTML，输出目标 Post 的 JSON 路径、附件类型与归一化结果。
// 用法: node research/probe-posts.mjs [postUrl ...] [--json]
// 默认 URL 覆盖：多图相册 / 单图 / 视频 Reel / permalink.php 短文 / 长文。
import { fetchHtml, extractSjs, deepFind, detectAuth } from './lib/fb.mjs';
import { storyToPost } from './lib/parse.mjs';

const DEFAULT_URLS = [
  'https://www.facebook.com/Genshinimpact/posts/pfbid027HSwuddvsSp4QMfUMcSKM7erDmfTc2iDWqk3sAiBb638uHt8F5KxeWjY51AgSg5Tl', // 3 图相册
  'https://www.facebook.com/Genshinimpact/posts/pfbid02YA7YksgkdiYfSpQXKBNSRVfaTESmHaaSyecR2PKYwziE9Yw7GBSvcSU2MwTDUBu1l', // 单图
  'https://www.facebook.com/reel/2386272728790123/', // 视频 Reel
  'https://www.facebook.com/permalink.php?story_fbid=pfbid02v2hUrJKvR3nckS5x1u77Yn6mV8q2gyxR8SYAgCmMQJTripqpm2HgHBToHJc4Dn9Sl&id=61597563653524',
  'https://www.facebook.com/Paimon2Quotes/posts/pfbid027n2PyBchTVBwrZrNPQUzck9C8L1V9AQQWTMXLPf4hGeGMyKpige4AJ4TnL5pCpal', // 长文+图
];

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const urls = args.filter(a => !a.startsWith('--'));
const list = urls.length ? urls : DEFAULT_URLS;

function normUrl(u) {
  if (!u) return '';
  try {
    const x = new URL(u, 'https://www.facebook.com');
    return (x.origin + x.pathname).replace(/\/+$/, '').toLowerCase();
  } catch { return String(u).replace(/\/+$/, '').toLowerCase(); }
}

function findTargetStory(parsed, requestedUrl) {
  const want = normUrl(requestedUrl);
  const stories = deepFind(parsed, o => o.__typename === 'Story' && o.post_id && o.comet_sections && o.permalink_url, { limit: 80 });
  // 1) permalink 与请求 URL 一致（忽略 query/尾斜杠）
  let hit = stories.find(s => normUrl(s.obj.permalink_url) === want);
  // 2) data.node_v2 / data.node（主查询结果，不是 viewer.news_feed 相关推荐）
  if (!hit) {
    const ordered = stories
      .filter(s => /\.data\.node(_v2)?$/.test(s.path) && !/\.viewer\.|\.edges\./.test(s.path))
      .sort((a, b) => {
        const rank = p => p.endsWith('.data.node_v2') ? 0 : 1;
        return rank(a.path) - rank(b.path);
      });
    hit = ordered[0];
  }
  return { hit, stories };
}

function attachmentPaths(node) {
  const inner = (node.comet_sections && node.comet_sections.content && node.comet_sections.content.story) || node;
  const out = [];
  const atts = inner.attachments || node.attachments || [];
  atts.forEach((att, i) => {
    const style = att.styles || {};
    const a = style.attachment || {};
    out.push({
      index: i,
      style: style.__typename || null,
      mediaTypename: (a.media && a.media.__typename) || (att.media && att.media.__typename) || null,
      attachmentKeys: Object.keys(a).slice(0, 14),
      allSubattachments: (a.all_subattachments && a.all_subattachments.count) || (a.frame_sublayout_subattachments && a.frame_sublayout_subattachments.count) || null,
      hasVideoDelivery: !!(a.media && a.media.videoDeliveryResponseFragment) || !!(att.media && att.media.videoDeliveryResponseFragment),
      webLink: (() => {
        const lr = a.story_attachment_link_renderer || {};
        return (lr.attachment && lr.attachment.web_link && lr.attachment.web_link.url) || null;
      })(),
    });
  });
  return out;
}

function compactPost(p) {
  return {
    id: p.id,
    url: p.url,
    createdAt: p.createdAt,
    textLength: (p.text || '').length,
    textHead: (p.text || '').slice(0, 50),
    author: { id: p.author.id, name: p.author.name, href: p.author.href, avatar: /fbcdn\.net/.test(p.author.avatar || '') },
    group: p.group,
    stats: p.stats,
    reactions: p.reactions.slice(0, 4),
    media: p.media.map(m => ({ type: m.type, srcHost: m.src && new URL(m.src).hostname, poster: !!m.poster, width: m.width, height: m.height, duration: m.duration ?? undefined, id: m.id })),
    link: p.link ? { url: p.link.url, title: p.link.title, description: p.link.description, image: !!p.link.image } : null,
    comments: p.comments.length,
    firstComment: p.comments[0] ? { id: p.comments[0].id, author: p.comments[0].author.name, reactions: p.comments[0].reactions, createdAt: p.comments[0].createdAt, replyCount: p.comments[0].replyCount, replies: p.comments[0].replies.length } : null,
    shared: p.shared ? { id: p.shared.id, url: p.shared.url } : null,
  };
}

for (const url of list) {
  const res = await fetchHtml(url);
  const auth = detectAuth(res.status, res.headers, res.body, res.url);
  const parsed = extractSjs(res.body);
  const { hit, stories } = findTargetStory(parsed, url);
  let post = null, reelData = null;
  if (hit) {
    post = storyToPost(hit.obj);
  } else {
    // Reel 等稀疏页：data.video.creation_story.attachments[0].media
    const vh = deepFind(parsed, o => o.video && o.video.creation_story, { limit: 1 })[0];
    if (vh) {
      const cs = vh.obj.video.creation_story;
      const fake = { post_id: String(vh.obj.video.id || ''), permalink_url: url, comet_sections: { content: { story: { post_id: String(vh.obj.video.id || ''), attachments: cs.attachments } } }, attachments: cs.attachments, creation_time: null, actors: [] };
      post = storyToPost(fake);
      reelData = { path: vh.path + '.video.creation_story', keys: Object.keys(cs) };
    }
  }
  const report = {
    url,
    http: { status: res.status, finalUrl: res.url, auth: auth.state, setLogin: auth.setLogin, title: auth.title, challenge: auth.challenge },
    sjsBlocks: parsed.length,
    target: hit ? { path: hit.path, matchedBy: 'story' } : (reelData ? { path: reelData.path, matchedBy: 'video.creation_story (sparse)' } : null),
    candidateStoryPaths: stories.slice(0, 6).map(s => s.path.replace(/^\$\./, '') + ' #' + s.obj.post_id),
    rawAttachments: hit ? attachmentPaths(hit.obj) : [],
    post: post ? compactPost(post) : null,
    note: reelData ? 'Reel 页初始 HTML 只有 data.video.creation_story.attachments，无 post_id/正文/作者/评论；用 permalink 帖子链接更完整。' : undefined,
  };
  if (asJson) console.log(JSON.stringify(report, null, 2));
  else {
    console.log('================ ' + url);
    console.log('HTTP', report.http.status, '| set-login:', report.http.setLogin || '(none)', '| auth:', report.http.auth, '| title:', report.http.title.slice(0, 60));
    console.log('SJS blocks:', report.sjsBlocks, '| target:', report.target ? report.target.path + ' (' + report.target.matchedBy + ')' : 'NOT FOUND');
    if (report.candidateStoryPaths.length) console.log('stories:', report.candidateStoryPaths.join(' | '));
    if (report.rawAttachments.length) console.log('attachments:', JSON.stringify(report.rawAttachments));
    console.log('POST:', JSON.stringify(report.post, null, 1));
    if (report.note) console.log('NOTE:', report.note);
  }
}
