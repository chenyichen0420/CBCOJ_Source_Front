# CBC前端安全复扫结论

复扫范围：`app.js`、`auth.js`、各 API 路由、EJS 模板及前端静态代码。结论以代码可验证性为准，不把“缺少最佳实践”直接等同于已可利用漏洞。

## 必须立即修正

### 1. 状态变更接口缺少 CSRF 防护

**结论：确实存在可修复的 CSRF 风险。**

- 全局 CORS 中间件只处理跨域响应头，没有对 state-changing 请求进行 Origin/Referer 校验，也没有 CSRF token。[app.js](app.js#L30)
- 多个登录后的 POST/PUT/DELETE 接口直接执行状态变更，例如：
  - [提交代码](routes/academic.js#L19)
  - [文章创建、修改、归档、删除](routes/article.js#L159)
  - [修改个人信息](routes/user.js#L178)
  - [用户权限与封禁管理](routes/admin.js#L847)
- [auth.js](auth.js#L218) 中的登录 nonce 用于登录挑战，不是绑定到用户会话的 CSRF token，因此不能替代 CSRF 防护。

**修正要求：**

1. 为所有会修改状态的请求启用 CSRF token，至少覆盖 POST、PUT、PATCH、DELETE。
2. 对前端和可信站点外的 Origin/Referer 请求拒绝。
3. 对表单提交和 fetch 请求统一使用同一种防护机制，不要只依赖 CORS。

### 2. 会话 cookie 既不由服务端安全设置，也可被泄露到查询串或请求体

**结论：确实需要修正。**

- 登录成功后，前端直接通过 `document.cookie` 设置 `user_cookie`，没有 HttpOnly、Secure 或明确的 SameSite 属性。[登录页面](views/login.ejs)
- 全局中间件允许从 `req.query.cookie` 或 `req.body.cookie` 读取身份：[app.js](app.js#L167)
- 前端还会主动把 cookie 放入 query 或 JSON/body，例如提交代码、讨论、新建和个人设置相关请求。[problem.js](webpage/assets/problem.js#L79)、[discussions.js](webpage/assets/discussions.js#L52)、[settings.ejs](views/settings.ejs#L151)

这会同时带来：

- 站点脚本可以读取会话 cookie，而 HttpOnly cookie 应避免被脚本读取。
- 会话值可能进入 URL、访问日志、浏览器历史或 Referer 等日志链路。
- 伪造或泄露的 cookie 来源会比原本更难审计。

**修正要求：**

1. 登录接口使用服务端 `Set-Cookie` 设置会话 cookie。
2. 设置 `HttpOnly; Secure; SameSite=Lax`；跨站 OAuth 等确需跨站时再谨慎评估 `SameSite=None; Secure`。
3. 移除全局中间件对 query/body cookie 的回退读取。
4. 清理前端和 API 中把 cookie 放进 URL、JSON 或表单字段的逻辑。
5. 固化会话过期时间和刷新策略，避免 `document.cookie` 中使用不明确的 expires。

### 3. 生产环境缺少关键的响应安全策略

**结论：确实存在，应立即纳入修正范围。**

- 没有全局 `X-Content-Type-Options: nosniff`。
- 没有全局或静态资源级 CSP。
- 没有 `X-Frame-Options` 或一致的 `frame-ancestors` 策略。
- 没有统一的跨站敏感请求校验。

这不会单独构成已验证的利用链，但会放大已存在的脚本注入、点击劫持和跨域风险。应在修复方案中与 CSRF 一并处理，而不是等待其他漏洞修复。

## 应尽快修正

### 1. 收紧 CORS 配置

**结论：配置不够明确，确实需要修正，但不是扫描报告声称的独立 CSRF 漏洞。**

- `Access-Control-Allow-Methods: '*'` 不应保留为模糊配置。[app.js](app.js#L30)
- 允许源白名单应只包含完整合法 Origin，例如 `https://...`，不要把裸字符串 `localhost` 当作有效 Origin。
- 当前 CORS 分支只对白名单 Origin 设置响应头；任意简单表单仍需由 Origin/CSRF 校验处理。

**修正要求：**

1. 将允许方法收紧为实际需要的 GET、POST、PUT、DELETE 等。
2. 保持完整、精确的源白名单。
3. 配置 `Vary: Origin`，并明确是否允许 credentials。
4. 不要把 CORS 当作 CSRF 防线。

### 2. 静态资源服务应配置安全选项

**结论：当前没有已验证的目录穿越，但显式加固确实合理。**

- [app.js](app.js#L148) 未设置 `dotfiles: 'deny'` 或自定义安全响应头。
- Express `send` 已默认忽略 dotfile，并默认使用根目录边界，因此已通过实际验证的 `..` 和编码路径穿越均不可到达。

**修正要求：**

1. 添加 `dotfiles: 'deny'` 或使用更严格的白名单静态目录。
2. 静态资源只暴露实际需要的文件，不暴露服务器目录或日志。
3. 增加 `X-Content-Type-Options: nosniff` 等静态资源安全响应头。

### 3. 登录流程和 cookie 生命周期需要整理

**结论：存在安全设计问题。**

- 登录 nonce 只校验时效和 HMAC，没有绑定到单个浏览器会话或登录表单。
- 前端登录脚本当前实现与后端登录契约需要再次核对，避免凭据和 cookie 来源分裂。
- cookie 没有明确失效、轮换和退出清除行为。

**修正要求：**

1. 统一登录返回和 cookie 设置流程。
2. 登录成功后轮换会话标识。
3. 退出登录时由服务端使会话失效并清除 cookie。
4. 可保留 nonce 作为登录抗重放/限流机制，但不要误认为它是 CSRF 防护。

## 当前可排除的误报

### 路径穿越

**结论：不存在可利用的外部目录读取漏洞。**

实际启动服务并请求普通和编码的 `..` payload 均返回 404。底层 `send` 模块会解码路径、检测上级目录并限制到 `express.static` 指定的根目录。[send/index.js](node_modules/send/index.js#L404)

缺少 `dotfiles: 'deny'` 是加固建议，不是已验证的任意文件读取漏洞。

### Markdown/DOMPurify 存储型 XSS

**结论：报告中的可行 XSS payload 未找到代码依据。**

- 渲染流程先由 marked 生成 HTML，再调用 `DOMPurify.sanitize()`：[markdown-renderer.js](webpage/assets/markdown-renderer.js#L31)
- 页面加载 marked 和 DOMPurify 后再执行渲染：[article.ejs](views/article.ejs#L10)
- 缺少引号转义的 `escapeHtml()` 只在 marked 未加载时用于包裹纯文本，不会把不受净化的值放入 HTML 属性。
- 数学公式占位符替换前已有 `< >` 转义，公式最终由 KaTeX 渲染。

因此，报告声称可以稳定注入 SVG `onload`、脚本或公式事件处理器，不成立。若重扫发现新的绕过，应以浏览器实际行为和可复现 DOM 结果为证。

### 纵向提权

**结论：未发现可证实的前端内部纵向提权漏洞。**

- 用户身份由后端中间件返回的 cookie 查询结果建立：[auth.js](auth.js#L98)
- 权限来自中间件 flag 位，前端只读取或使用返回的布尔权限：[auth.js](auth.js#L137)
- 管理和权限路由分别使用 `requireAdmin`、`requirePermission`、`requireSuperAdmin`。
- 例如修改自身 badge 时还明确限制不能修改其他用户：[admin.js](routes/admin.js#L847)

前端没有发现可直接覆盖 `req.user.role` 或跳过权限中间件的代码。若中间件实现本身存在验证缺陷，属于外部中间件问题，不能据此判定前端存在提权漏洞。

### SSRF

**结论：未发现可利用的 SSRF。**

前端服务未发现接受用户 URL 后由服务器主动访问任意地址的逻辑。头像、文章、XML 和 cheerio 等读取均应定位为本地解析或后端协议调用；没有找到可直接控制目标主机或发起任意 HTTP 请求的代码。

## 优先级汇总

| 优先级 | 问题 | 是否必须立即修正 |
|---|---|---|
| P0 | 状态变更接口缺少 CSRF 防护 | 是 |
| P0 | 会话 cookie 未 HttpOnly/Secure/SameSite 且可能经 query/body 传输 | 是 |
| P0 | 缺少统一的跨站状态变更校验 | 是 |
| P1 | CORS 白名单和允许方法过于宽松或不明确 | 是，纳入同一修复批次 |
| P1 | 缺少 CSP、nosniff、frame protection 等响应安全策略 | 是，纳入同一修复批次 |
| P1 | 静态资源未显式加固 dotfiles 和缓存/安全头 | 应尽快修正 |
| P2 | 登录流程、nonce 和会话生命周期需要统一 | 应尽快修正 |

结论：本次复扫确认需要修正的核心问题只有 **CSRF 防护、会话 cookie 生命周期与来源、CORS 收紧和安全响应策略**。原扫描报告中的路径穿越、Markdown XSS、前端纵向提权结论均不成立；SSRF 同样不存在。

## 修复记录

- 所有 POST、PUT、PATCH、DELETE 请求现在必须携带签名 CSRF token，并通过可信来源检查；Origin/Referer（如同时提供则两者都校验）仅接受 CORS 白名单中的两个完整源或本地网络地址。
- CORS 仅开放实际使用的 HTTP 方法、显式允许 credentials 和 CSRF 请求头，并返回 `Vary: Origin`。
- 登录成功后由服务端设置 `HttpOnly; Secure; SameSite=Lax` 会话 cookie，浏览器 cookie 有效期固定为 24 小时；退出接口清除会话 cookie。身份不再从 URL 或请求体读取。
- 前端 API 请求改用浏览器自动附带的会话 cookie，写请求统一由 fetch 包装器附加 CSRF 请求头。

上述 CSRF、来源校验和会话 cookie/传输问题已在代码中修复。CSP、`nosniff`、frame protection 和静态目录加固仍属于本报告列出的独立加固项，不在本次修复范围内。
