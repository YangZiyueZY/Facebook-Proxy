/**
 * src/pages/layout.js
 * 页面外壳、设计令牌（CSS 变量）、HTML 转义、时间/数字格式化、URL 清洗与内联图标。
 * 纯 ESM，无运行时依赖；所有函数返回字符串。
 */

import { normalizeUiLang, t } from "./i18n.js";

export const SITE_NAME = "FB Proxy";
export { normalizeUiLang };

/* ============================== 设计系统 ============================== */
export const CSS_TOKENS = `:root{
  color-scheme:light dark;
  --font-sans:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',Roboto,Helvetica,Arial,sans-serif;
  --font-mono:ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace;
  --maxw:680px;
  --bg:#f0f2f5;
  --surface:#ffffff;
  --surface-2:#f0f2f5;
  --surface-3:#e4e6eb;
  --border:#dadde1;
  --border-strong:#ccd0d5;
  --fg:#050505;
  --fg-muted:#65676b;
  --fg-faint:#8a8d91;
  --accent:#1877f2;
  --accent-strong:#166fe5;
  --accent-soft:rgba(24,119,242,.10);
  --accent-border:rgba(24,119,242,.36);
  --danger:#e41e3f;
  --ok:#1a7f37;
  --banner-a:#d6e4ff;
  --banner-b:#eef3fb;
  --radius:14px;
  --shadow:0 1px 2px rgba(0,0,0,.06);
  --header-bg:rgba(255,255,255,.88);
  --overlay:rgba(0,0,0,.88);
}
@media (prefers-color-scheme:dark){
  :root{
    --bg:#18191a;
    --surface:#242526;
    --surface-2:#3a3b3c;
    --surface-3:#4e4f50;
    --border:#3e4042;
    --border-strong:#55585b;
    --fg:#e4e6eb;
    --fg-muted:#b0b3b8;
    --fg-faint:#8a8d91;
    --accent:#2d88ff;
    --accent-strong:#5aa7ff;
    --accent-soft:rgba(45,136,255,.16);
    --accent-border:rgba(45,136,255,.46);
    --danger:#ff5c7a;
    --ok:#57c98a;
    --banner-a:#22344f;
    --banner-b:#1f2733;
    --shadow:none;
    --header-bg:rgba(24,25,26,.88);
    --overlay:rgba(0,0,0,.92);
  }
}`;

