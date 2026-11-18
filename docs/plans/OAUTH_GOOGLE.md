# 第三方登录（OAuth / Google）配置指南

> 本指南让 `/login` 的「使用 Google 登录」按钮真正可用。
> 单一事实来源 = `lib/oauth.js`（login.js + /api/auth 共用）；本文件是其 `oauthSetup()` 文案的人类可读版。
> 冲突时以 `lib/oauth.js` 为准。

## 一、原理（你只需看懂这三点）

1. **真正路径**：`pages/login.js` 的 `handleOAuth` → `supabase.auth.signInWithOAuth({ provider, redirectTo })`
   → 跳转 provider 授权页 → 回跳 `/auth/callback` → `supabase.getSession()` 换 session → 进 `/dashboard`。
   （`pages/api/auth.js` 的 oauth action 是契约守卫用的【休眠代理】，客户端不经过它。）
2. **默认不启用**：`NEXT_PUBLIC_OAUTH_PROVIDERS` 缺省 = 不渲染任何第三方按钮（优雅降级）。
   启用必须同时满足：① 在 Supabase 配好该 provider 的 client 凭证；② 设 `NEXT_PUBLIC_OAUTH_PROVIDERS`。
3. **跳转 URI 必须完全一致**：Supabase/Google 后台填的 Redirect URI = 站点根 + `/auth/callback`
   （由 `lib/oauth.js` 的 `oauthRedirectUri()` 生成：有 `NEXT_PUBLIC_SITE_URL` 用绝对路径，否则 `/auth/callback`）。
   不一致则回跳被 provider 拒绝。

## 二、启用 Google（5 步）

1. **Google Cloud Console**：建一个 **OAuth 2.0 客户端（Web 应用）**，拿到 `Client ID` 与 `Client Secret`。
   - Authorized redirect URIs 先填 `https://<你的站点>/auth/callback`（与第 3 步一致）。
2. **Supabase Dashboard → Authentication → Providers → Google**：粘贴 `Client ID` / `Client Secret`，保存并**启用**。
   - 在 `Redirect URLs` 里加 `https://<你的站点>/auth/callback`。
3. **设跳转 URI**：把站点根写进 `.env.local` 的 `NEXT_PUBLIC_SITE_URL=https://<你的站点>`，
   则回跳目标自动为 `https://<你的站点>/auth/callback`（与上面填的一致）。
4. **启用按钮**：在 `.env.local`（与 CI 密钥）设 `NEXT_PUBLIC_OAUTH_PROVIDERS=google`
   （多 provider 用逗号：`google,github,apple`；只接受 `lib/oauth.js` 的受支持集，其余自动过滤）。
5. **重新构建 / 部署**：`next dev` 下登录页即出现「使用 Google 登录」按钮；未配则不渲染（终端用户看不到）。

> 其它 provider（GitHub / Apple / X）同样：先在 Supabase 配好各自凭证，再把名字加进 `NEXT_PUBLIC_OAUTH_PROVIDERS`。

## 三、本地开发提示

- 跑 `next dev` 且**未启用** OAuth 时，登录页底部会出现一条 dev 引导（虚线框），
  提示「设 NEXT_PUBLIC_OAUTH_PROVIDERS=google …」。生产构建（`NODE_ENV=production`）不渲染该提示，面向终端用户保持干净。

## 四、排错

| 现象 | 原因 / 处理 |
|---|---|
| 登录页无第三方按钮 | `NEXT_PUBLIC_OAUTH_PROVIDERS` 未设或只填了不受支持的 provider → 见第 4 步 |
| 点按钮后回跳报错 / 卡在 callback | Redirect URI 不一致 → 核对 `NEXT_PUBLIC_SITE_URL` + Supabase/Google 后台填的地址 |
| 回跳 404 | 站点根 / 路径写错，或 `pages/auth/callback.js` 未部署 → 核对 `NEXT_PUBLIC_SITE_URL` |
| 按钮出现但登录失败 | Supabase 里该 provider 未「启用」或 Client ID/Secret 有误 → 回第 2 步 |

## 五、相关文件

- `lib/oauth.js` — 单一事实来源（provider 集 / 显示名 / 图标 / 解析 / 跳转 URI / 配置引导）。
- `pages/login.js` — 渲染按钮 + `handleOAuth` + dev 引导。
- `pages/api/auth.js` — oauth action（休眠代理，契约一致）。
- `pages/auth/callback.js` — OAuth 回跳换 session。
- `tests/oauth.test.mjs` — 纯函数契约测试。
