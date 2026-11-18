// tests/oauth.test.mjs
// 守护 lib/oauth.js —— 第三方登录（OAuth）单一事实来源的纯函数契约。
//
// 架构背景：客户端 pages/login.js 与 pages/api/auth.js 的 oauth action 共用本模块，
// 消除了历史上"login.js 默认空、auth.js 默认 google,github,apple"的不一致。本测试锁定：
//   - provider 解析：逗号分隔、大小写无关、去重、过滤不受支持的、缺省=不启用（[]）。
//   - 启用判定 / 单 provider 允许判定。
//   - 跳转 URI：无 SITE_URL → 相对；有 → 绝对且剥尾部斜杠（须与 Supabase/Google 后台一致）。
//   - 配置引导 oauthSetup 的结构 + redirectUri 随 env 同步。
// 全部为无网络纯函数，env 可注入，确定性可测。
import test from "node:test";
import assert from "node:assert/strict";

const {
  SUPPORTED_OAUTH_PROVIDERS,
  OAUTH_PROVIDER_NAMES,
  resolveOAuthProviders,
  isOAuthEnabled,
  isProviderAllowed,
  oauthRedirectUri,
  oauthSetup,
} = await import("../lib/oauth.js");

// ——— resolveOAuthProviders ———
test("oauth: 缺省/空 → 不启用（[]，优雅降级，UI 不渲染按钮）", () => {
  assert.deepEqual(resolveOAuthProviders({}), []);
  assert.deepEqual(resolveOAuthProviders({ NEXT_PUBLIC_OAUTH_PROVIDERS: "" }), []);
  assert.deepEqual(resolveOAuthProviders({ NEXT_PUBLIC_OAUTH_PROVIDERS: "   , , " }), []);
});

test("oauth: 逗号分隔 + 大小写无关 + 顺序保留", () => {
  const out = resolveOAuthProviders({ NEXT_PUBLIC_OAUTH_PROVIDERS: "Google,GITHUB,Apple" });
  assert.deepEqual(out, ["google", "github", "apple"]);
});

test("oauth: 过滤不受支持的 provider + 跳过空项 + 去重", () => {
  const out = resolveOAuthProviders({ NEXT_PUBLIC_OAUTH_PROVIDERS: "google,bad,x_twitter,apple,google," });
  // bad 不在支持集 → 丢弃；x_twitter 非 twitter → 丢弃；重复 google 去重；末尾空项丢弃
  assert.deepEqual(out, ["google", "apple"]);
});

test("oauth: 受支持集含 google/github/apple/twitter，且各有显示名 + icon", () => {
  for (const p of ["google", "github", "apple", "twitter"]) {
    assert.ok(SUPPORTED_OAUTH_PROVIDERS.includes(p));
    const n = OAUTH_PROVIDER_NAMES[p];
    assert.ok(n && n.zh && n.en && n.icon, `${p} 缺显示名/icon`);
  }
});

// ——— isOAuthEnabled ———
test("oauth: isOAuthEnabled 随解析结果", () => {
  assert.equal(isOAuthEnabled({}), false);
  assert.equal(isOAuthEnabled({ NEXT_PUBLIC_OAUTH_PROVIDERS: "google" }), true);
  assert.equal(isOAuthEnabled({ NEXT_PUBLIC_OAUTH_PROVIDERS: "onlybad" }), false);
});

// ——— isProviderAllowed ———
test("oauth: isProviderAllowed = 受支持 ∩ 已启用", () => {
  const env = { NEXT_PUBLIC_OAUTH_PROVIDERS: "google,apple" };
  assert.equal(isProviderAllowed("google", env), true);
  assert.equal(isProviderAllowed("APPLE", env), true); // 大小写无关
  assert.equal(isProviderAllowed("github", env), false); // 受支持但未启用
  assert.equal(isProviderAllowed("weird", env), false); // 不受支持
  assert.equal(isProviderAllowed("", env), false); // 空串
  assert.equal(isProviderAllowed(undefined, env), false); // undefined 不崩
});

// ——— oauthRedirectUri ———
test("oauth: 无 SITE_URL → 相对 /auth/callback", () => {
  assert.equal(oauthRedirectUri({}), "/auth/callback");
});

test("oauth: 有 SITE_URL → 绝对 + 剥尾部斜杠", () => {
  assert.equal(oauthRedirectUri({ NEXT_PUBLIC_SITE_URL: "https://weacond.com" }), "https://weacond.com/auth/callback");
  assert.equal(oauthRedirectUri({ NEXT_PUBLIC_SITE_URL: "https://weacond.com/" }), "https://weacond.com/auth/callback");
  assert.equal(oauthRedirectUri({ NEXT_PUBLIC_SITE_URL: "https://weacond.com///" }), "https://weacond.com/auth/callback");
});

// ——— oauthSetup（配置引导单一文案源）———
test("oauth: oauthSetup 结构完整 + redirectUri 随 env 同步 + 步骤双语非空", () => {
  const s = oauthSetup({ NEXT_PUBLIC_SITE_URL: "https://weacond.com", NEXT_PUBLIC_OAUTH_PROVIDERS: "google" });
  assert.equal(s.redirectUri, "https://weacond.com/auth/callback");
  assert.equal(s.envVar, "NEXT_PUBLIC_OAUTH_PROVIDERS");
  assert.equal(s.enabled, true);
  assert.deepEqual(s.providers, ["google"]);
  assert.ok(Array.isArray(s.steps) && s.steps.length >= 4, "steps 应至少 4 步");
  for (const st of s.steps) {
    assert.ok(st.zh && st.en, "每步须含中英双语");
  }
  // 未启用时 enabled=false、providers=[]
  const off = oauthSetup({});
  assert.equal(off.enabled, false);
  assert.deepEqual(off.providers, []);
  assert.equal(off.redirectUri, "/auth/callback");
});