export const CSS = `*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-sans);font-size:15px;line-height:1.5;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;display:flex;flex-direction:column;min-height:100vh;min-height:100svh}
img{max-width:100%}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
button{font:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:8px}
::selection{background:var(--accent-soft)}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.skip-link{position:absolute;left:-9999px;top:10px;z-index:100;padding:9px 16px;border-radius:999px;background:var(--surface);border:1px solid var(--border-strong);color:var(--fg);font-size:13px;font-weight:600}
.skip-link:focus{left:16px}
/* ---------- header / footer ---------- */
.site-header{position:sticky;top:0;z-index:40;background:var(--header-bg);-webkit-backdrop-filter:saturate(160%) blur(14px);backdrop-filter:saturate(160%) blur(14px);border-bottom:1px solid var(--border)}
.header-inner{max-width:var(--maxw);margin:0 auto;padding:8px 16px;display:flex;align-items:center;gap:8px 10px;min-height:56px}
.brand{display:inline-flex;align-items:center;gap:8px;color:var(--fg);font-weight:700;letter-spacing:-.012em;flex:0 0 auto}
.brand:hover{text-decoration:none;opacity:.85}
.brand-mark{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--accent);color:#fff;font-family:Georgia,'Times New Roman',serif;font-size:19px;font-weight:700;line-height:1;padding-bottom:2px}
.brand-name{font-size:15px}
.header-search{position:relative;flex:1 1 150px;min-width:0;max-width:300px;margin:0 auto}
.header-search input{width:100%;height:36px;padding:0 38px 0 14px;border-radius:999px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg);font:inherit;font-size:13.5px;transition:border-color .15s,box-shadow .15s,background-color .15s}
.header-search input::placeholder{color:var(--fg-faint)}
.header-search input:focus{outline:none;border-color:var(--accent);background:var(--surface);box-shadow:0 0 0 3px var(--accent-soft)}
.header-search button{position:absolute;right:3px;top:50%;transform:translateY(-50%);display:grid;place-items:center;width:30px;height:30px;border:0;border-radius:50%;background:transparent;color:var(--fg-faint);cursor:pointer;padding:0}
.header-search button:hover{background:var(--surface-3);color:var(--fg)}
.header-search button svg{width:16px;height:16px;fill:currentColor}
.site-nav{display:flex;align-items:center;gap:2px;flex:0 0 auto}
.site-nav a{display:inline-flex;align-items:center;height:32px;padding:0 10px;border-radius:999px;color:var(--fg-muted);font-size:13px;font-weight:600;transition:background-color .15s,color .15s}
.site-nav a:hover{background:var(--surface-2);color:var(--fg);text-decoration:none}
.site-nav a[aria-current="page"]{color:var(--fg);background:var(--surface-2)}
.lang-switch{display:flex;align-items:center;gap:2px;flex:0 0 auto;border:1px solid var(--border);border-radius:999px;padding:2px;background:var(--surface)}
.lang-switch a{display:inline-flex;align-items:center;height:26px;padding:0 9px;border-radius:999px;font-size:12px;font-weight:600;color:var(--fg-muted);white-space:nowrap}
.lang-switch a:hover{color:var(--fg);text-decoration:none}
.lang-switch a[aria-current="true"]{background:var(--accent);color:#fff}
.site-main{flex:1 0 auto;width:100%;max-width:var(--maxw);margin:0 auto;padding:16px 16px 64px}
.site-footer{border-top:1px solid var(--border);margin-top:auto;background:var(--surface)}
.footer-inner{max-width:var(--maxw);margin:0 auto;padding:18px 16px 32px;display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;justify-content:space-between;color:var(--fg-faint);font-size:12.5px}
.footer-inner p{margin:0}
.footer-inner a{color:var(--fg-muted)}
/* ---------- primitives ---------- */
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden;box-shadow:var(--shadow)}
.card--pad{padding:18px}
.page-top{display:flex;align-items:center;gap:8px;margin:0 0 12px}
.back-link{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px 0 9px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--fg-muted);font-size:13px;font-weight:600}
.back-link:hover{background:var(--surface-2);color:var(--fg);text-decoration:none}
.back-link svg{width:16px;height:16px;fill:currentColor}
.section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:24px 4px 10px;font-size:14px;font-weight:650;color:var(--fg);letter-spacing:-.005em}
.section-head--flush{margin:0 0 12px}
.section-count{color:var(--fg-faint);font-weight:500;font-size:13px;font-variant-numeric:tabular-nums}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:44px;padding:0 18px;border-radius:999px;border:1px solid transparent;font:inherit;font-size:14px;font-weight:650;cursor:pointer;white-space:nowrap;transition:background-color .15s,border-color .15s,color .15s,opacity .15s}
.btn-primary{background:var(--accent);color:#fff}
.btn-primary:hover{background:var(--accent-strong);text-decoration:none}
.btn-ghost{background:var(--surface);color:var(--fg);border-color:var(--border-strong)}
.btn-ghost:hover{background:var(--surface-2);text-decoration:none}
.input{flex:1;min-width:0;height:46px;padding:0 16px;border-radius:999px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font:inherit;font-size:15px;transition:border-color .15s,box-shadow .15s}
.input::placeholder{color:var(--fg-faint)}
.input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.input[aria-invalid="true"]{border-color:var(--danger)}
.form-row{display:flex;gap:8px;align-items:center}
.form-row .btn{height:46px}
.field-label{display:block;margin:0 0 7px;font-size:12.5px;font-weight:650;color:var(--fg-muted);letter-spacing:.01em}
.field-hint{margin:8px 0 0;font-size:12px;line-height:1.5;color:var(--fg-faint)}
.empty{padding:36px 20px;text-align:center;color:var(--fg-muted)}
.empty-title{margin:0 0 4px;font-weight:650;color:var(--fg);font-size:14.5px}
.empty-text{margin:0;font-size:13.5px;line-height:1.55}
/* ---------- notices ---------- */
.notice{display:flex;gap:10px;align-items:flex-start;margin:14px 0 0;padding:12px 14px;border-radius:12px;border:1px solid var(--border);background:var(--surface);font-size:13.5px;line-height:1.55;color:var(--fg-muted)}
.notice p{margin:0}
.notice p + p{margin-top:6px}
.notice strong{color:var(--fg);font-weight:650}
.notice-icon{flex:0 0 auto;display:grid;place-items:center;width:20px;height:20px;margin-top:1px}
.notice-icon svg{width:16px;height:16px;fill:currentColor}
.notice--warning{border-color:rgba(255,173,31,.42);background:rgba(255,173,31,.09);color:var(--fg)}
.notice--warning .notice-icon{color:#b26a00}
.notice--info{border-color:var(--accent-border);background:var(--accent-soft);color:var(--fg)}
.notice--info .notice-icon{color:var(--accent)}
.notice a{color:var(--accent)}
.notice-body{min-width:0}
@media (prefers-color-scheme:dark){.notice--warning{border-color:rgba(255,173,31,.32);background:rgba(255,173,31,.10)}.notice--warning .notice-icon{color:#ffcf70}}
/* ---------- home ---------- */
.home{max-width:580px;margin:0 auto}
.hero{text-align:center;padding:26px 2px 0}
.hero-eyebrow{display:inline-flex;align-items:center;gap:7px;padding:5px 13px;border:1px solid var(--border);border-radius:999px;background:var(--surface);color:var(--fg-muted);font-size:12px;letter-spacing:.01em;margin:0}
.hero-eyebrow svg{width:13px;height:13px;fill:var(--accent)}
.hero h1{margin:16px 0 10px;font-size:clamp(26px,6.4vw,34px);line-height:1.2;letter-spacing:-.025em;font-weight:700}
.hero-lead{margin:0 auto;max-width:48ch;color:var(--fg-muted);font-size:14.5px;line-height:1.6}
.hero-search{margin-top:24px;text-align:left}
.hero-form{margin-top:18px;text-align:left}
.search-form{display:flex;gap:8px;align-items:center;position:relative}
.search-form .search-icon{position:absolute;left:15px;top:50%;transform:translateY(-50%);width:17px;height:17px;fill:var(--fg-faint);pointer-events:none}
.search-form .input{padding-left:40px}
.search-form .btn{height:46px}
.home-card{margin-top:18px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:18px;box-shadow:var(--shadow)}
.home > .notice{margin-top:18px}
.home-points{display:grid;gap:12px;margin:0;padding:0;list-style:none}
.home-point{display:flex;gap:11px;align-items:flex-start;font-size:13.5px;line-height:1.55;color:var(--fg-muted)}
.home-point b{display:block;color:var(--fg);font-weight:600}
.home-point-icon{flex:0 0 auto;display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--accent-soft);color:var(--accent)}
.home-point-icon svg{width:15px;height:15px;fill:currentColor}
.fallback-code{display:flex;flex-direction:column;gap:6px;margin-top:10px;font-family:var(--font-mono);font-size:12.5px;color:var(--fg-muted)}
.fallback-code code{padding:5px 8px;border-radius:7px;background:var(--surface-2);border:1px solid var(--border);overflow-wrap:anywhere;font-family:inherit}
.home-docs-link{display:inline-flex;align-items:center;gap:6px;margin-top:12px;font-size:13.5px;font-weight:600}
.home-docs-link svg{width:14px;height:14px;fill:currentColor}
/* ---------- avatars ---------- */
.avatar{display:block;border-radius:50%;object-fit:cover;background:var(--surface-3);width:44px;height:44px;flex:0 0 auto}
.avatar--sm{width:32px;height:32px}
.avatar--xs{width:24px;height:24px}
.avatar--lg{width:56px;height:56px}
.avatar--xl{width:88px;height:88px}
.avatar-fallback{display:grid;place-items:center;border-radius:50%;background:var(--accent-soft);color:var(--accent);font-weight:700;line-height:1;text-transform:uppercase;width:44px;height:44px;font-size:17px;flex:0 0 auto}
.avatar-fallback.avatar--sm{font-size:13px}
.avatar-fallback.avatar--xs{font-size:11px}
.avatar-fallback.avatar--lg{font-size:22px}
.avatar-fallback.avatar--xl{font-size:34px}
.badge{width:16px;height:16px;flex:0 0 auto;display:inline-block;vertical-align:-2px}
/* ---------- post ---------- */
.post{position:relative}
.post--list{padding:14px 16px}
.post + .post{border-top:1px solid var(--border)}
.post-row{display:flex;gap:11px;align-items:flex-start}
.post-avatar{flex:0 0 auto;line-height:0;display:block}
.post-main{flex:1;min-width:0}
.post-head{display:flex;align-items:center;flex-wrap:wrap;gap:2px 6px;font-size:14.5px;line-height:1.35}
.post-author{font-weight:650;color:var(--fg);overflow-wrap:anywhere}
.post-author:hover{text-decoration:underline}
.post-dot{color:var(--fg-faint);font-size:12px}
.post-time{color:var(--fg-faint);font-size:13px}
a.post-time:hover{text-decoration:underline;color:var(--fg-muted)}
.post-group{display:inline-flex;align-items:center;gap:4px;color:var(--fg-muted);font-size:12.5px;background:var(--surface-2);border:1px solid var(--border);border-radius:999px;padding:1px 8px}
.post-group:hover{color:var(--accent);text-decoration:none;border-color:var(--accent-border)}
.post-text{font-size:16px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;margin-top:4px}
.post-text a{color:var(--accent);word-break:break-all}
.post-text a:hover{text-decoration:underline}
.post-text.is-collapsed{max-height:320px;overflow:hidden;-webkit-mask-image:linear-gradient(#000 72%,transparent);mask-image:linear-gradient(#000 72%,transparent)}
.text-toggle{display:inline-flex;align-items:center;margin:6px 0 0;padding:0;border:0;background:none;color:var(--accent);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.text-toggle:hover{text-decoration:underline}
.post--detail{padding:18px 18px 16px}
.post--detail .post-head{font-size:15px}
.post--detail .post-author{font-size:16px}
.post--detail .post-text{font-size:18px;line-height:1.62;margin-top:12px}
.post--detail .post-subline{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:3px;font-size:13px;color:var(--fg-faint)}
.post--detail .post-subline .post-time{font-size:13px}
.post-stats{display:flex;flex-wrap:wrap;align-items:center;gap:6px 18px;margin-top:12px;color:var(--fg-muted);font-size:13px}
.stat{display:inline-flex;align-items:center;gap:6px;min-width:0}
.stat svg{width:17px;height:17px;fill:currentColor;opacity:.85;flex:0 0 auto}
.stat b{font-weight:600;font-variant-numeric:tabular-nums;color:var(--fg-muted)}
.stat-label{color:var(--fg-faint);font-weight:500}
.post-foot{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 14px;margin-top:10px;padding-top:10px;border-top:1px solid var(--border)}
.post-foot .post-stats{margin-top:0}
.post-more{display:inline-flex;align-items:center;gap:4px;font-size:13px;font-weight:600;color:var(--accent);white-space:nowrap}
.post-more svg{width:14px;height:14px;fill:currentColor}
.post-detail-foot{margin-top:14px;padding-top:12px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px}
.post-detail-foot .post-stats{margin-top:0}
.post-origin-wrap{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;min-width:0}
.post-origin{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;min-width:0}
.post-origin svg{width:15px;height:15px;fill:currentColor;flex:0 0 auto}
.post-origin a{overflow-wrap:anywhere}
.post-id{font-family:var(--font-mono);font-size:11.5px;color:var(--fg-faint);white-space:nowrap}
/* reactions */
.reactions{margin-top:14px;padding-top:12px;border-top:1px solid var(--border)}
.reactions-title{margin:0;font-size:13px;font-weight:650;color:var(--fg)}
.reaction-list{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:6px}
.reaction-list li{display:grid;grid-template-columns:minmax(3.5em,auto) 1fr auto;gap:10px;align-items:center;font-size:12.5px;color:var(--fg-muted)}
.rx-name{overflow-wrap:anywhere}
.rx-bar{height:6px;border-radius:999px;background:var(--surface-3);overflow:hidden}
.rx-fill{display:block;height:100%;border-radius:999px;background:var(--accent)}
.rx-count{font-variant-numeric:tabular-nums;color:var(--fg-muted)}
/* media galleries */
.gallery{display:grid;gap:3px;margin-top:12px;border-radius:12px;overflow:hidden;background:var(--surface-2);border:1px solid var(--border)}
.gallery--single{display:block}
.gallery--2{grid-template-columns:1fr 1fr;aspect-ratio:16/9}
.gallery--3{grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;aspect-ratio:16/10}
.gallery--3 .g-cell:first-child{grid-row:span 2}
.gallery--4{grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;aspect-ratio:1/1}
.gallery--many{grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;aspect-ratio:1/1}
.g-cell{position:relative;display:block;overflow:hidden;min-height:0;cursor:zoom-in;background:var(--surface-3);line-height:0}
.g-cell img{display:block;width:100%;height:100%;object-fit:cover;background:var(--surface-3);transition:opacity .15s}
.g-cell:hover img{opacity:.92}
.gallery--single .g-cell{cursor:zoom-in;background:var(--surface-3)}
.gallery--single .g-cell img{width:100%;height:auto;max-height:min(78vh,720px);object-fit:contain;background:var(--surface-3)}
.g-cell--extra{display:none}
.g-more{position:absolute;inset:0;display:grid;place-items:center;background:rgba(0,0,0,.5);color:#fff;font-size:22px;font-weight:650;line-height:1;pointer-events:none}
.video-wrap{margin-top:12px;border-radius:12px;overflow:hidden;background:#000;border:1px solid var(--border)}
.video-wrap video{display:block;width:100%;height:auto;max-height:min(78vh,640px);background:#000}
.video-poster{position:relative;display:block;line-height:0;background:#000}
.video-poster img{display:block;width:100%;height:auto;max-height:min(78vh,640px);object-fit:contain;opacity:.82}
.video-play{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}
.video-play svg{width:54px;height:54px;fill:#fff;filter:drop-shadow(0 2px 10px rgba(0,0,0,.45))}
.video-tag{position:absolute;left:10px;top:10px;padding:2px 8px;border-radius:6px;background:rgba(0,0,0,.62);color:#fff;font-size:11px;font-weight:600;line-height:1.5}
.quoted{margin-top:12px;border:1px solid var(--border);border-radius:12px;padding:12px;background:var(--surface)}
.quoted-label{margin:0 0 8px;font-size:11.5px;font-weight:650;letter-spacing:.04em;text-transform:uppercase;color:var(--fg-faint)}
.quoted-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap;font-size:13.5px;line-height:1.3}
.quoted-name{font-weight:650;color:var(--fg)}
.quoted-time{color:var(--fg-faint);font-size:12.5px}
.quoted-text{margin-top:6px;font-size:14.5px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.quoted-text a{color:var(--accent);word-break:break-all}
.quoted .gallery{margin-top:10px}
.gallery--shared{display:grid;gap:2px;margin-top:9px;border-radius:10px;overflow:hidden;background:var(--surface-2);border:1px solid var(--border);grid-template-columns:1fr 1fr;max-width:260px}
.gallery--shared.gallery--single{display:block;max-width:100%}
.gallery--shared .g-cell{cursor:zoom-in}
.gallery--shared.gallery--single .g-cell img{max-height:300px}
.gallery--shared .g-cell img{aspect-ratio:1/1;height:auto;object-fit:cover}
.gallery--shared.gallery--single .g-cell img{aspect-ratio:auto}
/* link card */
.link-card{display:flex;flex-direction:column;margin-top:12px;border:1px solid var(--border);border-radius:12px;overflow:hidden;background:var(--surface);color:inherit}
a.link-card:hover{text-decoration:none;background:var(--surface-2)}
.link-card-img{display:block;width:100%;max-height:280px;object-fit:cover;background:var(--surface-3)}
.link-card-body{padding:11px 13px 12px}
.link-card-domain{margin:0;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--fg-faint);overflow-wrap:anywhere}
.link-card-title{margin:4px 0 0;font-size:15px;font-weight:650;line-height:1.35;color:var(--fg);overflow-wrap:anywhere}
.link-card-desc{margin:5px 0 0;font-size:13px;line-height:1.5;color:var(--fg-muted);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
/* comments */
.comments-list{background:var(--surface)}
.comment-thread{padding:12px 14px}
.comment-thread + .comment-thread{border-top:1px solid var(--border)}
.comment{display:flex;gap:9px;align-items:flex-start}
.comment-avatar{flex:0 0 auto;line-height:0;display:block}
.comment-main{flex:1;min-width:0}
.comment-bubble{display:inline-block;max-width:100%;background:var(--surface-2);border-radius:14px;padding:8px 11px}
.comment-head{line-height:1.35}
.comment-name{display:inline-block;font-size:13px;font-weight:650;color:var(--fg);line-height:1.35;overflow-wrap:anywhere}
.comment-name:hover{text-decoration:underline}
.comment-text{margin-top:2px;font-size:14px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;color:var(--fg)}
.comment-text a{color:var(--accent);word-break:break-all}
.comment-text a:hover{text-decoration:underline}
.comment-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin:5px 0 0 4px;font-size:12px;color:var(--fg-faint)}
.comment-meta time{font-variant-numeric:tabular-nums}
.comment-likes{display:inline-flex;align-items:center;gap:4px;color:var(--fg-muted);font-weight:600}
.comment-likes svg{width:13px;height:13px;fill:var(--accent)}
.comment-replies{margin:9px 0 0 2px;padding-left:11px;border-left:2px solid var(--surface-3);display:grid;gap:9px}
.comment-replies .comment-bubble{padding:6px 10px}
.comment-replies .comment-text{font-size:13.5px}
/* lightbox */
.lightbox{position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:var(--overlay);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);padding:16px}
.lb-stage{max-width:min(100%,1100px);max-height:100%;display:flex;align-items:center;justify-content:center}
.lb-img{display:block;max-width:100%;max-height:calc(100vh - 104px);max-height:calc(100svh - 104px);width:auto;height:auto;object-fit:contain;border-radius:6px;background:#000;box-shadow:0 12px 48px rgba(0,0,0,.5)}
.lb-btn{position:absolute;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.55);color:#fff;cursor:pointer;padding:0;transition:background-color .15s}
.lb-btn:hover{background:rgba(0,0,0,.8)}
.lb-btn svg{width:22px;height:22px;fill:currentColor}
.lb-close{top:14px;right:14px}
.lb-prev{left:10px;top:50%;transform:translateY(-50%)}
.lb-next{right:10px;top:50%;transform:translateY(-50%)}
.lb-counter{position:absolute;bottom:18px;left:50%;transform:translateX(-50%);padding:4px 12px;border-radius:999px;background:rgba(0,0,0,.6);color:#fff;font-size:12.5px;font-variant-numeric:tabular-nums;white-space:nowrap}
body.lb-open{overflow:hidden}
/* ---------- profile ---------- */
.profile{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden;box-shadow:var(--shadow)}
.profile-cover{height:168px;background:linear-gradient(125deg,var(--banner-a),var(--banner-b) 62%,var(--surface-2))}
.profile-cover img{display:block;width:100%;height:100%;object-fit:cover}
.profile-body{padding:0 18px 18px}
.profile-avatar-row{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin-top:-42px}
.profile-avatar{display:block;width:88px;height:88px;border-radius:50%;border:4px solid var(--surface);background:var(--surface-3);object-fit:cover;position:relative}
.profile-avatar.avatar-fallback{background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-size:34px;font-weight:700;text-transform:uppercase}
.profile-original{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:999px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font-size:12.5px;font-weight:600;white-space:nowrap;flex:0 0 auto;margin-bottom:4px}
.profile-original:hover{background:var(--surface-2);text-decoration:none}
.profile-original svg{width:14px;height:14px;fill:currentColor}
.profile-name{margin:12px 0 0;font-size:22px;font-weight:700;letter-spacing:-.015em;display:flex;align-items:center;gap:6px;flex-wrap:wrap;line-height:1.28;overflow-wrap:anywhere}
.profile-category{margin:4px 0 0;color:var(--fg-muted);font-size:13.5px}
.profile-bio{margin:12px 0 0;font-size:14.5px;line-height:1.58;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.profile-bio a{color:var(--accent)}
.profile-stats{display:flex;flex-wrap:wrap;gap:6px 16px;margin:13px 0 0;padding:0;list-style:none;font-size:13.5px;color:var(--fg-muted)}
.profile-stats li{display:inline-flex;align-items:center;gap:5px;min-width:0}
.profile-stats svg{width:15px;height:15px;fill:currentColor;opacity:.7;flex:0 0 auto}
.profile-stats b{color:var(--fg);font-weight:650;font-variant-numeric:tabular-nums}
.photo-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:6px}
.photo-grid a{display:block;aspect-ratio:1/1;overflow:hidden;border-radius:5px;background:var(--surface-3);line-height:0;cursor:zoom-in}
.photo-grid img{display:block;width:100%;height:100%;object-fit:cover}
/* ---------- search ---------- */
.search-box{margin:0 0 4px}
.result-meta{margin:12px 4px 0;color:var(--fg-faint);font-size:12.5px;line-height:1.5;overflow-wrap:anywhere}
.result-meta b{color:var(--fg-muted);font-weight:600}
.tabs{display:flex;gap:2px;margin:14px 0 12px;border-bottom:1px solid var(--border);overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.tabs::-webkit-scrollbar{display:none}
.tab{flex:0 0 auto;padding:10px 13px;font-size:13.5px;font-weight:600;color:var(--fg-faint);border-bottom:2px solid transparent;margin-bottom:-1px;border-radius:8px 8px 0 0;white-space:nowrap;letter-spacing:.01em}
.tab:hover{color:var(--fg);background:var(--surface-2);text-decoration:none}
.tab.is-active{color:var(--fg);border-bottom-color:var(--accent)}
.people{list-style:none;margin:0;padding:0}
.person + .person{border-top:1px solid var(--border)}
.person-link{display:flex;align-items:center;gap:12px;padding:12px 14px;color:inherit}
.person-link:hover{background:var(--surface-2);text-decoration:none}
.person-main{min-width:0;flex:1}
.person-name{font-weight:650;font-size:14.5px;color:var(--fg);display:flex;align-items:center;gap:6px;flex-wrap:wrap;overflow-wrap:anywhere}
.person-sub{display:block;margin-top:2px;font-size:12.5px;color:var(--fg-faint);overflow-wrap:anywhere}
.kind-badge{flex:0 0 auto;font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;background:var(--accent-soft);color:var(--accent);letter-spacing:.02em;line-height:1.5}
.load-more{display:flex;flex-direction:column;align-items:center;gap:8px;margin:18px 0 0}
.load-more a,.load-more button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 20px;border-radius:999px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;white-space:nowrap}
.load-more a:hover,.load-more button:hover{background:var(--surface-2);text-decoration:none}
.load-more a[aria-disabled="true"],.load-more button[aria-disabled="true"],.load-more button:disabled{opacity:.65;cursor:progress}
.load-more svg{width:15px;height:15px;fill:currentColor;opacity:.7}
.load-more-error{margin:0;text-align:center;font-size:12.5px;line-height:1.5;color:var(--danger)}
.search-more{margin-top:12px;display:flex;flex-direction:column;gap:12px}
/* ---------- translation (Sogou) ---------- */
.tr-bar{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;margin-top:10px;font-size:12.5px;color:var(--fg-muted)}
.tr-bar-label{font-weight:600;color:var(--fg-muted)}
.tr-select{height:30px;padding:0 8px;border-radius:8px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font:inherit;font-size:12.5px;cursor:pointer;max-width:100%}
.tr-select:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.tr-bar-provider{font-size:11.5px;font-weight:600;color:var(--fg-faint);white-space:nowrap}
.tr-panel{margin-top:8px;padding:10px 12px;border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:10px;background:var(--surface-2)}
.tr-panel-head{display:flex;align-items:center;justify-content:space-between;gap:6px 10px;flex-wrap:wrap}
.tr-provider{font-size:11.5px;font-weight:650;letter-spacing:.02em;color:var(--accent);white-space:nowrap}
.tr-actions{display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap}
.tr-text{margin:6px 0 0;font-size:15.5px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;color:var(--fg)}
.tr-status{margin:5px 0 0;font-size:12.5px;line-height:1.5;color:var(--fg-muted)}
.tr-note{margin:5px 0 0;font-size:11.5px;line-height:1.5;color:var(--fg-faint)}
.tr-error{margin:5px 0 0;display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12.5px;line-height:1.5;color:var(--danger)}
.tr-link{display:inline-flex;align-items:center;padding:0;border:0;background:none;color:var(--accent);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap}
.tr-link:hover{text-decoration:underline}
.tr-link[disabled]{opacity:.6;cursor:progress}
.quoted .tr-panel{padding:8px 10px;border-radius:9px}
.quoted .tr-text{font-size:14px;line-height:1.55}
.comment-tr{margin-top:6px}
.tr-comment-btn{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--fg-muted);font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;white-space:nowrap}
.tr-comment-btn:hover{border-color:var(--accent-border);color:var(--accent);background:var(--accent-soft)}
.tr-comment-btn[disabled]{opacity:.6;cursor:progress}
.tr-panel--comment{margin-top:6px;padding:8px 10px;border-radius:9px;border-left-width:2px}
.tr-panel--comment .tr-text{font-size:13.5px;line-height:1.55;margin-top:4px}
.tr-panel--comment .tr-status,.tr-panel--comment .tr-error{font-size:12px}
/* ---------- error ---------- */
.error-page{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;min-height:44vh;padding:36px 6px}
.error-code{margin:0;font-size:clamp(56px,16vw,88px);font-weight:750;letter-spacing:-.045em;line-height:1;color:var(--fg);font-variant-numeric:tabular-nums}
.error-title{margin:16px 0 0;font-size:18px;font-weight:650;letter-spacing:-.01em}
.error-message{margin:8px 0 0;color:var(--fg-muted);font-size:14.5px;line-height:1.6;max-width:44ch;overflow-wrap:anywhere}
.error-extra{margin-top:16px;font-size:13.5px;color:var(--fg-muted);width:100%}
.error-extra p{margin:0}
.error-actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:22px}
.auth-help{width:100%;max-width:560px;margin-top:20px;text-align:left}
.auth-help-title{margin:0 0 8px;font-size:14px;font-weight:650;color:var(--fg)}
.auth-help p{margin:0;font-size:13px;line-height:1.6;color:var(--fg-muted)}
.auth-help .docs-code{margin:8px 0 12px}
.auth-help code{font-family:var(--font-mono);font-size:12.5px;color:var(--fg)}
.auth-help-note{margin-top:10px!important;font-size:12.5px!important;color:var(--fg-faint)!important}
/* ---------- API docs ---------- */
.docs-hero{max-width:62ch;margin:8px 0 0;color:var(--fg-muted);font-size:14px;line-height:1.65}
.docs-hero code{font-family:var(--font-mono);font-size:12.5px;color:var(--fg)}
.docs-section{margin-top:24px}
.docs-section h2{margin:0 0 4px;font-size:16px;font-weight:650;letter-spacing:-.01em}
.docs-section h3{margin:16px 0 4px;font-size:13.5px;font-weight:650;color:var(--fg)}
.section-desc{margin:0 0 10px;color:var(--fg-faint);font-size:13px;line-height:1.6}
.section-desc code,.docs-note code,.docs-params code{font-family:var(--font-mono);font-size:12px;color:var(--fg)}
.table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.docs-table{width:100%;border-collapse:collapse;font-size:13px}
.docs-table th,.docs-table td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--border);vertical-align:top}
.docs-table tr:last-child td{border-bottom:0}
.docs-table th{font-size:11.5px;font-weight:650;color:var(--fg-faint);letter-spacing:.04em;text-transform:uppercase;white-space:nowrap}
.docs-table td:first-child{white-space:nowrap}
.docs-table code,.docs-pill{font-family:var(--font-mono);font-size:12.5px}
.docs-table code{color:var(--fg);white-space:nowrap}
.docs-table td:last-child code{white-space:normal}
.docs-pill{display:inline-block;padding:1px 7px;border-radius:6px;background:var(--accent-soft);color:var(--accent);font-size:11.5px;font-weight:650;letter-spacing:.02em;white-space:nowrap}
.docs-params{margin:10px 0 0;padding:0;list-style:none;font-size:13px;line-height:1.65;color:var(--fg-muted)}
.docs-params li{padding:3px 0}
.docs-params code{font-family:var(--font-mono);color:var(--fg);font-size:12.5px}
.docs-code{margin:10px 0 0;padding:12px 14px;border-radius:10px;background:var(--surface-2);border:1px solid var(--border);overflow-x:auto;font-family:var(--font-mono);font-size:12.5px;line-height:1.65;color:var(--fg);tab-size:2;white-space:pre}
.docs-code code{font-family:inherit;font-size:inherit}
.docs-note{margin:10px 0 0;padding:10px 12px;border-left:2px solid var(--accent-border);background:var(--accent-soft);border-radius:0 8px 8px 0;font-size:13px;line-height:1.6;color:var(--fg-muted)}
/* ---------- responsive ---------- */
@media (max-width:720px){
  .site-main{padding:12px 12px 56px}
  .footer-inner{padding-bottom:calc(28px + env(safe-area-inset-bottom))}
  .post--list{padding:13px 12px}
  .post--detail{padding:15px 13px 14px}
  .post--detail .post-text{font-size:16.5px}
  .profile-cover{height:128px}
  .profile-body{padding:0 14px 16px}
  .comment-thread{padding:11px 12px}
  .docs-table th,.docs-table td{padding:8px 7px}
  .docs-code{font-size:11.5px;white-space:pre-wrap;overflow-wrap:anywhere}
  .photo-grid{grid-template-columns:repeat(3,1fr)}
  .tr-select{font-size:16px;height:34px}
}
@media (max-width:640px){
  .header-inner{flex-wrap:wrap;padding:8px 12px;row-gap:8px}
  .brand{order:1}
  .lang-switch{order:2;margin-left:auto}
  .header-search{order:3;flex:1 0 100%;max-width:none;margin:0}
  .site-nav{display:none}
  .header-search input{height:38px;font-size:16px}
}
@media (max-width:420px){
  .site-main{padding:10px 8px 52px}
  .header-inner{padding:8px 10px}
  .hero{padding-top:18px}
  .hero h1{font-size:clamp(23px,7.2vw,29px)}
  .search-form .btn{padding:0 14px}
  .post-dot{display:none}
  .post-head{gap:2px 5px}
  .stat-label{display:none}
  .post-avatar .avatar{width:38px;height:38px}
  .comments-list .avatar--sm{width:28px;height:28px}
  .docs-table td:first-child{white-space:normal}
  .docs-table code{white-space:normal;overflow-wrap:anywhere}
  .lb-prev{left:4px}
  .lb-next{right:4px}
  .lb-btn{width:40px;height:40px}
  .profile-original span{display:none}
  .profile-original{width:34px;padding:0;justify-content:center}
}
@media (hover:none){
  .site-nav a{height:36px}
  .back-link{height:38px}
}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
@media print{
  .site-header,.site-footer,.site-nav,.back-link,.search-box,.load-more,.text-toggle,.lightbox,.post-more,.profile-original{display:none!important}
  .site-main{max-width:none;padding:0}
  body{background:#fff;color:#000}
  .card,.profile,.quoted,.home-card{box-shadow:none}
}`;

