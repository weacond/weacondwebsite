// tests/loyalty.test.mjs — 漏斗后留存邮件（手册 §7 Day7 回访/NPS/忠诚奖励 / §10 NPS）
import assert from "node:assert/strict";
import {
  buildLoyaltyEmail,
  buildNpsRecord,
  classifyNps,
  npsScore,
  LOYALTY_REWARD,
} from "../lib/loyalty.js";

let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log("  ✓ " + name); };

// ── NPS 分类（§10 KPI）──
t("classifyNps：9–10 推荐者 / 7–8 被动 / 0–6 贬损 / 越界 invalid", () => {
  assert.equal(classifyNps(10), "promoter");
  assert.equal(classifyNps(9), "promoter");
  assert.equal(classifyNps(8), "passive");
  assert.equal(classifyNps(7), "passive");
  assert.equal(classifyNps(6), "detractor");
  assert.equal(classifyNps(0), "detractor");
  assert.equal(classifyNps(11), "invalid");
  assert.equal(classifyNps(-1), "invalid");
  assert.equal(classifyNps("x"), "invalid");
});

t("npsScore：(推荐−贬损)/有效*100；空 → null；范围 [−100,100]", () => {
  assert.equal(npsScore([]), null);
  assert.equal(npsScore([10, 10, 0, 0]), 0);  // 2 推荐 − 2 贬损 → 0
  assert.equal(npsScore([9, 8, 7]), 33);       // 1 推荐 − 0 贬损 /3 → 33
  assert.equal(npsScore([0, 0, 0]), -100);     // 全贬损 → −100
  assert.equal(npsScore([10, 10, 10]), 100);   // 全推荐 → 100
});

// ── 留存邮件结构 ──
t("buildLoyaltyEmail：含 subject/text/html/template=loyalty/reward", () => {
  const e = buildLoyaltyEmail({ name: "K", lang: "en" });
  assert.equal(e.template, "loyalty");
  assert.equal(typeof e.reward, "string");
  assert.ok(e.reward.length > 0);
  assert.ok(/<div/.test(e.html), "有 HTML");
  assert.ok(/K/.test(e.text), "含名字");
  assert.ok(/Educational/.test(e.text), "含英文免责");
});

t("双语主题不同；名字/计划渲染", () => {
  const zh = buildLoyaltyEmail({ name: "Kendrick", plan: "putseller", lang: "zh" }).text;
  const en = buildLoyaltyEmail({ name: "Kendrick", plan: "putseller", lang: "en" }).text;
  assert.ok(/Kendrick/.test(zh) && /Kendrick/.test(en));
  assert.ok(/putseller/.test(zh) && /putseller/.test(en));
  assert.notEqual(buildLoyaltyEmail({ lang: "zh" }).subject, buildLoyaltyEmail({ lang: "en" }).subject);
});

t("默认奖励含「2 个月免费」；可经 opts.reward 覆盖", () => {
  const d = buildLoyaltyEmail({ lang: "zh" });
  assert.match(d.reward, /2 个月免费/);
  const custom = buildLoyaltyEmail({ lang: "zh", reward: "专属折扣码 WELCOME10" });
  assert.ok(/WELCOME10/.test(custom.text), "覆盖奖励进正文");
  assert.equal(custom.reward, "专属折扣码 WELCOME10");
});

t("NPS CTA 默认指向 /nps；可经 npsUrl 覆盖；含 NPS 邀请话术", () => {
  const e = buildLoyaltyEmail({ lang: "en" }).text;
  assert.ok(/\/nps/.test(e), "默认 NPS 链接");
  const custom = buildLoyaltyEmail({ lang: "en", npsUrl: "/nps?from=email" }).text;
  assert.ok(/\/nps\?from=email/.test(custom));
  assert.ok(/0.10|0–10|0-10/.test(e) || /Rate/i.test(e), "含 NPS 打分邀请");
});

t("非法 plan/name 不崩（空 → 通用问候、无残留占位符）", () => {
  const e = buildLoyaltyEmail({}).text;
  assert.ok(!/\{n\}/.test(e), "无 {n} 残留");
  assert.ok(!/\{p\}/.test(e), "无 {p} 残留");
  assert.ok(!/\{reward\}/.test(e), "无 {reward} 残留");
});

t("buildNpsRecord：合法 score 0–10 → ok + classification + 脱敏字段", () => {
  const r = buildNpsRecord({ score: 9, lang: "en", reason: "great" }, { now: () => "2026-01-01T00:00:00Z", source: "api" });
  assert.equal(r.ok, true);
  assert.equal(r.record.classification, "promoter");
  assert.equal(r.record.score, 9);
  assert.equal(r.record.lang, "en");
  assert.equal(r.record.at, "2026-01-01T00:00:00Z");
  assert.equal(r.record.type, "nps");
  // 脱敏：record 不含 name 之外的敏感字段（这里没传 name）
  assert.ok(!("token" in r.record) && !("secret" in r.record));
});

t("buildNpsRecord：reason 截断到 500 字", () => {
  const long = "x".repeat(600);
  const r = buildNpsRecord({ score: 7, reason: long });
  assert.equal(r.record.reason.length, 500);
});

t("buildNpsRecord：非法 score（越界/非整数/缺失/非数）→ invalid_score，绝不抛错", () => {
  for (const bad of [{}, { score: 11 }, { score: -1 }, { score: 3.5 }, { score: "x" }, { score: null }, null]) {
    const r = buildNpsRecord(bad, {});
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.equal(r.error, "invalid_score", JSON.stringify(bad));
  }
});

t("buildNpsRecord：默认 source=api / lang=zh；now 缺省用当前时间", () => {
  const r = buildNpsRecord({ score: 5 });
  assert.equal(r.record.source, "api");
  assert.equal(r.record.lang, "zh");
  assert.ok(typeof r.record.at === "string");
});

console.log(`\n  ${passed} tests passed`);
