#!/usr/bin/env node
// scripts/checkDeploy.mjs 的纯函数单测（node:test）
// 关注：占位符识别——决定"这是真密钥还是占位串"，是本地门禁能否误放行的关键（安全相关）。
// 已把 checkDeploy.mjs 的 main() 守卫为 isMain，故可安全 import 其纯函数。
import { test } from "node:test";
import assert from "node:assert/strict";
import { varState, integrationState, PLACEHOLDER, FILES } from "../../scripts/checkDeploy.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", "..");

// —— varState：空 / 占位 / 真值 三态 ——
test("varState：空值 / undefined / null → missing", () => {
  assert.equal(varState(""), "missing");
  assert.equal(varState(undefined), "missing");
  assert.equal(varState(null), "missing");
});

test("varState：英文占位串 → placeholder", () => {
  assert.equal(varState("your-stripe-key"), "placeholder");
  assert.equal(varState("sk_test_xxxx"), "placeholder"); // 含 xxxx
  assert.equal(varState("todo"), "placeholder");
  assert.equal(varState("sample"), "placeholder");
  assert.equal(varState("<REPLACE>"), "placeholder");
  assert.equal(varState("[token]"), "placeholder");
});

test("varState：中文占位串 → placeholder", () => {
  assert.equal(varState("示例"), "placeholder");
  assert.equal(varState("粘贴"), "placeholder");
  assert.equal(varState("你的"), "placeholder");
});

test("varState：真实值 → ok（不被占位符误判）", () => {
  assert.equal(varState("sk_test_51Abc123xyz"), "ok");
  assert.equal(varState("whsec_abc123def456"), "ok");
  assert.equal(varState("weacond-public"), "ok");
  assert.equal(varState("privacy@weacond.com"), "ok");
  assert.equal(varState("Singapore"), "ok");
});

// —— integrationState：取最坏（missing > placeholder > ok）——
test("integrationState：全 ok → ok", () => {
  assert.equal(integrationState(["ok", "ok", "ok"]), "ok");
});
test("integrationState：有 placeholder（无 missing）→ placeholder", () => {
  assert.equal(integrationState(["ok", "placeholder"]), "placeholder");
});
test("integrationState：有 missing → missing（最坏优先）", () => {
  assert.equal(integrationState(["ok", "placeholder", "missing"]), "missing");
  assert.equal(integrationState(["missing"]), "missing");
});

// —— 占位符识别不应把"真形"密钥误判为占位（否则门禁会误报阻断）——
test("真实 Stripe/Supabase/JWT 形值不被 PLACEHOLDER 误判", () => {
  assert.equal(PLACEHOLDER.test("sk_test_51Abc123"), false);
  assert.equal(PLACEHOLDER.test("sk_live_51Abc123"), false);
  assert.equal(PLACEHOLDER.test("eyJhbGciOiJIUzI1NiJ9.payload.sig"), false); // JWT 形
  assert.equal(PLACEHOLDER.test("https://abc123def4.supabase.co"), false);
});

// —— FILES：自检须列出全部 supabase migration，而非只 schema.sql ——
// 旧盲区：checkDeploy 仅列 schema.sql，易让人误以为「schema.sql 在 = 库已就绪」，
// 实则 §8 三张表（strategy_sales/strategy_revenue_ledger/strategy_submissions/nps_responses）
// 在 marketplace.sql 须另跑。补守卫防回退 + 确保所列文件确实存在（否则会被误报为阻断）。
test("checkDeploy FILES 覆盖全部 supabase migration（防 schema.sql 盲区）", () => {
  const rels = FILES.map((f) => f.rel);
  for (const need of [
    "supabase/schema.sql",
    "supabase/marketplace.sql", // §8 分润/审核/销售三表 + nps
    "supabase/price_alerts.sql",
    "supabase/news_alerts.sql",
    "supabase/privacy.sql", // DSR 台账（§0w 加；漏列则 /admin/privacy 后台无表可写）
    "supabase/support_tickets.sql", // 客服工单台账（波八加；漏列则 /support 无表可写）
  ]) {
    assert.ok(rels.includes(need), `FILES 漏列 migration: ${need}`);
  }
  // 列出的每个文件确实存在，否则会被自检误判为阻断。
  // 例外：private/*（ebooks 正文/PDF）被 .gitignore 忽略（private/），CI checkout
  // 永远没有——checkDeploy 在部署机（持有私有内容）上跑才有意义。故存在性断言
  // 只对 repo 追踪文件生效；private 条目改为断言「已列出且标记 dir」。
  for (const f of FILES) {
    if (f.rel.startsWith("private/")) {
      assert.ok(f.dir === true, `private 条目 ${f.rel} 应标记 dir:true`);
      continue;
    }
    assert.ok(fs.existsSync(path.join(ROOT, f.rel)), `FILES 列出的 ${f.rel} 不存在，会被误报为阻断`);
  }
});