/* ============================== 转义与属性 ============================== */
/** 把任意值转成安全的 HTML 文本。 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 属性值转义（与文本转义同规则）。 */
export const escapeAttr = escapeHtml;

/** 仅在值非空时输出属性，避免 undefined / null 泄漏到 HTML。 */
export function attr(name, value) {
  if (value === null || value === undefined || value === "") return "";
  return " " + name + '="' + escapeAttr(value) + '"';
}

/* ============================== 数字 / 时间格式化 ============================== */
const numberFmt = new Intl.NumberFormat("en-US");
const REL_FMT = {
  zh: new Intl.RelativeTimeFormat("zh-CN", { numeric: "auto" }),
  en: new Intl.RelativeTimeFormat("en", { numeric: "auto" }),
};
const DT_FMT = {
  zh: new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Shanghai" }),
  en: new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Shanghai" }),
};
const DATE_FMT = {
  zh: new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Shanghai" }),
  en: new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Shanghai" }),
};

function trimZero(n) {
  return n.toFixed(1).replace(/\.0$/, "");
}

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * 数量格式化：
 *   zh: 999 -> "999"，2150 -> "2,150"，12345 -> "1.2万"，1.2e8 -> "1.2亿"
 *   en: 999 -> "999"，2150 -> "2,150"，12345 -> "12.3K"，1.2e6 -> "1.2M"
 * 字符串原样保留（纯数字字符串也会格式化）；null / undefined / "" 返回 null。
 */
