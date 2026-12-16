// research/lib/parse.mjs — 从 SJS JSON 解析出接近 CONTRACT.md 的结构（原型，供实现参考）
import { deepFind, getPath } from './fb.mjs';

export function textOf(x) {
  if (typeof x === 'string') return x;
  if (x && typeof x === 'object' && typeof x.text === 'string') return x.text;
  return '';
}
export function isoFromUnix(sec) {
  if (sec == null || sec === '') return null;
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000).toISOString();
}
function actorToAuthor(a, opts = {}) {
  a = a || {};
  const pic = a.profile_picture || a.profile_picture_depth_0 || a.profile_picture_depth_1 || a.profilePicLarge || null;
  const url = a.url || a.profile_url || (a.id ? 'https://www.facebook.com/profile.php?id=' + a.id : null);
  return {
    id: a.id != null ? String(a.id) : null,
    name: a.name || '',
    href: opts.href ?? (url || null),
    avatar: (pic && (pic.uri || pic.url)) || null,
    url: url || null,
  };
}

// ---------- 帖子 ----------
function externalHref(raw) {
  if (!raw) return null;
  try {
    let u = new URL(raw, 'https://www.facebook.com');
    if (u.hostname === 'l.facebook.com' || u.hostname === 'lm.facebook.com') {
      const t = u.searchParams.get('u');
      if (t) u = new URL(t);
    }
    if (/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/i.test(u.hostname)) return null;
    if (!/^https?:$/.test(u.protocol)) return null;
    return u.href;
  } catch { return null; }
}

function photoFromMedia(m, altFallback = '') {
  if (!m) return null;
  const img = m.image || m.photo_image || m.viewer_image || m.thumbnailImage || null;
  const uri = (img && img.uri) || m.uri || null;
  if (!uri) return null;
  return {
    id: m.id != null ? String(m.id) : '',
    src: uri,
    width: img.width ?? m.width ?? null,
    height: img.height ?? m.height ?? null,
    alt: m.accessibility_caption || m.alt || altFallback || '',
  };
}

function scoreProgressive(p) {
  let s = 0;
  if (p.metadata && p.metadata.quality === 'HD') s += 1e9;
  const m = /[?&]bitrate=(\d+)/.exec(p.progressive_url || '');
  if (m) s += Number(m[1]);
  return s;
}

export function videoInfo(v) {
  if (!v || typeof v !== 'object') return null;
  const vdr = v.videoDeliveryResponseFragment && v.videoDeliveryResponseFragment.videoDeliveryResponseResult;
  const prog = ((vdr && vdr.progressive_urls) || []).filter(p => p && p.progressive_url && !p.failure_reason);
  prog.sort((a, b) => scoreProgressive(b) - scoreProgressive(a));
  let src = prog[0] && prog[0].progressive_url;
  const legacy = v.videoDeliveryLegacyFields || {};
  if (!src) {
    src = legacy.browser_native_hd_url || legacy.browser_native_sd_url || legacy.browser_native_url ||
      legacy.playable_url_quality_hd || legacy.playable_url || null;
  }
  if (!src) return null;
  const poster = (v.preferred_thumbnail && v.preferred_thumbnail.image && v.preferred_thumbnail.image.uri) ||
    v.first_frame_thumbnail || (v.thumbnailImage && v.thumbnailImage.uri) || null;
  return {
    type: 'video',
    src,
    poster,
    width: v.width ?? null,
    height: v.height ?? null,
    alt: v.accessibility_caption || '',
    id: v.id != null ? String(v.id) : '',
    duration: v.length_in_second ?? null,
  };
}

