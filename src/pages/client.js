/**
 * src/pages/client.js
 * 页面内联脚本（无外链、无框架）：
 *   - 灯箱：点击 [data-lightbox] 打开，按 [data-gallery] 分组，支持前后切换 / Esc / 方向键 / 点击遮罩关闭
 *   - 长文折叠：列表卡里 [data-collapsible] 超过阈值才折叠；无 JS 时全文直接展示
 *   - 渐进增强翻页：[data-more-control] 点击后 fetch 片段（追加 fragment=1），追加到目标容器，
 *     读取 X-FB-Next-Cursor 更新 cursor 或隐藏加载更多区域；失败保留按钮并提示可重试。
 *     支持 kind=search（结果容器 [data-search-results]）、profile（[data-profile-posts]）、
 *     comments（[data-comments-list]，请求 /post/comments?cursor=...&fragment=1）。
 * 内联脚本不使用模板字符串与正则，避免引号/反斜杠被模板字符串吞掉。
 */

import { normalizeUiLang, t } from "./i18n.js";
import { TRANSLATE_LANGS } from "./layout.js";

/** 安全嵌入 <script> 的 JSON：转义 < 防止 </script> 提前闭合。 */
function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/** 把内联脚本包进 <script> 标签。 */
function wrapScript(body) {
  return "<script>\n" + body + "\n</script>";
}