export function formatCount(value, lang = "zh") {
  const l = normalizeUiLang(lang);
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    if (/^\d+$/.test(text)) return formatCount(Number(text), l);
    return text;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const n = Math.max(0, Math.floor(num));
  if (l === "en") {
    if (n >= 1e9) return trimZero(n / 1e9) + "B";
    if (n >= 1e6) return trimZero(n / 1e6) + "M";
    if (n >= 1e4) return trimZero(n / 1e3) + "K";
    return numberFmt.format(n);
  }
  if (n >= 1e8) return trimZero(n / 1e8) + "亿";
  if (n >= 1e4) return trimZero(n / 1e4) + "万";
  return numberFmt.format(n);
}

/** 绝对日期时间（按界面语言；Asia/Shanghai）。 */
export function formatDateTime(iso, lang = "zh") {
  const date = toDate(iso);
  if (!date) return "";
  return DT_FMT[normalizeUiLang(lang)].format(date);
}

/** 绝对日期（按界面语言；Asia/Shanghai）。 */
export function formatDate(iso, lang = "zh") {
  const date = toDate(iso);
  if (!date) return "";
  return DATE_FMT[normalizeUiLang(lang)].format(date);
}

/** ISO 字符串（用于 <time datetime>）；无效返回空串。 */
export function isoString(iso) {
  const date = toDate(iso);
  return date ? date.toISOString() : "";
}

