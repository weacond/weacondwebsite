// tests/pricingPromises.guard.test.mjs — 波十九 · 付费权益兑现审计守卫
//
// 背景：docs/PROMISE_AUDIT.md（波十九）逐项核对定价页承诺与全站实体，发现三处空头发票并已修复：
//   ① Free「社区访问」/ ProQuant「VIP社群」——全站无任何社区实体（ProQuant 是 $149/月付费档）；
//   ② Enterprise「复制交易」——与 lib/legalContent.js 第 11 条「复制交易功能在上线前须完成
//      牌照申请」自相矛盾（监管红线，不能当卖点卖）；
//   ③ PutSeller「导出表格」——全站零导出代码（已由 lib/signalExport.js + /signals 导出按钮兑现）。
// 本守卫锁死四件事：
//   ① 空头发票文案不得回归（定价页权益清单）；
//   ② SLA 文案绑定真实档位（ProQuant），contact/support 三文件不得再有悬空「VIP」引用；
//   ③ 每档 zh/en 权益清单条数相等（防单语漂移，i18nCompleteness 未覆盖 pricing）；
//   ④ 审计后条数基线（free 4 / proquant 6 / enterprise 5）。
// 启发式与局限（诚实声明）：子串/正则文本断言（与既有守卫同模式），不做 AST 解析；
// 「实体是否真存在」不可机器验证（如社区将来真建了），本守卫只锁「承诺文案」这一侧——
// 若未来真建了社区/复制交易（拿到牌照），应更新本守卫的禁词清单而非绕过。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const TIERS = ["free", "basic", "putseller", "proquant", "enterprise"];

const tierLists = (src, tier) =>
  [...src.matchAll(new RegExp(`${tier}:\\[([^\\]]*)\\]`, "g"))].map((m) =>
    (m[1].match(/"[^"]*"/g) || []).length
  );

test("守卫①：定价页空头发票文案零命中（社区/VIP/复制交易）", () => {
  const src = read("pages/pricing.js");
  const banned = /VIP|社群|社区访问|Community|复制交易|"Copy"/;
  const m = src.match(banned);
  assert.equal(m, null, `pricing.js 不得含空头发票权益文案，命中: ${m && m[0]}`);
});

test("守卫②：SLA 文案绑定真实档位，contact/support 三文件无悬空 VIP", () => {
  for (const file of ["pages/contact.js", "lib/supportConsole.js", "lib/supportTicket.js"]) {
    const src = read(file);
    const m = src.match(/\bVIP\b/);
    assert.equal(m, null, `${file} 不得含悬空 VIP 引用（应绑定 ProQuant），命中: ${m && m[0]}`);
  }
});

test("守卫③：每档 zh/en 权益清单恰好两份且条数相等", () => {
  const src = read("pages/pricing.js");
  for (const tier of TIERS) {
    const counts = tierLists(src, tier);
    assert.equal(counts.length, 2, `${tier}: 应恰好 zh+en 两份清单，找到 ${counts.length}`);
    assert.ok(counts[0] > 0 && counts[1] > 0, `${tier}: 权益清单不得为空`);
    assert.equal(counts[0], counts[1], `${tier}: zh/en 权益条数不一致（${counts[0]} vs ${counts[1]}）`);
  }
});

test("守卫④：审计后条数基线（free 4 / proquant 6 / enterprise 5）", () => {
  const src = read("pages/pricing.js");
  assert.equal(tierLists(src, "free")[0], 4, "free 应为 4 条（社区访问 → 全量工具库）");
  assert.equal(tierLists(src, "proquant")[0], 6, "proquant 应为 6 条（移除 VIP社群）");
  assert.equal(tierLists(src, "enterprise")[0], 5, "enterprise 应为 5 条（移除复制交易）");
});