const BROWSER_BODY = [
  "(function () {",
  '  "use strict";',
  "  var CONFIG = __CONFIG__;",
  '  var lightbox = document.getElementById("lightbox");',
  '  var lbImg = lightbox ? lightbox.querySelector(".lb-img") : null;',
  '  var lbCounter = lightbox ? lightbox.querySelector(".lb-counter") : null;',
  '  var lbPrev = lightbox ? lightbox.querySelector("[data-lb-prev]") : null;',
  '  var lbNext = lightbox ? lightbox.querySelector("[data-lb-next]") : null;',
  "  var items = [];",
  "  var index = 0;",
  "  var lastFocus = null;",
  "  var moreBusy = false;",
  "  var MORE_TIMEOUT_MS = 20000;",
  "",
  "  function toArray(list) {",
  "    return Array.prototype.slice.call(list);",
  "  }",
  "",
  "  function collect(link) {",
  '    var group = link.closest ? link.closest("[data-gallery]") : null;',
  "    var root = group || document;",
  '    return toArray(root.querySelectorAll("a[data-lightbox]"));',
  "  }",
  "",
  "  function update() {",
  "    if (!items.length) return;",
  "    var link = items[index];",
  '    var full = link.getAttribute("data-full") || link.getAttribute("href") || "";',
  '    var alt = link.getAttribute("data-alt") || "";',
  "    if (lbImg) {",
  '      lbImg.setAttribute("src", full);',
  '      lbImg.setAttribute("alt", alt);',
  "    }",
  "    if (lbCounter) {",
  '      lbCounter.textContent = CONFIG.counter.replace("{index}", String(index + 1)).replace("{total}", String(items.length));',
  "    }",
  "    var single = items.length < 2;",
  "    if (lbPrev) lbPrev.hidden = single;",
  "    if (lbNext) lbNext.hidden = single;",
  "  }",
  "",
  "  function open(link) {",
  "    if (!lightbox) return;",
  "    items = collect(link);",
  "    index = items.indexOf(link);",
  "    if (index < 0) index = 0;",
  "    lastFocus = link;",
  "    update();",
  "    lightbox.hidden = false;",
  '    document.body.classList.add("lb-open");',
  '    var closeBtn = lightbox.querySelector("[data-lb-close]");',
  "    if (closeBtn) closeBtn.focus();",
  "  }",
  "",
  "  function close() {",
  "    if (!lightbox || lightbox.hidden) return;",
  "    lightbox.hidden = true;",
  '    document.body.classList.remove("lb-open");',
  '    if (lbImg) lbImg.removeAttribute("src");',
  "    if (lastFocus && lastFocus.focus) lastFocus.focus();",
  "    lastFocus = null;",
  "  }",
  "",
  "  function step(delta) {",
  "    if (!items.length) return;",
  "    index = (index + delta + items.length) % items.length;",
  "    update();",
  "  }",
  "",
  "  document.addEventListener(\"click\", function (event) {",
  "    var target = event.target;",
  "    if (!target || !target.closest) return;",
  '    var link = target.closest("a[data-lightbox]");',
  "    if (link) {",
  "      event.preventDefault();",
  "      open(link);",
  "      return;",
  "    }",
  "    if (!lightbox || lightbox.hidden) return;",
  '    if (target.closest("[data-lb-close]") || target === lightbox) {',
  "      close();",
  "      return;",
  "    }",
  '    if (target.closest("[data-lb-prev]")) {',
  "      step(-1);",
  "      return;",
  "    }",
  '    if (target.closest("[data-lb-next]")) {',
  "      step(1);",
  "      return;",
  "    }",
  "  });",
  "",
  '  document.addEventListener("keydown", function (event) {',
  "    if (!lightbox || lightbox.hidden) return;",
  '    if (event.key === "Escape") {',
  "      close();",
  '    } else if (event.key === "ArrowLeft") {',
  "      event.preventDefault();",
  "      step(-1);",
  '    } else if (event.key === "ArrowRight") {',
  "      event.preventDefault();",
  "      step(1);",
  "    }",
  "  });",
  "",
  '  var collapsibles = toArray(document.querySelectorAll("[data-collapsible]"));',
  "  for (var i = 0; i < collapsibles.length; i += 1) {",
  "    var el = collapsibles[i];",
  "    var wrap = el.parentNode;",
  '    var btn = wrap ? wrap.querySelector("[data-text-toggle]") : null;',
  "    if (!btn) continue;",
  "    if (el.scrollHeight > 360) {",
  '      el.classList.add("is-collapsed");',
  "      btn.hidden = false;",
  "      btn.textContent = CONFIG.expand;",
  '      btn.setAttribute("aria-expanded", "false");',
  "    }",
  "  }",
  "",
  '  document.addEventListener("click", function (event) {',
  "    var target = event.target;",
  "    if (!target || !target.closest) return;",
  '    var btn = target.closest("[data-text-toggle]");',
  "    if (!btn) return;",
  "    var wrap = btn.parentNode;",
  '    var el = wrap ? wrap.querySelector("[data-collapsible]") : null;',
  "    if (!el) return;",
  '    var collapsed = el.classList.toggle("is-collapsed");',
  "    btn.textContent = collapsed ? CONFIG.expand : CONFIG.collapse;",
  '    btn.setAttribute("aria-expanded", collapsed ? "false" : "true");',
  "  });",
  "",
  "  /* ---------- 渐进增强翻页 ---------- */",
  "  function setMoreError(wrap, message) {",
  "    if (!wrap) return;",
  '    var err = wrap.querySelector("[data-more-error]");',
  "    if (!err) return;",
  "    if (message) {",
  "      err.textContent = message;",
  "      err.hidden = false;",
  "    } else {",
  '      err.textContent = "";',
  "      err.hidden = true;",
  "    }",
  "  }",
  "",
  "  function moreTarget(kind) {",
  '    if (kind === "search") return document.querySelector("[data-search-results]");',
  '    if (kind === "profile") return document.querySelector("[data-profile-posts]");',
  '    if (kind === "comments") return document.querySelector("[data-comments-list]");',
  "    return null;",
  "  }",
  "",
  "  function appendMore(kind, html) {",
  "    var target = moreTarget(kind);",
  '    if (!target) throw new Error("missing more target");',
  "    if (!html || !html.trim()) return;",
  '    if (kind === "profile" || kind === "comments") {',
  '      var empty = target.querySelector(".empty");',
  "      if (empty && empty.parentNode) empty.parentNode.removeChild(empty);",
  "    }",
  '    target.insertAdjacentHTML("beforeend", html);',
  "  }",
  "",
  "  function moreUrl(control, kind) {",
  '    if (kind === "comments") {',
  '      var token = control.getAttribute("data-cursor") || "";',
  '      if (!token) return "";',
  '      return "/post/comments?cursor=" + encodeURIComponent(token) + "&fragment=1";',
  "    }",
  '    var href = control.getAttribute("href") || "";',
  '    if (!href) return "";',
  "    var parsed = new URL(href, window.location.origin);",
  '    parsed.searchParams.set("fragment", "1");',
  "    return parsed.pathname + parsed.search + parsed.hash;",
  "  }",
  "",
  '  document.addEventListener("click", function (event) {',
  "    var target = event.target;",
  "    if (!target || !target.closest) return;",
  '    var control = target.closest("[data-more-control]");',
  "    if (!control) return;",
  '    var wrap = control.closest("[data-more-wrap]");',
  "    if (!wrap) return;",
  '    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;',
  '    var kind = wrap.getAttribute("data-more-kind") || "";',
  "    event.preventDefault();",
  "    if (moreBusy) return;",
  "    var url = moreUrl(control, kind);",
  "    if (!url) {",
  "      wrap.hidden = true;",
  "      return;",
  "    }",
  '    if (typeof fetch !== "function") {',
  "      setMoreError(wrap, CONFIG.loadFailed);",
  "      return;",
  "    }",
  '    var original = control.getAttribute("data-label") || control.textContent;',
  '    control.setAttribute("data-label", original);',
  "    moreBusy = true;",
  '    control.setAttribute("aria-disabled", "true");',
  '    if (control.tagName === "BUTTON") control.disabled = true;',
  "    control.textContent = CONFIG.loading;",
  '    setMoreError(wrap, "");',
  "    var controller = null;",
  "    var timer = null;",
  '    if (typeof AbortController === "function") {',
  "      controller = new AbortController();",
  "      timer = setTimeout(function () { if (controller) controller.abort(); }, MORE_TIMEOUT_MS);",
  "    }",
  "    function done() {",
  "      if (timer) { clearTimeout(timer); timer = null; }",
  "      moreBusy = false;",
  '      control.removeAttribute("aria-disabled");',
  '      if (control.tagName === "BUTTON") control.disabled = false;',
  "      control.textContent = original;",
  "    }",
  '    var options = { method: "GET", headers: { "accept": "text/html" }, credentials: "same-origin" };',
  "    if (controller) options.signal = controller.signal;",
  "    fetch(url, options).then(function (response) {",
  '      if (!response.ok) throw new Error("http " + response.status);',
  '      var next = response.headers.get("X-FB-Next-Cursor") || "";',
  "      return response.text().then(function (text) {",
  "        return { text: text, next: next };",
  "      });",
  "    }).then(function (result) {",
  '      var text = result.text || "";',
  '      if (text.indexOf("<!DOCTYPE") !== -1 || text.indexOf("<html") !== -1) throw new Error("unexpected document");',
  "      appendMore(kind, text);",
  "      done();",
  "      if (result.next) {",
  '        if (kind === "comments") {',
  '          control.setAttribute("data-cursor", result.next);',
  "        } else {",
  '          var nextUrl = new URL(control.getAttribute("href") || "/", window.location.origin);',
  '          nextUrl.searchParams.set("cursor", result.next);',
  '          control.setAttribute("href", nextUrl.pathname + nextUrl.search + nextUrl.hash);',
  "        }",
  '        setMoreError(wrap, "");',
  "        return;",
  "      }",
  "      wrap.hidden = true;",
  "    }).catch(function () {",
  "      done();",
  "      setMoreError(wrap, CONFIG.loadFailed);",
  "    });",
  "  });",
  "})();",
].join("\n");