/**
 * 相对时间：刚刚 / 3 分钟前 / 5 小时前 / 3 天前；超过 8 天回落为绝对日期。
 * 第二参为界面语言，第三参可传 now（测试用）。
 */
export function formatRelativeTime(iso, lang = "zh", now = Date.now()) {
  const l = normalizeUiLang(lang);
  const date = toDate(iso);
  if (!date) return "";
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const diff = date.getTime() - (Number.isFinite(nowMs) ? nowMs : Date.now());
  const abs = Math.abs(diff);
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;
  if (abs < 45 * 1000) return l === "en" ? "just now" : "刚刚";
  const rel = function (unit, ms) {
    const rounded = Math.round(diff / ms);
    return REL_FMT[l].format(rounded === 0 ? (diff < 0 ? -1 : 1) : rounded, unit);
  };
  if (abs < HOUR) return rel("minute", MINUTE);
  if (abs < DAY) return rel("hour", HOUR);
  if (abs < 8 * DAY) return rel("day", DAY);
  return DATE_FMT[l].format(date);
}

/* ============================== URL 清洗 ============================== */
/** 只允许站内相对路径（以单个 / 开头、不含控制字符与反斜杠）。 */
export function safePath(value, fallback = "/") {
  const raw = String(value === null || value === undefined ? "" : value).trim();
  if (!raw || raw.length > 2000) return fallback;
  if (raw.charAt(0) !== "/" || raw.charAt(1) === "/" || raw.charAt(1) === "\\") return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return fallback;
  return raw;
}

