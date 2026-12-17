# 搜狗网页翻译接口逆向记录（2026-12-17）

目标页面：<https://fanyi.sogou.com/text?keyword=&transfrom=auto&transto=zh-CHS&model=general>
默认目标语言：**简体中文（zh-CHS）**。网页没有公开的免鉴权 API；Worker 通过复现网页自身的两步请求来获取译文，不依赖浏览器自动化。

## 1. 两步调用

### 第一步：GET 翻译页面

```http
GET https://fanyi.sogou.com/text?keyword=&transfrom=auto&transto=zh-CHS&model=general
```

必须带浏览器的 `User-Agent`、`Accept`、`Accept-Language` 等头。页面响应里可提取：

- `Set-Cookie`：约 4 个 Cookie（如 `SUV`、`SUID` 等）——**必须带回第二步**，否则接口返回 `errorCode: "s10"`。
- `window.__INITIAL_STATE__` 中的 `"secretCode":109984457`（数字常量；当前不变，但按页面实时读取更稳）。
- 同状态的 `"uuid":"<UUID>"`（每次页面加载不同）。

### 第二步：POST 翻译结果接口

```http
POST https://fanyi.sogou.com/api/transpc/text/result
Content-Type: application/json;charset=UTF-8
Origin: https://fanyi.sogou.com
Referer: https://fanyi.sogou.com/text?keyword=&transfrom=auto&transto=zh-CHS&model=general
Cookie: <第一步的 Cookie>
User-Agent: <浏览器 UA>
```

请求体（JSON）：

```json
{
  "from": "auto",
  "to": "zh-CHS",
  "text": "Hello world, this is a test for translation.",
  "client": "pc",
  "fr": "browser_pc",
  "needQc": 1,
  "s": "38fc04cf79af5133e9ab6c2936e93cff",
  "uuid": "<页面 uuid>",
  "exchange": false
}
```

签名：

```
s = md5( from + to + text + secretCode )   // UTF-8，32 位小写十六进制
```

实测样例：`md5("auto" + "zh-CHS" + "Hello world, this is a test for translation." + "109984457")` = `38fc04cf79af5133e9ab6c2936e93cff`，与浏览器捕获完全一致。

Web 端代码位于 `app.11b2e2c5.js`：

```js
k = W().cal("".concat(g).concat(h).concat(m).concat(C));
// g=from, h=to, m=text, C=secretCode; W().cal() 为 MD5 hex
```

## 2. 成功响应

```json
{
  "status": 0,
  "info": "success",
  "data": {
    "translate": {
      "errorCode": "0",
      "from": "en",
      "to": "zh-CHS",
      "dit": "你好世界，这是一次翻译测试。",
      "orig_text": "Hello world, this is a test for translation.",
      "text": "Hello world, this is a test for translation."
    },
    "detect": { "detect": "en", "language": "英语" }
  }
}
```

- 译文：`data.translate.dit`
- 源语言：`data.translate.from`（或 `data.detect.detect`）
- 目标语言：`data.translate.to`
- 失败时 `data.translate.errorCode` 非 `"0"`；没有 Cookie 时实测返回 `errorCode: "s10"`（HTTP 仍为 200）。
- 接口有反爬/限流风险；错误码不是稳定公开契约。

## 3. 语言支持（实测）

| 目标 | 代码 | 结果 |
|---|---|---|
| 简体中文（默认） | `zh-CHS` | ✅ 英→中、中→英等 |
| English | `en` | ✅ |
| 日本語 | `ja` | ✅ |
| 한국어 | `ko` | ✅ |
| Français / Deutsch / Русский / Español | `fr` / `de` / `ru` / `es` | ✅ |
| 繁體中文 | `zh-CHT` | ❌ 实测返回原文（不转换），Worker 不提供 |

源语言使用 `auto`，由接口检测。英文源翻译为 `zh-CHT` 也未转换；简体↔繁体需要其他方案。

## 4. 长文本与分块

- Sogou 的网页 API 对长文本有上限；Worker 采用 `CHUNK_SIZE=1800` 字符保守分块：
  - 优先在段落（`\n\n`）、换行、句末标点（`。！？.!?;；`）、空格处切分；
  - 保存段间分隔符，逐块调用后按原顺序拼接；
  - 单次 API 文本上限约 5000 字符，Worker 对外限制 20000 字符（约 12 块）。
