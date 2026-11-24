// scripts/checkSecrets.mjs 单测 — CI 密钥就绪体检（纯函数 checkSecrets + DEFAULT_LIST / SECRET_GROUPS）。
// 关键回归：DEFAULT_LIST 必须含 Web Push / 价格告警的 6 个密钥——此前 deploy.yml 的 verify-secrets job
// 只注入 8 个核心密钥、漏了这 6 个，使 checkSecrets（按 14 名校验）永远误报"缺失"，即使 GitHub 已配。
import test from "node:test";
import assert from "node:assert/strict";
import { checkSecrets, DEFAULT_LIST, SECRET_GROUPS } from "../scripts/checkSecrets.mjs";

const ALERT = ["VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "ALPHA_VANTAGE_API_KEY", "ALERTS_CRON_SECRET", "NEXT_PUBLIC_VAPID_PUBLIC_KEY", "NEXT_PUBLIC_USE_WEB_PUSH"];
const CORE = ["CF_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "SUPABASE_SERVICE_ROLE_KEY", "R2_ACCOUNT_ID", "R2_API_TOKEN", "R2_PUBLIC_URL"];

test("DEFAULT_LIST 含 6 个 Web Push/告警密钥 + 8 个核心密钥（共 14，无遗漏）", () => {
  assert.equal(DEFAULT_LIST.length, 14);
  for (const n of ALERT) assert.ok(DEFAULT_LIST.includes(n), "DEFAULT_LIST 缺 " + n);
  for (const n of CORE) assert.ok(DEFAULT_LIST.includes(n), "DEFAULT_LIST 缺 " + n);
});

test("SECRET_GROUPS 无重复密钥名", () => {
  const flat = SECRET_GROUPS.flatMap((g) => g.names);
  assert.equal(new Set(flat).size, flat.length, "SECRET_GROUPS 有重复密钥名");
});

test("checkSecrets：全部 present → allPresent=true、missing 空", () => {
  const env = {};
  for (const n of DEFAULT_LIST) env[n] = "x";
  const r = checkSecrets(env, DEFAULT_LIST);
  assert.equal(r.allPresent, true);
  assert.equal(r.missingCount, 0);
  assert.equal(r.total, DEFAULT_LIST.length);
  assert.deepEqual(r.missing, []);
});

test("checkSecrets：空字符串 / 纯空白视为 missing", () => {
  const env = {};
  for (const n of DEFAULT_LIST) env[n] = n === "VAPID_SUBJECT" ? "   " : "x";
  const r = checkSecrets(env, DEFAULT_LIST);
  assert.deepEqual(r.missing, ["VAPID_SUBJECT"]);
  assert.equal(r.allPresent, false);
});

test("checkSecrets：只给 8 个核心密钥 → 6 个告警密钥报缺（复现 verify-secrets job 漏注入的 bug）", () => {
  const env = {};
  for (const n of CORE) env[n] = "x";
  const r = checkSecrets(env, DEFAULT_LIST);
  assert.deepEqual(r.missing.slice().sort(), ALERT.slice().sort());
  assert.equal(r.missingCount, 6);
});

test("checkSecrets：结果只含名字，绝不回显任何密钥值", () => {
  const env = {};
  for (const n of DEFAULT_LIST) env[n] = "-----BEGIN SECRET-----";
  const r = checkSecrets(env, DEFAULT_LIST);
  const s = JSON.stringify(r);
  assert.doesNotMatch(s, /-----BEGIN/);
  assert.equal(r.allPresent, true);
});