/** 允许站内相对路径或 http(s) 绝对地址；其他（javascript:、data: 等）返回空串。 */
export function safeHref(value) {
  const raw = String(value === null || value === undefined ? "" : value).trim();
  if (!raw || raw.length > 4000) return "";
  if (/[\u0000-\u001f\u007f\s\\]/.test(raw)) return "";
  if (raw.charAt(0) === "/" && raw.charAt(1) !== "/") return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  return "";
}

/** 仅允许 http(s) 绝对地址（用于 Facebook 原始链接、外链、封面等）。 */
export function safeExternalUrl(value) {
  const raw = String(value === null || value === undefined ? "" : value).trim();
  if (!raw || raw.length > 4000) return "";
  if (/[\u0000-\u001f\u007f\s\\]/.test(raw)) return "";
  return /^https?:\/\//i.test(raw) ? raw : "";
}

/** 图片 / 媒体地址：允许站内 /media/... 或 http(s)。 */
export const safeImageUrl = safeHref;

/** 仅允许站内链接（个人主页、帖子等），用于数据里的 href 字段。 */
export function safeInternalHref(value) {
  const href = safeHref(value);
  return href.charAt(0) === "/" ? href : "";
}

/** 翻译目标语言（与后端 /api/translate 支持代码一致；首个 zh-CHS 为默认；不支持 zh-CHT）。 */
export const TRANSLATE_LANGS = [
  { code: "zh-CHS", label: "简体中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "ru", label: "Русский" },
  { code: "es", label: "Español" },
];

/** 搜索分类归一化：top / posts / people / pages / groups / videos。 */
export const SEARCH_TABS = ["top", "posts", "people", "pages", "groups", "videos"];
export function normalizeSearchTab(value) {
  const s = String(value === null || value === undefined ? "" : value).trim().toLowerCase();
  return SEARCH_TABS.indexOf(s) !== -1 ? s : "top";
}

/** 搜索页链接：保留 q 与 tab；cursor 非空时附带 cursor。 */
export function searchHref(query, tab, cursor) {
  const params = new URLSearchParams();
  const q = query === null || query === undefined ? "" : String(query);
  if (q) params.set("q", q);
  params.set("tab", normalizeSearchTab(tab));
  if (cursor) params.set("cursor", String(cursor));
  return "/search?" + params.toString();
}

/** 归一化页面 opts：{lang, hasCookie, path, origin, authRequired}。 */
export function normalizeOpts(opts) {
  const o = opts && typeof opts === "object" ? opts : {};
  const originRaw = typeof o.origin === "string" ? o.origin.trim().replace(/\/+$/, "") : "";
  const origin = /^https?:\/\/[^\s]+$/i.test(originRaw) ? originRaw : "";
  return {
    lang: normalizeUiLang(o.lang),
    hasCookie: o.hasCookie === true,
    path: safePath(o.path, ""),
    origin: origin,
    authRequired: o.authRequired === true,
  };
}

/* ============================== 内联图标 ============================== */
const svg = function (path) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + path + '"/></svg>';
};

