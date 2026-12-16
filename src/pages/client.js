/**
 * src/pages/client.js
 * 页面内联脚本（无外链、无框架）：
 *   - 灯箱：点击 [data-lightbox] 打开，按 [data-gallery] 分组，支持前后切换 / Esc / 方向键 / 点击遮罩关闭
 *   - 长文折叠：列表卡里 [data-collapsible] 超过阈值才折叠；无 JS 时全文直接展示
 * 内联脚本不使用模板字符串与正则，避免引号/反斜杠被模板字符串吞掉。
 */

import { normalizeUiLang, t } from "./i18n.js";

/** 安全嵌入 <script> 的 JSON：转义 < 防止 </script> 提前闭合。 */
function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/** 把内联脚本包进 <script> 标签。 */
function wrapScript(body) {
  return "<script>\n" + body + "\n</script>";
}

const BROWSER_BODY = "(function () {\n  \"use strict\";\n  var CONFIG = __CONFIG__;\n  var lightbox = document.getElementById(\"lightbox\");\n  var lbImg = lightbox ? lightbox.querySelector(\".lb-img\") : null;\n  var lbCounter = lightbox ? lightbox.querySelector(\".lb-counter\") : null;\n  var lbPrev = lightbox ? lightbox.querySelector(\"[data-lb-prev]\") : null;\n  var lbNext = lightbox ? lightbox.querySelector(\"[data-lb-next]\") : null;\n  var items = [];\n  var index = 0;\n  var lastFocus = null;\n\n  function toArray(list) {\n    return Array.prototype.slice.call(list);\n  }\n\n  function collect(link) {\n    var group = link.closest ? link.closest(\"[data-gallery]\") : null;\n    var root = group || document;\n    return toArray(root.querySelectorAll(\"a[data-lightbox]\"));\n  }\n\n  function update() {\n    if (!items.length) return;\n    var link = items[index];\n    var full = link.getAttribute(\"data-full\") || link.getAttribute(\"href\") || \"\";\n    var alt = link.getAttribute(\"data-alt\") || \"\";\n    if (lbImg) {\n      lbImg.setAttribute(\"src\", full);\n      lbImg.setAttribute(\"alt\", alt);\n    }\n    if (lbCounter) {\n      lbCounter.textContent = CONFIG.counter.replace(\"{index}\", String(index + 1)).replace(\"{total}\", String(items.length));\n    }\n    var single = items.length < 2;\n    if (lbPrev) lbPrev.hidden = single;\n    if (lbNext) lbNext.hidden = single;\n  }\n\n  function open(link) {\n    if (!lightbox) return;\n    items = collect(link);\n    index = items.indexOf(link);\n    if (index < 0) index = 0;\n    lastFocus = link;\n    update();\n    lightbox.hidden = false;\n    document.body.classList.add(\"lb-open\");\n    var closeBtn = lightbox.querySelector(\"[data-lb-close]\");\n    if (closeBtn) closeBtn.focus();\n  }\n\n  function close() {\n    if (!lightbox || lightbox.hidden) return;\n    lightbox.hidden = true;\n    document.body.classList.remove(\"lb-open\");\n    if (lbImg) lbImg.removeAttribute(\"src\");\n    if (lastFocus && lastFocus.focus) lastFocus.focus();\n    lastFocus = null;\n  }\n\n  function step(delta) {\n    if (!items.length) return;\n    index = (index + delta + items.length) % items.length;\n    update();\n  }\n\n  document.addEventListener(\"click\", function (event) {\n    var target = event.target;\n    if (!target || !target.closest) return;\n    var link = target.closest(\"a[data-lightbox]\");\n    if (link) {\n      event.preventDefault();\n      open(link);\n      return;\n    }\n    if (!lightbox || lightbox.hidden) return;\n    if (target.closest(\"[data-lb-close]\") || target === lightbox) {\n      close();\n      return;\n    }\n    if (target.closest(\"[data-lb-prev]\")) {\n      step(-1);\n      return;\n    }\n    if (target.closest(\"[data-lb-next]\")) {\n      step(1);\n      return;\n    }\n  });\n\n  document.addEventListener(\"keydown\", function (event) {\n    if (!lightbox || lightbox.hidden) return;\n    if (event.key === \"Escape\") {\n      close();\n    } else if (event.key === \"ArrowLeft\") {\n      event.preventDefault();\n      step(-1);\n    } else if (event.key === \"ArrowRight\") {\n      event.preventDefault();\n      step(1);\n    }\n  });\n\n  var collapsibles = toArray(document.querySelectorAll(\"[data-collapsible]\"));\n  for (var i = 0; i < collapsibles.length; i += 1) {\n    var el = collapsibles[i];\n    var wrap = el.parentNode;\n    var btn = wrap ? wrap.querySelector(\"[data-text-toggle]\") : null;\n    if (!btn) continue;\n    if (el.scrollHeight > 360) {\n      el.classList.add(\"is-collapsed\");\n      btn.hidden = false;\n      btn.textContent = CONFIG.expand;\n      btn.setAttribute(\"aria-expanded\", \"false\");\n    }\n  }\n\n  document.addEventListener(\"click\", function (event) {\n    var target = event.target;\n    if (!target || !target.closest) return;\n    var btn = target.closest(\"[data-text-toggle]\");\n    if (!btn) return;\n    var wrap = btn.parentNode;\n    var el = wrap ? wrap.querySelector(\"[data-collapsible]\") : null;\n    if (!el) return;\n    var collapsed = el.classList.toggle(\"is-collapsed\");\n    btn.textContent = collapsed ? CONFIG.expand : CONFIG.collapse;\n    btn.setAttribute(\"aria-expanded\", collapsed ? \"false\" : \"true\");\n  });\n})();";

/**
 * 交互脚本（灯箱 + 长文折叠）。
 * 页面含图片画廊或列表帖时由 layout 输出一次。
 */
export function renderInteractiveScript(lang) {
  const l = normalizeUiLang(lang);
  const conf = {
    expand: t(l, "common.expand"),
    collapse: t(l, "common.collapse"),
    counter: t(l, "lightbox.counter"),
  };
  const json = jsonForScript(conf);
  const body = BROWSER_BODY.split("__CONFIG__").join(json);
  return wrapScript(body);
}