/** 从 story.attachments 提取 photo/video 列表，以及外链预览。 */
export function extractAttachments(atts) {
  const media = [];
  let link = null;
  const seen = new Set();
  for (const att of atts || []) {
    if (!att || typeof att !== 'object') continue;
    const style = att.styles || {};
    const a = style.attachment || {};
    const styleName = style.__typename || '';
    // 候选视频对象（完整数据通常在 styles.attachment.media 或 all_subattachments[].media）
    const subNodes = [
      ...(getPath(a, 'all_subattachments.nodes') || []),
      ...(getPath(a, 'frame_sublayout_subattachments.nodes') || []),
      ...(getPath(a, 'two_photos_subattachments.nodes') || []),
      ...(getPath(a, 'three_photos_subattachments.nodes') || []),
      ...(getPath(a, 'four_photos_subattachments.nodes') || []),
      ...(getPath(a, 'five_photos_subattachments.nodes') || []),
    ];
    const cand = [a.media, att.media, att.target, ...subNodes.map(n => n && (n.media || n))].filter(Boolean);
    const vid = cand.find(v => v.__typename === 'Video' && (v.videoDeliveryResponseFragment || v.videoDeliveryLegacyFields || v.first_frame_thumbnail || v.videoDeliveryResponseFragment));
    if (vid && !/Album/.test(styleName)) {
      const vi = videoInfo(vid);
      if (vi && !seen.has(vi.id + vi.src)) { seen.add(vi.id + vi.src); media.push(vi); }
      // 同一附件不再当图片/外链处理（除非还有 link renderer 且非同源）
    }
    // 相册（Album / AlbumFrame / 多图拼贴）
    if (/Album/.test(styleName)) {
      const nodes = subNodes.length ? subNodes : (a.media ? [{ media: a.media }] : []);
      for (const n of nodes) {
        const m = n && (n.media || n);
        if (!m) continue;
        if (m.__typename === 'Video') {
          const vi = videoInfo(m);
          if (vi && !seen.has(vi.id + vi.src)) { seen.add(vi.id + vi.src); media.push(vi); }
        } else {
          const ph = photoFromMedia(m);
          if (ph && !seen.has(ph.id + ph.src)) { seen.add(ph.id + ph.src); media.push({ type: 'photo', ...ph }); }
        }
      }
    } else if (!vid && (/Photo/.test(styleName) || (a.media && a.media.__typename === 'Photo'))) {
      const m = a.media || att.media;
      const ph = photoFromMedia(m);
      if (ph && !seen.has(ph.id + ph.src)) { seen.add(ph.id + ph.src); media.push({ type: 'photo', ...ph }); }
    }
    // 外链预览：仅当 web_link 指向站外（photo/link 到 facebook.com 的不算）
    const lr = a.story_attachment_link_renderer || {};
    const la = lr.attachment || {};
    const wl = (la.web_link && la.web_link.url) || la.url || null;
    const ext = externalHref(wl);
    if (ext && !link) {
      const imgSrc = (a.media && ((a.media.large_share_image && a.media.large_share_image.uri) ||
        (a.media.flexible_height_share_image && a.media.flexible_height_share_image.uri) ||
        (a.media.image && a.media.image.uri))) || null;
      link = {
        url: ext,
        title: textOf(a.title_with_entities) || textOf(la.title_with_entities) || textOf(la.title) || '',
        description: textOf(a.description_with_entities) || textOf(la.description_with_entities) || textOf(la.description) || '',
        image: imgSrc,
      };
    }
  }
  return { media, link };
}

function parseCommentNode(c) {
  if (!c) return null;
  const author = actorToAuthor(c.author);
  const fb = c.feedback || {};
  const reactors = fb.reactors || {};
  let reactions = 0;
  if (reactors.count_reduced != null) reactions = parseInt(String(reactors.count_reduced).replace(/[^0-9]/g, ''), 10) || 0;
  else if (reactors.count != null) reactions = Number(reactors.count) || 0;
  const replyEdges = getPath(fb, 'replies_connection.edges') || [];
  const replies = replyEdges.map(e => parseCommentNode(e && e.node)).filter(Boolean);
  return {
    id: String(c.legacy_fbid || c.id || ''),
    author: { name: author.name, href: author.href, avatar: author.avatar },
    text: textOf(c.body) || textOf(c.preferred_body),
    createdAt: isoFromUnix(c.created_time),
    reactions,
    replies,
    depth: c.depth ?? 0,
    feedbackId: fb.id || null,
    replyCount: getPath(fb, 'replies_fields.total_count') ?? null,
  };
}