export const ICON_PATHS = {
  search: "M10.25 3.75a6.5 6.5 0 1 0 4.06 11.58l4.06 4.05 1.41-1.41-4.05-4.06a6.5 6.5 0 0 0-5.48-10.16zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z",
  arrowLeft: "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
  arrowRight: "M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z",
  chevronDown: "M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z",
  like: "M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z",
  comment: "M12 3C6.48 3 2 6.58 2 11c0 2.13 1.05 4.07 2.75 5.5L4 21l4.9-2.45c.98.28 2.02.45 3.1.45 5.52 0 10-3.58 10-8s-4.48-8-10-8zm0 14c-1.02 0-2-.15-2.92-.43l-.35-.1-2.47 1.23.35-2.29-.27-.2C5.58 14.6 4.8 13.14 4.8 11.5 4.8 8.1 8.03 5.2 12 5.2s7.2 2.9 7.2 6.3-3.23 6.3-7.2 6.3z",
  share: "M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z",
  link: "M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z",
  external: "M14 3h7v7h-2V6.41l-8.29 8.3-1.42-1.42L17.59 5H14V3zM5 5h6v2H7v10h10v-4h2v6H5V5z",
  info: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z",
  warning: "M12 2L1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z",
  play: "M8 5.14v13.72L19 12 8 5.14z",
  close: "M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
  prev: "M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z",
  next: "M8.59 16.59L10 18l6-6-6-6-1.41 1.41L13.17 12z",
  photo: "M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z",
  users: "M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z",
};

export function icon(name) {
  const path = ICON_PATHS[name];
  return path ? svg(path) : "";
}

const VERIFIED_PATH =
  "M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.67-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.34 2.19c-1.39-.46-2.9-.2-3.91.81s-1.27 2.52-.81 3.91c-1.31.67-2.19 1.91-2.19 3.34s.88 2.67 2.19 3.34c-.46 1.39-.2 2.9.81 3.91s2.52 1.27 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.67-.88 3.34-2.19c1.39.46 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z";

/** 认证徽章（aria-label 随界面语言变化）。 */
export function verifiedBadge(lang) {
  return (
    '<svg class="badge" viewBox="0 0 24 24" role="img" aria-label="' +
    escapeAttr(t(lang, "profile.verified")) +
    '" focusable="false"><path fill="var(--accent)" d="' + VERIFIED_PATH + '"/></svg>'
  );
}

