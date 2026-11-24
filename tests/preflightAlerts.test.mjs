// tests/preflightAlerts.test.mjs — 价格告警 + Web Push 上线「交叉一致性」预检的纯函数单测
//
// 覆盖 scripts/preflightAlerts.mjs 的 alertCoherenceIssues / preflightVerdict：
//  - 唯一 block 类：NEXT_PUBLIC_USE_WEB_PUSH=true 却 VAPID 三件套不齐/不合规（静默失效）
//  - warn 类：subject 非 mailto: / 公私钥不成对 / cron 密钥缺 / Alpha Vantage 缺 / cooldown 未设
//  - 占位符值（your-... 等）按「不可用」计；绝不回显密钥值（message 只含变量名）
//  - preflightVerdict 归约：block→blocked/ok:false；仅 warn→warns/ok:true；null 容错
// 约定同其它 tests/*.test.mjs：node:test + node:assert/strict。
import { test } from "node:test";
import assert from "node:assert/strict";
import { alertCoherenceIssues, preflightVerdict } from "../scripts/preflightAlerts.mjs";

const codes = (env) => alertCoherenceIssues(env).map((i) => i.code).sort();
// 一份「全配齐 + web push 启用」的合法 env（值均非占位符，varState=ok）。
const VALID = {
  NEXT_PUBLIC_USE_WEB_PUSH: "true",
  VAPID_PRIVATE_KEY: "privateKeyBase64urlABCDEF0123",
  VAPID_SUBJECT: "mailto:push@weacond.com",
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: "publicKeyBase64urlABCDEF0123",
  ALPHA_VANTAGE_API_KEY: "AV-1234567890",
  ALERTS_CRON_SECRET: "0123456789abcdef0123456789abcdef",
  ALERTS_COOLDOWN_MS: "1800000",
};
const omit = (obj, ...keys) => {
  const c = { ...obj };
  for (const k of keys) delete c[k];
  return c;
};

test("空 env：功能未启用 → 仅 3 项 warn（cron/alpha/cooldown），无 block", () => {
  const issues = alertCoherenceIssues({});
  assert.deepEqual(codes({}), ["alpha_vantage_missing", "cooldown_unset", "cron_secret_missing"]);
  assert.equal(issues.some((i) => i.severity === "block"), false, "功能未启用不应有 block");
});

test("全配齐 + web push 启用 → 零问题（verdict ready / ok）", () => {
  assert.deepEqual(alertCoherenceIssues(VALID), []);
  assert.deepEqual(preflightVerdict([]), { level: "ready", blockers: 0, warns: 0, ok: true });
});

test("web push 启用但缺私钥 → block webpush_no_private_key", () => {
  assert.ok(codes(omit(VALID, "VAPID_PRIVATE_KEY")).includes("webpush_no_private_key"));
});

test("web push 启用但 subject 非 mailto: → block webpush_bad_subject", () => {
  assert.ok(codes({ ...VALID, VAPID_SUBJECT: "push@weacond.com" }).includes("webpush_bad_subject"));
});

test("web push 启用但缺公钥 → block webpush_no_public_key", () => {
  assert.ok(codes(omit(VALID, "NEXT_PUBLIC_VAPID_PUBLIC_KEY")).includes("webpush_no_public_key"));
});

test("占位符值按不可用计：your-... 私钥 → block webpush_no_private_key", () => {
  assert.ok(codes({ ...VALID, VAPID_PRIVATE_KEY: "your-vapid-private-key" }).includes("webpush_no_private_key"));
});

test("web push 关闭 + 仅公钥 → warn public_without_private（不阻断，verdict ok）", () => {
  const env = { ...VALID, NEXT_PUBLIC_USE_WEB_PUSH: "false", VAPID_PRIVATE_KEY: "", VAPID_SUBJECT: "" };
  assert.ok(codes(env).includes("public_without_private"));
  assert.equal(preflightVerdict(alertCoherenceIssues(env)).ok, true, "仅 warn 不阻断");
});

test("web push 关闭 + subject 非 mailto: → warn vapid_subject_not_mailto", () => {
  const env = { ...VALID, NEXT_PUBLIC_USE_WEB_PUSH: "false", VAPID_PRIVATE_KEY: "", VAPID_SUBJECT: "notmail" };
  assert.ok(codes(env).includes("vapid_subject_not_mailto"));
});

test("cooldown：0 与非数字 → warn cooldown_unset；1800000 → 无", () => {
  assert.ok(codes({ ...VALID, ALERTS_COOLDOWN_MS: "0" }).includes("cooldown_unset"));
  assert.ok(codes({ ...VALID, ALERTS_COOLDOWN_MS: "abc" }).includes("cooldown_unset"));
  assert.equal(
    alertCoherenceIssues({ ...VALID, ALERTS_COOLDOWN_MS: "1800000" }).some((i) => i.code === "cooldown_unset"),
    false,
  );
});

test("preflightVerdict 归约：block→blocked/ok:false；仅 warn→warns/ok:true；null 容错", () => {
  assert.deepEqual(preflightVerdict([{ severity: "block", code: "x", message: "" }]), { level: "blocked", blockers: 1, warns: 0, ok: false });
  assert.deepEqual(preflightVerdict([{ severity: "warn", code: "y", message: "" }]), { level: "warns", blockers: 0, warns: 1, ok: true });
  assert.deepEqual(preflightVerdict(null), { level: "ready", blockers: 0, warns: 0, ok: true });
});

test("隐私：message 只含变量名，绝不回显密钥值", () => {
  const secretVal = "TOPSECRET-XYZ-777";
  const env = { ...VALID, VAPID_PRIVATE_KEY: secretVal, NEXT_PUBLIC_USE_WEB_PUSH: "true", NEXT_PUBLIC_VAPID_PUBLIC_KEY: "" };
  const issues = alertCoherenceIssues(env);
  assert.ok(issues.length > 0, "缺公钥应至少报 webpush_no_public_key");
  for (const it of issues) assert.ok(!it.message.includes(secretVal), "message 不得含密钥值");
});

test("静默误配：USE_WEB_PUSH 非 'true' 的非空值 → warn（不阻断）；'true'/'TRUE'/空/未设 → 不报", () => {
  assert.ok(codes({ ...VALID, NEXT_PUBLIC_USE_WEB_PUSH: "1" }).includes("webpush_toggle_not_true"), "1 应触发 toggle_not_true");
  assert.ok(codes({ ...VALID, NEXT_PUBLIC_USE_WEB_PUSH: "enabled" }).includes("webpush_toggle_not_true"), "enabled 应触发");
  assert.equal(codes({ ...VALID, NEXT_PUBLIC_USE_WEB_PUSH: "TRUE" }).includes("webpush_toggle_not_true"), false, "大小写不敏感：TRUE 视为已启用，不报");
  assert.equal(codes(VALID).includes("webpush_toggle_not_true"), false, "字面量 true 不报");
  assert.equal(codes({}).includes("webpush_toggle_not_true"), false, "未设不报");
  // 非 'true' 的值即便 VAPID 齐备也只 warn、绝不阻断（功能本就视为关闭）
  const env = { ...VALID, NEXT_PUBLIC_USE_WEB_PUSH: "1" };
  assert.equal(preflightVerdict(env).blockers, 0, "误配 toggle 非 'true' 不应产生阻断项");
});