export function extractComments(node) {
  const holders = deepFind(node, o => o.comment_list_renderer && o.comment_list_renderer.feedback, { limit: 3 });
  const fb = holders[0] && holders[0].obj.comment_list_renderer.feedback;
  if (!fb) return [];
  let edges = getPath(fb, 'comment_rendering_instance_for_feed_location.comments.edges') ||
    getPath(fb, 'comment_rendering_instance.comments.edges') || [];
  const tops = [];
  const byId = new Map();
  for (const e of edges) {
    const c = parseCommentNode(e && e.node);
    if (!c) continue;
    byId.set(c.id, c);
    if (c.depth === 0) tops.push(c); // 顶层评论
  }
  // depth>0 的评论按 comment_direct_parent.legacy_fbid 挂到父评论
  for (const e of edges) {
    const raw = e && e.node;
    if (!raw || !(raw.depth > 0)) continue;
    const c = parseCommentNode(raw);
    if (!c) continue;
    const parentId = raw.comment_direct_parent && String(raw.comment_direct_parent.legacy_fbid || raw.comment_direct_parent.id || '');
    const parent = byId.get(parentId) || tops.find(t => t.id === parentId);
    if (parent) parent.replies.push(c);
  }
  return tops;
}

export function extractStats(node) {
  const holders = deepFind(node, o => Array.isArray(o.adaptive_ufi_action_renderers) && o.adaptive_ufi_action_renderers.length, { limit: 3 });
  const fb = holders[0] && holders[0].obj;
  let reactionCount = null, shareCount = null, commentCount = null, reactionList = [];
  if (fb) {
    for (const a of fb.adaptive_ufi_action_renderers) {
      if (!a) continue;
      if (a.__typename === 'UFIStoryReactActionRenderer') {
        reactionCount = getPath(a, 'feedback.reaction_count.count') ?? reactionCount;
      } else if (a.__typename === 'XFBUFIAdaptiveShareActionRenderer') {
        shareCount = getPath(a, 'feedback.share_count.count') ?? shareCount;
      } else if (a.__typename === 'UFICommentActionRenderer') {
        commentCount = getPath(a, 'feedback.comment_rendering_instance.comments.total_count') ?? commentCount;
      }
    }
    const tr = fb.top_reactions && fb.top_reactions.edges;
    if (Array.isArray(tr)) {
      reactionList = tr.map(e => ({ name: getPath(e, 'node.localized_name') || '', count: e.reaction_count })).filter(r => r.name && typeof r.count === 'number');
    }
  }
  // 兜底：comments total_count
  if (commentCount == null) {
    const cc = deepFind(node, o => getPath(o, 'comments.total_count') != null && (o.comment_rendering_instance_for_feed_location || o.comment_rendering_instance || o.__typename === 'Feedback') , { limit: 5 });
    for (const c of cc) { const v = getPath(c.obj, 'comments.total_count'); if (typeof v === 'number' && (commentCount == null || v > commentCount)) commentCount = v; }
  }
  // 兜底：reaction_count / share_count 的 count 形态
  if (reactionCount == null) {
    const r = deepFind(fb || node, o => o.reaction_count && typeof o.reaction_count === 'object' && typeof o.reaction_count.count === 'number', { limit: 4 });
    for (const x of r) { if (x.obj.reaction_count.count >= 0) { reactionCount = x.obj.reaction_count.count; break; } }
  }
  if (shareCount == null) {
    const s = deepFind(fb || node, o => o.share_count && typeof o.share_count === 'object' && typeof o.share_count.count === 'number', { limit: 4 });
    for (const x of s) { shareCount = x.obj.share_count.count; break; }
  }
  // 金额兜底：若 UFI 无 comment_count 但存在 comment_list_renderer
  return { reactions: reactionCount, comments: commentCount, shares: shareCount, reactionList };
}