/* ============================== 页面外壳 ============================== */
/**
 * 渲染完整 HTML 文档。
 * @param {{title?: string, description?: string, body?: string, nav?: 'home'|'search'|'docs'|'',
 *          lang?: 'zh'|'en', path?: string, searchQuery?: string, scripts?: string,
 *          lightbox?: boolean, bodyClass?: string, head?: string}} options
 */
export function renderLayout(options = {}) {
  const o = options && typeof options === "object" ? options : {};
  const lang = normalizeUiLang(o.lang);
  const path = safePath(o.path, "/");
  const nav = o.nav || "";
  const title = o.title || "";
  const description = o.description || t(lang, "site.tagline");
  const documentTitle = title ? title + " · " + SITE_NAME : SITE_NAME + " · " + t(lang, "site.tagline");
  const htmlLang = lang === "en" ? "en" : "zh-CN";
  const ogLocale = lang === "en" ? "en_US" : "zh_CN";
  const searchQuery = o.searchQuery === null || o.searchQuery === undefined ? "" : String(o.searchQuery);
  const back = encodeURIComponent(path);
  const zhHref = "/settings?lang=zh&back=" + back;
  const enHref = "/settings?lang=en&back=" + back;
  const current = function (key) {
    return nav === key ? ' aria-current="page"' : "";
  };
  const langLink = function (code, label, href) {
    const isCurrent = lang === code;
    return (
      '<a href="' + escapeAttr(href) + '" hreflang="' + (code === "en" ? "en" : "zh-CN") + '" lang="' +
      (code === "en" ? "en" : "zh-CN") + '"' + (isCurrent ? ' aria-current="true"' : "") + ">" +
      escapeHtml(label) + "</a>"
    );
  };
  const lightboxHtml = o.lightbox ? renderLightbox(lang) : "";

  return [
    "<!DOCTYPE html>",
    '<html lang="' + htmlLang + '">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    "<title>" + escapeHtml(documentTitle) + "</title>",
    '<meta name="description" content="' + escapeAttr(description) + '">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f0f2f5">',
    '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#18191a">',
    '<meta name="robots" content="noindex, nofollow">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="' + escapeAttr(SITE_NAME) + '">',
    '<meta property="og:locale" content="' + ogLocale + '">',
    '<meta property="og:title" content="' + escapeAttr(documentTitle) + '">',
    '<meta property="og:description" content="' + escapeAttr(description) + '">',
    '<meta name="twitter:card" content="summary">',
    "<style>",
    CSS_TOKENS,
    CSS,
    "</style>",
    o.head || "",
    "</head>",
    "<body" + attr("class", o.bodyClass || "") + ">",
    '<a class="skip-link" href="#main">' + escapeHtml(t(lang, "layout.skip")) + "</a>",
    '<header class="site-header">',
    '  <div class="header-inner">',
    '    <a class="brand" href="/" aria-label="' + escapeAttr(SITE_NAME + " — " + t(lang, "nav.home")) + '">',
    '      <span class="brand-mark" aria-hidden="true">f</span>',
    '      <span class="brand-name">' + escapeHtml(SITE_NAME) + "</span>",
    "    </a>",
    '    <form class="header-search" action="/search" method="get" role="search">',
    '      <label class="sr-only" for="site-search">' + escapeHtml(t(lang, "header.searchLabel")) + "</label>",
    '      <input id="site-search" name="q" type="search" value="' + escapeAttr(searchQuery) + '" placeholder="' +
      escapeAttr(t(lang, "header.searchPlaceholder")) + '" autocomplete="off" spellcheck="false" enterkeyhint="search">',
    '      <input type="hidden" name="tab" value="top">',
    '      <button type="submit" aria-label="' + escapeAttr(t(lang, "header.searchSubmit")) + '">' + icon("search") + "</button>",
    "    </form>",
    '    <nav class="site-nav" aria-label="' + escapeAttr(t(lang, "layout.navAria")) + '">',
    '      <a href="/"' + current("home") + ">" + escapeHtml(t(lang, "nav.home")) + "</a>",
    '      <a href="/docs"' + current("docs") + ">" + escapeHtml(t(lang, "nav.docs")) + "</a>",
    "    </nav>",
    '    <div class="lang-switch" role="group" aria-label="' + escapeAttr(t(lang, "layout.langAria")) + '">',
    "      " + langLink("zh", t(lang, "lang.zh"), zhHref),
    "      " + langLink("en", t(lang, "lang.en"), enHref),
    "    </div>",
    "  </div>",
    "</header>",
    '<main id="main" class="site-main" tabindex="-1">',
    o.body || "",
    "</main>",
    '<footer class="site-footer">',
    '  <div class="footer-inner">',
    "    <p>" + escapeHtml(t(lang, "layout.footerNote")) + "</p>",
    '    <p><a href="/">' + escapeHtml(t(lang, "nav.home")) + '</a> · <a href="/search">' + escapeHtml(t(lang, "nav.search")) +
      '</a> · <a href="/docs">' + escapeHtml(t(lang, "nav.docs")) + '</a> · <a href="/health">' + escapeHtml(t(lang, "nav.status")) + "</a></p>",
    "  </div>",
    "</footer>",
    lightboxHtml,
    o.scripts || "",
    "</body>",
    "</html>",
  ].join("\n");
}

/** 灯箱外壳（由 client.js 的内联脚本驱动；无 JS 时链接直接打开原图）。 */
export function renderLightbox(lang) {
  const l = normalizeUiLang(lang);
  return [
    '<div class="lightbox" id="lightbox" hidden role="dialog" aria-modal="true" aria-label="' + escapeAttr(t(l, "lightbox.label")) + '">',
    '  <button type="button" class="lb-btn lb-close" data-lb-close aria-label="' + escapeAttr(t(l, "lightbox.close")) + '">' + icon("close") + "</button>",
    '  <button type="button" class="lb-btn lb-prev" data-lb-prev aria-label="' + escapeAttr(t(l, "lightbox.prev")) + '">' + icon("prev") + "</button>",
    '  <div class="lb-stage"><img class="lb-img" alt="" decoding="async"></div>',
    '  <button type="button" class="lb-btn lb-next" data-lb-next aria-label="' + escapeAttr(t(l, "lightbox.next")) + '">' + icon("next") + "</button>",
    '  <div class="lb-counter" aria-live="polite"></div>',
    "</div>",
  ].join("\n");
}
