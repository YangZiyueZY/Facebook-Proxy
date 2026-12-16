#!/usr/bin/env node
// research/probe-auth.mjs — 登录态/失效/挑战页识别探针（不打印 Cookie）。
// 用法: node research/probe-auth.mjs
import { fetchHtml, detectAuth } from './lib/fb.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const cases = [
  { name: 'logged-in home', url: 'https://www.facebook.com/', withCookie: true },
  { name: 'logged-in search', url: 'https://www.facebook.com/search/posts?q=genshin', withCookie: true },
  { name: 'no-cookie home', url: 'https://www.facebook.com/', withCookie: false },
  { name: 'no-cookie search', url: 'https://www.facebook.com/search/posts?q=genshin', withCookie: false },
  { name: 'no-cookie public page', url: 'https://www.facebook.com/Genshinimpact', withCookie: false },
  { name: 'bogus-cookie home', url: 'https://www.facebook.com/', withCookie: true, cookie: 'c_user=0; xs=invalid; datr=invalid' },
  { name: 'bogus-cookie search', url: 'https://www.facebook.com/search/posts?q=genshin', withCookie: true, cookie: 'c_user=0; xs=invalid; datr=invalid' },
];

for (const c of cases) {
  let res, err = null;
  try { res = await fetchHtml(c.url, { withCookie: c.withCookie, cookie: c.cookie }); } catch (e) { err = String(e.message || e); }
  if (err) { console.log(c.name, '=> ERROR', err); continue; }
  const a = detectAuth(res.status, res.headers, res.body, res.url);
  const hasLoginForm = /id="login_form"|name="login_form"/i.test(res.body);
  console.log(JSON.stringify({
    case: c.name,
    httpStatus: res.status,
    finalUrl: res.url,
    setLogin: res.headers['set-login'] || null,
    contentType: res.headers['content-type'] || null,
    title: a.title.slice(0, 80),
    state: a.state,
    loginPage: a.loginPage,
    hasLoginForm,
    challenge: a.challenge,
    bodyBytes: res.body.length,
    bodyHead: res.body.slice(0, 20).replace(/\n/g, ' '),
  }));
}
