// tests/emailRelayGuard.test.mjs — 公共邮件中继反滥用纵深防御（§0 安全加固）
//
// 背景：/api/send-digest 是公共订阅端点。未配 EMAIL_SEND_URL/TOKEN 时只回预览（安全）；
//   一旦配好 relay，它就成了「可向任意第三方邮箱发品牌邮件」的开放中继——攻击者换 IP 即可
//   绕过 per-IP 限流。故在 provider 配好前备好两层零摩擦防御（lib/emailRelayGuard.js）：
//     ① 蜜罐：人类永不填的隐藏字段，bot 常填 → 拦；
//     ② 每收件人冷却：同一 to 窗口内只发一次（防配额放大 + 反复发给同一受害者）。
//
// 覆盖：lib 纯逻辑（注入时钟确定性测冷却 / 蜜罐判定）+ 端点契约（蜜罐拦截 / 预览 / PII-free）。
// 环境隔离：清除 EMAIL_SEND_URL/TOKEN + DIGEST_RECIPIENT_COOLDOWN_MS 走无凭证降级路径。
import test from "node:test";
import assert from "node:assert/strict";
import { isHoneypot, makeRecipientCooldown, HONEYPOT_FIELD } from "../lib/emailRelayGuard.js";
import sendDigestHandler from "../pages/api/send-digest.js";

// ── ① 蜜罐检测（纯）─────────────────────────────────────────────────────────
test("honeypot: 缺失/空/纯空白字段 → 不触发（人类用户放行）", () => {
  assert.equal(isHoneypot({}), false, "无字段 → false");
  assert.equal(isHoneypot({ website: "" }), false, "空串 → false");
  assert.equal(isHoneypot({ website: "   " }), false, "纯空白 → false");
  assert.equal(isHoneypot({ to: "x@y.com" }), false, "只有其它字段 → false");
  assert.equal(isHoneypot(null), false, "null body → 不抛、false");
  assert.equal(isHoneypot(undefined), false, "undefined → false");
});

test("honeypot: 隐藏字段被填 → 触发（判定 bot）", () => {
  assert.equal(isHoneypot({ website: "http://spam.example" }), true, "填了 URL → true");
  assert.equal(isHoneypot({ website: "x" }), true, "任何非空 → true");
});

test("honeypot: 可配字段名 + 默认字段名一致", () => {
  assert.equal(HONEYPOT_FIELD, "website");
  assert.equal(isHoneypot({ botcheck: "x" }, "botcheck"), true, "自定义字段名生效");
  assert.equal(isHoneypot({ website: "x" }, "botcheck"), false, "未填自定义字段 → false");
});

// ── ② 每收件人冷却（注入时钟，确定性）──────────────────────────────────────
test("cooldown: 首次 ok；窗口内不 ok + retryAfterMs；过窗后恢复 ok", () => {
  let t = 1_000_000;
  const check = makeRecipientCooldown(60000, () => t);
  assert.equal(check("a@x.com").ok, true, "首次发送 ok");
  t += 1000;
  const within = check("a@x.com");
  assert.equal(within.ok, false, "窗口内 1s → 不 ok");
  assert.ok(within.retryAfterMs > 0 && within.retryAfterMs <= 60000, "带合理 retryAfterMs");
  t += 60000; // 走过整个窗口
  assert.equal(check("a@x.com").ok, true, "过窗后恢复 ok");
});

test("cooldown: 大小写不敏感归一（A@X.com ≡ a@x.com 同一收件人）", () => {
  let t = 0;
  const check = makeRecipientCooldown(60000, () => t);
  assert.equal(check("A@X.com").ok, true, "首字母大写首次 ok");
  assert.equal(check("a@x.com").ok, false, "小写命中同一条目 → 不 ok");
});

test("cooldown: 不同收件人互相独立", () => {
  const check = makeRecipientCooldown(60000, () => 0);
  assert.equal(check("a@x.com").ok, true);
  assert.equal(check("b@x.com").ok, true, "不同 to 不受影响");
});

test("cooldown: 空收件人 → 不 ok（交邮箱校验拦，不静默放行）", () => {
  const check = makeRecipientCooldown(60000, () => 0);
  assert.equal(check("").ok, false);
  assert.equal(check(null).ok, false);
});

// ── 端点契约（无网络、provider 未配）─────────────────────────────────────────
function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(k, v) { res.headers[k] = v; return res; },
    setHeaders(o) { Object.assign(res.headers, o || {}); return res; },
    status(c) { res.statusCode = c; return res; },
    json(o) { res.body = o; return this; },
  };
  return res;
}
const uniqIp = () => "rl-dg-" + Math.random().toString(36).slice(2);
function clearEnv() {
  delete process.env.EMAIL_SEND_URL;
  delete process.env.EMAIL_SEND_TOKEN;
  delete process.env.DIGEST_RECIPIENT_COOLDOWN_MS;
  delete process.env.DIGEST_RATE_LIMIT_PER_MIN;
}

test("send-digest: 蜜罐被填 → 跳过发送（reason:honeypot、preview、不触网）", async () => {
  clearEnv();
  const res = makeRes();
  await sendDigestHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { to: "victim@evil.com", template: "digest", website: "http://bot.example" } },
    res
  );
  assert.equal(res.statusCode, 200, "graceful 恒 200");
  assert.equal(res.body.delivery.reason, "honeypot", "蜜罐命中 → reason:honeypot");
  assert.equal(res.body.delivery.sent, false, "绝不发送");
  assert.equal(res.body.delivery.preview, true);
});

test("send-digest: 合法邮箱、provider 未配 → 预览（reason:provider_not_configured）", async () => {
  clearEnv();
  const res = makeRes();
  await sendDigestHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { to: "user@example.com", template: "digest" } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.delivery.reason, "provider_not_configured");
  assert.equal(res.body.delivery.sent, false);
});

test("send-digest: 非法邮箱 → 不发送（reason:invalid_email）", async () => {
  clearEnv();
  const res = makeRes();
  await sendDigestHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { to: "not-an-email", template: "digest" } },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.delivery.reason, "invalid_email");
  assert.equal(res.body.delivery.sent, false);
});

test("send-digest: 响应 PII-free（绝不回传收件人邮箱，防泄露 + 反中继侦察）", async () => {
  clearEnv();
  const res = makeRes();
  await sendDigestHandler(
    { method: "POST", headers: { "cf-connecting-ip": uniqIp() }, body: { to: "secret-victim@evil.com", template: "digest", website: "x" } },
    res
  );
  const s = JSON.stringify(res.body);
  assert.ok(!s.includes("secret-victim@evil.com"), "响应 JSON 绝不夹带收件人邮箱");
  assert.ok(!/secret-victim/.test(s), "不夹带任何收件人片段");
});