/** 核心：Feed/Timeline/搜索/帖子页的 Story 对象 -> Post（接近 CONTRACT.md） */
export function storyToPost(node, opts = {}) {
  if (!node || typeof node !== 'object') return null;
  const outer = node;
  const inner = (outer.comet_sections && outer.comet_sections.content && outer.comet_sections.content.story) || outer;
  const depth = opts.depth || 0;
  const id = String(inner.post_id || outer.post_id || '');
  const url = outer.permalink_url || inner.permalink_url || inner.wwwURL || null;
  const actors = (Array.isArray(inner.actors) && inner.actors.length ? inner.actors : outer.actors) || [];
  const author = actorToAuthor(actors[0]);
  if (!author.avatar) {
    const av = deepFind(outer, o => Array.isArray(o.actors) && o.actors[0] && o.actors[0].profile_picture && o.actors[0].profile_picture.uri, { limit: 2 })[0];
    if (av) author.avatar = av.obj.actors[0].profile_picture.uri;
  }
  const text = textOf(inner.message) || textOf(outer.message);
  const createdAt = isoFromUnix(outer.creation_time ?? inner.creation_time);
  const stats = extractStats(outer);
  const atts = (Array.isArray(inner.attachments) && inner.attachments.length ? inner.attachments : outer.attachments) || [];
  const { media, link: firstLink } = extractAttachments(atts);
  let link = firstLink;
  // 某些 feed 节点把附件放在 outer.attachments，若 inner 无附件时也可补
  if (!media.length && !link && atts !== outer.attachments && Array.isArray(outer.attachments) && outer.attachments.length) {
    const r2 = extractAttachments(outer.attachments);
    media.push(...r2.media); if (r2.link) link = r2.link;
  }
  const comments = opts.withComments === false ? [] : extractComments(outer);
  // 转发/引用
  let shared = null;
  if (depth < 1) {
    const cand = inner.attached_story || outer.attached_story || (outer.comet_sections && outer.comet_sections.attached_story) || outer.work_reposted_story || null;
    if (cand && typeof cand === 'object' && (cand.comet_sections || cand.attachments || cand.post_id)) {
      shared = storyToPost(cand, { depth: depth + 1, withComments: false });
    }
  }
  // 小组
  let group = null;
  const tg = inner.target_group || outer.target_group || (deepFind(outer, o => o.target_group && typeof o.target_group === 'object' && o.target_group.id, { limit: 1 })[0] || {}).obj?.target_group;
  if (tg && tg.id) {
    const m = /facebook\.com\/(groups\/[^/?#]+)/i.exec(url || '');
    group = { id: String(tg.id), name: null, href: m ? '/' + m[1] + '/' : null };
  }
  return {
    id,
    url,
    createdAt,
    text,
    author,
    group,
    stats: { reactions: stats.reactions, comments: stats.comments, shares: stats.shares },
    reactions: stats.reactionList,
    media,
    link,
    comments,
    shared,
    // 额外调试字段（实现时可忽略）
    _pinned: !!opts.pinned,
  };
}

// ---------- 主页 ----------
export function profileFromSjs(parsed) {
  // 1) 群组
  const grpHolder = deepFind(parsed, o => o.profile_header_renderer && o.profile_header_renderer.group, { limit: 1 })[0];
  if (grpHolder) {
    const g = grpHolder.obj.profile_header_renderer.group;
    const avatar = (g.profile_picture_for_sticky_bar && g.profile_picture_for_sticky_bar.uri) ||
      (g.profile_picture && g.profile_picture.uri) || null;
    const cover = getPath(g, 'cover_renderer.cover_photo_content.photo.image.uri') ||
      getPath(g, 'cover_photo.photo.image.uri') || null;
    const followersText = getPath(g, 'group_member_profiles.formatted_count_text') || null;
    const privacyText = getPath(g, 'privacy_info.title.text') || null;
    const posts = collectGroupPosts(parsed, g);
    return {
      kind: 'group',
      user: {
        id: String(g.id || ''), name: g.name || '', handle: null, href: null,
        avatar, cover, bio: '', category: null, followersText, followingText: null,
        verified: false, url: g.url || null, privacyText,
      },
      posts, photos: [],
    };
  }
  // 2) 个人/公共主页
  const head = deepFind(parsed, o => o.profile_header_renderer && o.profile_header_renderer.user, { limit: 1 })[0];
  if (!head) return null;
  const u = head.obj.profile_header_renderer.user;
  const avatar = (u.profilePicLarge && u.profilePicLarge.uri) || (u.profile_picture_for_sticky_bar && u.profile_picture_for_sticky_bar.uri) ||
    (u.profilePicMedium && u.profilePicMedium.uri) || null;
  const cover = getPath(u, 'cover_photo.photo.image.uri') || getPath(u, 'cover_photo.photo.viewer_image.uri') || null;
  const verified = !!u.show_verified_badge_on_profile;
  let followersText = null, followingText = null;
  const sc = getPath(u, 'profile_social_context.content');
  if (Array.isArray(sc)) {
    for (const item of sc) {
      const t = getPath(item, 'text.text') || '';
      const uri = item.uri || '';
      if (!t) continue;
      if (/following/.test(uri)) followingText = t;
      else if (/followers|friends|成员/.test(uri) || followersText == null) followersText = t;
    }
  }
  // 分类與标签
  const catHolder = deepFind(parsed, o => o.delegate_page && typeof o.delegate_page.category_name === 'string', { limit: 1 })[0];
  const category = catHolder ? catHolder.obj.delegate_page.category_name : null;
  // 简介（INTRO tile）
  let bio = '';
  const intro = deepFind(parsed, o => o.profile_tile_section_type === 'INTRO', { limit: 1 })[0];
  if (intro) {
    for (const view of getPath(intro.obj, 'profile_tile_views.nodes') || []) {
      const r = view && view.view_style_renderer;
      if (!r) continue;
      const items = getPath(r, 'view.profile_tile_items.nodes') || getPath(r, 'view.profile_tile_items.edges') || [];
      for (const it of items) {
        const n = (it && it.node) || it;
        if (n && n.__typename === 'ProfileStatus') {
          const t = getPath(n, 'profile_status_text.text');
          if (t) bio = bio ? bio + '\n' + t : t;
        }
      }
    }
  }
  // 照片
  const photos = [];
  const photoTile = deepFind(parsed, o => o.profile_tile_section_type === 'PHOTOS', { limit: 1 })[0];
  if (photoTile) {
    const views = getPath(photoTile.obj, 'profile_tile_views.nodes') || [];
    for (const view of views) {
      const r = view && view.view_style_renderer;
      if (!r) continue;
      const items = getPath(r, 'view.profile_tile_items.nodes') || getPath(r, 'view.profile_tile_items.edges') || [];
      for (const it of items) {
        const n = (it && it.node) || {};
        const img = n.viewer_image || n.image || (it && it.image) || {};
        if (img && img.uri) photos.push({ id: String(n.id || ''), src: img.uri, width: img.width ?? null, height: img.height ?? null });
      }
    }
  }
  // 时间线 + 置顶
  const posts = [];
  const seen = new Set();
  const pushStory = (story, pinned) => {
    if (!story || seen.has(story.post_id)) return;
    const p = storyToPost(story, { pinned });
    if (p) { seen.add(story.post_id); posts.push(p); }
  };
  const tlHolder = deepFind(parsed, o => o.timeline_list_feed_units && Array.isArray(o.timeline_list_feed_units.edges) && o.timeline_list_feed_units.edges.length, { limit: 3 })
    .find(x => !Array.isArray(x.obj.timeline_list_feed_units.edges) ? false : x.obj.timeline_list_feed_units.edges.some(e => e && e.node && e.node.post_id));
  // 置顶贴（个人主页：user.profile_pinned_post.pinned_post_story；Page 可能为 null）
  const pinHolder = deepFind(parsed, o => o.profile_pinned_post && o.profile_pinned_post.pinned_post_story, { limit: 2 })[0];
  if (pinHolder) pushStory(pinHolder.obj.profile_pinned_post.pinned_post_story, true);
  if (tlHolder) {
    for (const e of tlHolder.obj.timeline_list_feed_units.edges) {
      const n = e && e.node;
      if (n && n.post_id && n.comet_sections) pushStory(n, false);
    }
  }
  // 时间线游标（存在但契约未使用）
  const tlCursor = (deepFind(parsed, o => o.page_info && typeof o.page_info.end_cursor === 'string' && o.page_info.end_cursor.startsWith('Cg8O'), { limit: 1 })[0] || {}).obj?.page_info || null;
  return {
    kind: 'profile', // 契约 Profile 无 kind；如需区分 user/page，可结合 category 与 show_verified_badge 自行判断
    user: {
      id: String(u.id || ''), name: u.name || '', handle: null, href: null,
      avatar, cover, bio, category, followersText, followingText, verified,
      url: u.url || null,
    },
    posts, photos, timelineCursor: tlCursor,
  };
}

function collectGroupPosts(parsed, g) {
  const out = [];
  const seen = new Set();
  const stories = deepFind(parsed, o => o.__typename === 'Story' && o.post_id && o.comet_sections && (o.permalink_url || o.comet_sections.content), { limit: 40 });
  for (const s of stories) {
    const st = s.obj;
    if (seen.has(st.post_id)) continue;
    const tg = deepFind(st, o => o.target_group && o.target_group.id === String(g.id), { limit: 1 })[0];
    const perm = st.permalink_url || '';
    if (!tg && !(perm.includes('/groups/' + (g.url || '').split('/groups/')[1]?.split('/')[0] + '/'))) continue;
    seen.add(st.post_id);
    const p = storyToPost(st);
    if (p) out.push(p);
  }
  return out;
}

// ---------- 搜索 ----------
export function searchFromSjs(parsed, tab = 'top') {
  const holder = deepFind(parsed, o => o.serpResponse && o.serpResponse.results, { limit: 1 })[0];
  if (!holder) return { query: null, tab, posts: [], profiles: [], cursor: null, hasNextPage: false };
  const results = holder.obj.serpResponse.results;
  const posts = [];
  const profiles = [];
  const seenPost = new Set(), seenProf = new Set();
  const addPost = (story, hint) => {
    if (!story || !story.post_id || seenPost.has(story.post_id)) return;
    seenPost.add(story.post_id);
    const p = storyToPost(story, { withComments: false });
    if (p) { p._tab = hint; posts.push(p); }
  };
  const addProfile = (vm, hintKind) => {
    const prof = vm && vm.profile;
    if (!prof) return;
    const id = String(prof.id || '');
    if (!id || seenProf.has(id)) return;
    seenProf.add(id);
    let kind = hintKind;
    const url = prof.profile_url || prof.url || '';
    if (prof.__typename === 'Group' || /\/groups\//.test(url)) kind = 'group';
    else if (!kind) kind = (getPath(vm, 'primary_snippet_text_with_entities.text') ? 'page' : 'user');
    const primary = textOf(vm.primary_snippet_text_with_entities) || textOf(getPath(vm, 'primary_snippet_text_with_entities.text'));
    const desc = (vm.description_snippets_text_with_entities || []).map(d => textOf(d)).filter(Boolean).join(' ');
    profiles.push({
      id, name: prof.name || '', href: null,
      avatar: (prof.profile_picture && prof.profile_picture.uri) || null,
      kind,
      subtitle: primary || desc || '',
      url: url || null,
      verified: !!prof.is_verified,
    });
  };
  for (const e of results.edges || []) {
    if (!e) continue;
    const rs = e.rendering_strategy || {};
    const vm = rs.view_model || {};
    if (vm.click_model && vm.click_model.story) addPost(vm.click_model.story, tab);
    if (vm.story) addPost(vm.story, tab);
    if (vm.profile) addProfile(vm, tab === 'people' ? 'user' : tab === 'pages' ? 'page' : tab === 'groups' ? 'group' : undefined);
    for (const r of rs.result_rendering_strategies || []) {
      const rv = (r && r.view_model) || {};
      if (rv.story) addPost(rv.story, tab);
      else if (rv.click_model && rv.click_model.story) addPost(rv.click_model.story, tab);
      if (rv.profile) addProfile(rv, undefined);
      // 嵌套模块
      for (const r2 of (r && r.result_rendering_strategies) || []) {
        const rv2 = (r2 && r2.view_model) || {};
        if (rv2.story) addPost(rv2.story, tab);
        if (rv2.profile) addProfile(rv2, undefined);
      }
    }
  }
  const pi = results.page_info || {};
  return {
    query: null, tab, posts, profiles,
    cursor: pi.end_cursor ?? null,
    hasNextPage: !!pi.has_next_page,
    edgeKinds: (results.edges || []).map(e => e && e.node && (e.node.__typename + '/' + (e.node.role || ''))).filter(Boolean),
  };
}