/**
 * 交互脚本（灯箱 + 长文折叠 + 渐进增强翻页）。
 * 页面含图片画廊、列表帖或翻页控件时由页面输出一次。
 */
export function renderInteractiveScript(lang) {
  const l = normalizeUiLang(lang);
  const conf = {
    expand: t(l, "common.expand"),
    collapse: t(l, "common.collapse"),
    counter: t(l, "lightbox.counter"),
    loading: t(l, "common.loading"),
    loadFailed: t(l, "common.loadFailed"),
  };
  const json = jsonForScript(conf);
  const body = BROWSER_BODY.split("__CONFIG__").join(json);
  return wrapScript(body);
}

/** 翻译浏览器脚本（使用 String.raw 保存原文；脚本内无模板字符串、无正则、无反斜杠转义）。 */
const TRANSLATE_BROWSER_BODY = String.raw`(function () {
  "use strict";
  var CONFIG = __CONFIG__;
  var select = document.querySelector("[data-translate-lang]");
  if (!select) return;
  var STORAGE_KEY = CONFIG.storageKey || "fbp_translate_to";
  var DEFAULT_LANG = CONFIG.defaultLang || "zh-CHS";
  var allowed = [];
  for (var i = 0; i < select.options.length; i += 1) allowed.push(select.options[i].value);
  if (!allowed.length && CONFIG.langs) allowed = CONFIG.langs.slice();
  function validLang(value) {
    var v = String(value || "");
    return allowed.indexOf(v) !== -1 ? v : DEFAULT_LANG;
  }
  function readStored() {
    try {
      return validLang(window.localStorage.getItem(STORAGE_KEY) || "");
    } catch (e) {
      return DEFAULT_LANG;
    }
  }
  function storeLang(value) {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch (e) {}
  }
  var target = readStored();
  select.value = target;

  /* 相同 text + to 复用 Promise/结果；失败时从缓存删除以便重试。 */
  var cache = {};

  function translate(text, to) {
    var key = to + "|" + text;
    if (Object.prototype.hasOwnProperty.call(cache, key)) return cache[key];
    if (typeof fetch !== "function") return Promise.reject(new Error("no fetch"));
    var controller = null;
    var timer = null;
    if (typeof AbortController === "function") {
      controller = new AbortController();
      timer = setTimeout(function () {
        if (controller) controller.abort();
      }, 20000);
    }
    var options = {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ text: text, to: to, from: "auto" })
    };
    if (controller) options.signal = controller.signal;
    var promise = fetch(CONFIG.endpoint || "/api/translate", options)
      .then(function (response) {
        return response.json().then(function (body) {
          if (!response.ok || !body || body.ok !== true || !body.data || typeof body.data.translation !== "string") {
            throw new Error("translate failed");
          }
          return body.data;
        });
      })
      .then(function (data) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        return data;
      })
      .catch(function (err) {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        delete cache[key];
        throw err;
      });
    cache[key] = promise;
    return promise;
  }

  function sourceText(el) {
    return el ? String(el.textContent || "").trim() : "";
  }

  /* 简单 CJK 比例判断：非空白字符中汉字 >= 50% 视为“明显以中文为主”。 */
  function looksChinese(text) {
    var total = 0;
    var cjk = 0;
    for (var i = 0; i < text.length; i += 1) {
      var ch = text.charAt(i);
      if (!ch.trim()) continue;
      total += 1;
      var code = text.charCodeAt(i);
      if (code >= 0x4e00 && code <= 0x9fff) cjk += 1;
    }
    return total > 0 && cjk / total >= 0.5;
  }

  function panelParts(panel) {
    return {
      text: panel.querySelector("[data-tr-text]"),
      status: panel.querySelector("[data-tr-status]"),
      note: panel.querySelector("[data-tr-note]"),
      error: panel.querySelector("[data-tr-error]"),
      errorText: panel.querySelector("[data-tr-error-text]"),
      toggle: panel.querySelector("[data-tr-toggle]"),
      retry: panel.querySelector("[data-tr-retry]"),
      manual: panel.querySelector("[data-tr-translate]")
    };
  }

  function hideAll(parts) {
    if (parts.text) parts.text.hidden = true;
    if (parts.status) parts.status.hidden = true;
    if (parts.note) parts.note.hidden = true;
    if (parts.error) parts.error.hidden = true;
    if (parts.toggle) parts.toggle.hidden = true;
    if (parts.manual) parts.manual.hidden = true;
  }

  /* ---------- 自动翻译：主帖与引用/转发帖 ---------- */
  var autos = [];
  var autoKinds = ["post", "shared"];
  for (var k = 0; k < autoKinds.length; k += 1) {
    var kind = autoKinds[k];
    var sourceEl = document.querySelector('[data-translate-source="' + kind + '"]');
    var panelEl = document.querySelector('[data-tr-panel][data-tr-auto="' + kind + '"]');
    if (sourceEl && panelEl) {
      autos.push({
        kind: kind,
        sourceEl: sourceEl,
        panelEl: panelEl,
        parts: panelParts(panelEl),
        text: sourceText(sourceEl),
        state: "idle",
        seq: 0,
        target: "",
        translation: "",
        same: false,
        visible: true
      });
    }
  }

  function autoByPanel(panel) {
    for (var i = 0; i < autos.length; i += 1) {
      if (autos[i].panelEl === panel) return autos[i];
    }
    return null;
  }

  function setAutoLoading(s) {
    var p = s.parts;
    s.panelEl.hidden = false;
    hideAll(p);
    if (p.status) {
      p.status.hidden = false;
      p.status.textContent = CONFIG.loading;
    }
  }

  function setAutoSkipped(s) {
    var p = s.parts;
    s.state = "skipped";
    s.panelEl.hidden = false;
    hideAll(p);
    if (p.status) {
      p.status.hidden = false;
      p.status.textContent = CONFIG.skipped;
    }
    if (p.manual) {
      p.manual.hidden = false;
      p.manual.textContent = CONFIG.translate;
    }
  }

  function setAutoDone(s, data) {
    var p = s.parts;
    var tr = typeof data.translation === "string" ? data.translation : "";
    s.state = "done";
    s.translation = tr;
    s.same = data.same === true;
    s.visible = true;
    s.panelEl.hidden = false;
    hideAll(p);
    if (tr) {
      if (p.text) {
        p.text.textContent = tr;
        p.text.hidden = false;
      }
      if (p.toggle) {
        p.toggle.hidden = false;
        p.toggle.textContent = CONFIG.hide;
      }
    }
    if (p.note && s.same) {
      p.note.hidden = false;
      p.note.textContent = CONFIG.same;
    }
  }

  function setAutoError(s) {
    var p = s.parts;
    s.state = "error";
    s.panelEl.hidden = false;
    hideAll(p);
    if (p.error) {
      p.error.hidden = false;
      if (p.errorText) p.errorText.textContent = CONFIG.failed;
    }
  }

  function requestAuto(s, force) {
    if (!s.text) {
      s.panelEl.hidden = true;
      return;
    }
    var to = target;
    if (!force && to === "zh-CHS" && looksChinese(s.text)) {
      s.target = to;
      s.seq += 1;
      setAutoSkipped(s);
      return;
    }
    s.state = "loading";
    s.target = to;
    s.seq += 1;
    var seq = s.seq;
    setAutoLoading(s);
    translate(s.text, to)
      .then(function (data) {
        if (seq !== s.seq || target !== to) return;
        setAutoDone(s, data);
      })
      .catch(function () {
        if (seq !== s.seq || target !== to) return;
        setAutoError(s);
      });
  }

  function toggleAuto(s) {
    if (s.state !== "done" || !s.translation) return;
    s.visible = !s.visible;
    if (s.parts.text) s.parts.text.hidden = !s.visible;
    if (s.parts.toggle) s.parts.toggle.textContent = s.visible ? CONFIG.hide : CONFIG.show;
  }

  /* ---------- 评论按需翻译（不自动请求） ---------- */
  var comments = [];

  function commentStateFor(root) {
    for (var i = 0; i < comments.length; i += 1) {
      if (comments[i].root === root) return comments[i];
    }
    var btn = root.querySelector("[data-translate-comment]");
    var panel = root.querySelector("[data-tr-panel]");
    var article = root.closest ? root.closest(".comment") : null;
    var src = article ? article.querySelector('[data-translate-source="comment"]') : null;
    if (!btn || !panel || !src) return null;
    var cs = {
      root: root,
      btn: btn,
      panel: panel,
      parts: panelParts(panel),
      text: sourceText(src),
      state: "idle",
      seq: 0,
      target: "",
      translation: "",
      same: false
    };
    comments.push(cs);
    return cs;
  }

  function setCommentLoading(cs, open) {
    var p = cs.parts;
    cs.panel.hidden = !open;
    cs.btn.disabled = true;
    cs.btn.textContent = CONFIG.loading;
    cs.btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      hideAll(p);
      if (p.status) {
        p.status.hidden = false;
        p.status.textContent = CONFIG.loading;
      }
    }
  }

  function requestComment(cs, options) {
    if (!cs.text) return;
    var reopen = !options || options.reopen !== false;
    var open = reopen ? true : !cs.panel.hidden;
    var to = target;
    cs.state = "loading";
    cs.target = to;
    cs.seq += 1;
    var seq = cs.seq;
    setCommentLoading(cs, open);
    translate(cs.text, to)
      .then(function (data) {
        if (seq !== cs.seq || target !== to) return;
        var tr = typeof data.translation === "string" ? data.translation : "";
        var p = cs.parts;
        cs.state = "done";
        cs.translation = tr;
        cs.same = data.same === true;
        cs.btn.disabled = false;
        if (open) {
          cs.panel.hidden = false;
          hideAll(p);
          if (p.text) {
            p.text.textContent = tr;
            p.text.hidden = !tr;
          }
          if (p.note && cs.same) {
            p.note.hidden = false;
            p.note.textContent = CONFIG.same;
          }
          cs.btn.textContent = CONFIG.hide;
          cs.btn.setAttribute("aria-expanded", "true");
        } else {
          cs.panel.hidden = true;
          hideAll(p);
          if (p.text) {
            p.text.textContent = tr;
            p.text.hidden = !tr;
          }
          if (p.note && cs.same) {
            p.note.hidden = false;
            p.note.textContent = CONFIG.same;
          }
          cs.btn.textContent = CONFIG.show;
          cs.btn.setAttribute("aria-expanded", "false");
        }
      })
      .catch(function () {
        if (seq !== cs.seq || target !== to) return;
        var p = cs.parts;
        cs.state = "error";
        cs.btn.disabled = false;
        cs.btn.textContent = CONFIG.translate;
        cs.btn.setAttribute("aria-expanded", "false");
        cs.panel.hidden = false;
        hideAll(p);
        if (p.error) {
          p.error.hidden = false;
          if (p.errorText) p.errorText.textContent = CONFIG.failed;
        }
      });
  }

  function onCommentButton(btn) {
    var root = btn.closest ? btn.closest("[data-tr-comment]") : null;
    if (!root) return;
    var cs = commentStateFor(root);
    if (!cs) return;
    if (cs.state === "done") {
      var open = cs.panel.hidden;
      cs.panel.hidden = !open;
      btn.textContent = open ? CONFIG.hide : CONFIG.show;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      return;
    }
    if (cs.state === "loading") return;
    requestComment(cs, { reopen: true });
  }

  function retranslateComments() {
    for (var i = 0; i < comments.length; i += 1) {
      var cs = comments[i];
      if (cs.state === "done" || cs.state === "loading") {
        requestComment(cs, { reopen: false });
      }
    }
  }

  document.addEventListener("click", function (event) {
    var el = event.target;
    if (!el || !el.closest) return;
    var commentBtn = el.closest("[data-translate-comment]");
    if (commentBtn) {
      event.preventDefault();
      onCommentButton(commentBtn);
      return;
    }
    var toggleBtn = el.closest("[data-tr-toggle]");
    if (toggleBtn) {
      var tpanel = toggleBtn.closest("[data-tr-panel]");
      var ts = autoByPanel(tpanel);
      if (ts) {
        event.preventDefault();
        toggleAuto(ts);
      }
      return;
    }
    var retryBtn = el.closest("[data-tr-retry]");
    if (retryBtn) {
      var rpanel = retryBtn.closest("[data-tr-panel]");
      var rs = autoByPanel(rpanel);
      if (rs) {
        event.preventDefault();
        requestAuto(rs, true);
        return;
      }
      var croot = retryBtn.closest("[data-tr-comment]");
      if (croot) {
        var cs = commentStateFor(croot);
        if (cs) {
          event.preventDefault();
          requestComment(cs, { reopen: true });
        }
      }
      return;
    }
    var manualBtn = el.closest("[data-tr-translate]");
    if (manualBtn) {
      var mpanel = manualBtn.closest("[data-tr-panel]");
      var ms = autoByPanel(mpanel);
      if (ms) {
        event.preventDefault();
        requestAuto(ms, true);
      }
      return;
    }
  });

  select.addEventListener("change", function () {
    var next = validLang(select.value);
    select.value = next;
    if (next === target) return;
    target = next;
    storeLang(target);
    for (var i = 0; i < autos.length; i += 1) requestAuto(autos[i], false);
    retranslateComments();
  });

  for (var a = 0; a < autos.length; a += 1) requestAuto(autos[a], false);
})();`;

/**
 * 帖子页翻译脚本（搜狗）：主帖/引用帖自动翻译、目标语言选择与 localStorage 持久化、
 * 显示/隐藏与失败重试、评论按需翻译、同 text+to 的 Promise 缓存、中文原文自动跳过（目标 zh-CHS）。
 */
export function renderTranslateScript(lang) {
  const l = normalizeUiLang(lang);
  const conf = {
    endpoint: "/api/translate",
    storageKey: "fbp_translate_to",
    defaultLang: "zh-CHS",
    langs: TRANSLATE_LANGS.map(function (item) { return item.code; }),
    loading: t(l, "translate.loading"),
    failed: t(l, "translate.failed"),
    skipped: t(l, "translate.skipped"),
    same: t(l, "translate.same"),
    hide: t(l, "translate.hide"),
    show: t(l, "translate.show"),
    translate: t(l, "translate.button"),
  };
  const json = jsonForScript(conf);
  const body = TRANSLATE_BROWSER_BODY.split("__CONFIG__").join(json);
  return wrapScript(body);
}