- 实测 909 字符英文整段可直接返回完整中文；2579 字符文本通过 2 块成功翻译。
- 返回译文会压缩空格/换行（自然语言翻译行为），不保证保留原文排版。

## 5. Worker 实现（src/translate.js）

- `translateText(ctx, text, {to, from})`：默认 `to=zh-CHS`，`from=auto`；
- 纯 JS MD5（Workers 没有 node:crypto，Web Crypto 不提供 MD5）；
- 页面会话（Cookie + secretCode + uuid）在 isolate 内缓存约 5 分钟；接口返回 `s10`/401/403 时强制刷新会话并重试一次；
- 译文以 SHA-256(from|to|text) 为 key 写入 Cache API（`https://fb-translate.internal/v1/<hash>`），TTL 24h；
- 错误映射：参数问题 400、搜狗限流 429、搜狗失败/页面结构变化 502；
- 不经过 `UPSTREAM_RELAY`（该中继针对 Facebook GET 设计）；不需要 `FB_COOKIE`。

## 6. 验证记录（2026-12-17）

- **签名核对**：用真实浏览器捕获的请求（text=`Hello world, this is a test for translation.`、secretCode=`109984457`）计算 MD5，得到 `38fc04cf79af5133e9ab6c2936e93cff`，与浏览器请求完全一致。
- **Worker 本地**：`POST /api/translate` 默认 zh-CHS、`to=en`、`GET ?to=ja` 均返回真实搜狗译文；无需 Facebook Cookie。
- **生产 Worker**（通过 `workers.dev` 备用域名）：`POST /api/translate` 默认简体中文返回“敏捷的棕色狐狸跳过了懒狗。”；`to=en`、非法目标返回 400，`/docs` 已显示翻译 API。
  - 说明：本次验证时自定义域名对当前代理出口（SG）返回 403“仅中国大陆用户开放”，因此用同一 Worker 的 `workers.dev` 地址完成验证；这是边缘地域限制，不是 Worker 代码行为。
- **真实 UI（本地 Worker + 无头 Chromium + 真实搜狗 + 真实帖子）**：
  - 帖子正文自动翻译为简体中文（越南语→中文），页面显示原文+译文，无 JS 错误；
  - 点击第一条评论“翻译”成功显示中文译文；
  - 切换目标语言为 English 后主帖重新翻译为英文，`localStorage.fbp_translate_to` 更新为 `en`。
- **合成测试**：`test/translate.test.mjs` 8 例（MD5/签名、默认语言、页面 Cookie+签名请求、分块、缓存、会话 s10 刷新、same）；`test/fbproxy.test.mjs` 翻译端点 2 例；UI 静态/浏览器 mock 测试由页面层验证。
- **部署**：Worker Version `c3011aa5-c86c-40ae-938b-4c32ce639b16`（2026-12-17 03:00 左右）。
- **生产 UI（无头 Chromium 访问 workers.dev 真实帖子页）**：默认目标 `zh-CHS` 下，主帖越南语自动翻译为简体中文；点击首条评论“翻译”按钮显示中文译文；无 JS 报错；目标语言下拉框正确渲染 8 个选项，默认选中 `zh-CHS`。
- **更新有效 FB Cookie 后复测**：`VERIFY_BASE=https://facebook-proxy.anxueshan2022.workers.dev npm run verify:live` 全部 PASS（health、翻译 POST 默认 zh-CHS、搜索第 2 页 + 片段、主页第 2 页、评论第 2 页 + 片段）。
- **Cookie 说明**：翻译接口与页面翻译 UI 不依赖 Facebook Cookie；帖子页本身的抓取/搜索/翻页仍需要有效的 `FB_COOKIE`，失效时需更新 secret。

## 7. 安全与合规

- 这是搜狗面向网页用户的非官方接口，没有 SLA；页面改版或加强风控会使其失效，届时需重新抓包更新 `src/translate.js`。
- Worker 只发送请求文本，不附带任何 Facebook Cookie；搜狗请求与 Facebook 会话隔离。
- 不要在公开 Worker 上做批量翻译或压力测试；翻译结果会缓存，正常阅读场景请求量很低。
