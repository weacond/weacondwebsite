// tests/planMatch.test.mjs — 定价「找到适合你的计划」决策辅助守卫
//
// 守 4 件事(全为防回归):
//   1) 问题集完整、双语、非空(5 个问题 ↔ 5 档定价,不脱节)。
//   2) 每个目标映射到合法 planKey(∈ pricing.js 的 5 档),杜绝指向不存在的档。
//   3) recommendPlan 行为正确:已知目标→对应档;未知→回退「最推荐」档(putseller, fallback=true);绝不抛错。
//   4) i18n 诚实:en 文案零 CJK;双语 rationale 非空;不出现虚构社会证明(数字+users/reviews/★)。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MATCH_QUESTIONS,
  VALID_PLAN_KEYS,
  getMatchQuestions,
  recommendPlan,
} from "../lib/planMatch.js";

// 与 pricing.js 的 5 档 key 对齐(本测试的「事实源」副本,防 planMatch 与定价脱节)。
const PRICING_KEYS = new Set([
  "free",
  "basic",
  "putseller",
  "proquant",
  "enterprise",
]);

test("问题集恰好 5 个,且与合法 planKey 集合一致", () => {
  assert.equal(MATCH_QUESTIONS.length, 5, "应覆盖 5 个目标(对应 5 档定价)");
  assert.deepEqual(
    [...VALID_PLAN_KEYS].sort(),
    [...PRICING_KEYS].sort(),
    "VALID_PLAN_KEYS 必须与 pricing.js 的 5 档 key 一致"
  );
});

test("每个目标映射到合法 planKey(不指向不存在的档)", () => {
  for (const q of MATCH_QUESTIONS) {
    assert.ok(
      VALID_PLAN_KEYS.has(q.planKey),
      `目标 ${q.id} 的 planKey=${q.planKey} 不在合法集合内`
    );
  }
});

test("getMatchQuestions: 双语字段非空、id/icon 完整", () => {
  for (const lang of ["zh", "en"]) {
    const qs = getMatchQuestions(lang);
    assert.equal(qs.length, 5, `${lang}: 应有 5 个问题`);
    for (const q of qs) {
      assert.ok(q.id && q.icon, `${lang}: 问题缺 id/icon`);
      assert.ok(typeof q.label === "string" && q.label.trim(), `${lang}: label 非空`);
      assert.ok(
        typeof q.rationale === "string" && q.rationale.trim(),
        `${lang}: rationale 非空`
      );
    }
  }
});

test("每个目标映射到预期的 planKey(防回归漂移)", () => {
  const expect = {
    learn: "basic",
    options: "putseller",
    quant: "proquant",
    team: "enterprise",
    free: "free",
  };
  for (const [goal, key] of Object.entries(expect)) {
    const r = recommendPlan(goal, "zh");
    assert.equal(r.planKey, key, `目标 ${goal} 应推荐 ${key}, 实得 ${r.planKey}`);
    assert.equal(r.fallback, false, `已知目标不应走回退`);
  }
});

test("未知目标 → 回退「最推荐」档(putseller)且 fallback=true,绝不抛错", () => {
  const r = recommendPlan("__no_such_goal__", "zh");
  assert.equal(r.planKey, "putseller", "回退应为最推荐档 putseller");
  assert.equal(r.fallback, true, "回退应标记 fallback=true");
  assert.ok(r.rationale && r.rationale.trim(), "回退也需有 rationale");
});

test("recommendPlan 默认 lang=zh; 显式 en 走英文", () => {
  const zh = recommendPlan("quant", "zh");
  const en = recommendPlan("quant", "en");
  assert.notEqual(zh.rationale, en.rationale, "中英 rationale 应不同");
  assert.ok(zh.rationale.length > 0 && en.rationale.length > 0);
});

test("i18n: en 文案零 CJK(防中英串台)", () => {
  const cjk = /[一-鿿]/;
  for (const q of getMatchQuestions("en")) {
    assert.ok(!cjk.test(q.label), `en label 含 CJK: ${q.label}`);
    assert.ok(!cjk.test(q.rationale), `en rationale 含 CJK: ${q.rationale}`);
  }
});

// 诚实守卫(守站点「反幻觉:不编造收益/评分」):rationale 不得出现虚构社会证明。
test("诚实: rationale 不含虚构社会证明(数字+users/reviews/★/testimonial)", () => {
  const fakeProof =
    /(\d[\d,]*\+?\s*(?:users?|reviews?|ratings?|customers?|members))|★|testimonial/i;
  for (const lang of ["zh", "en"]) {
    for (const q of getMatchQuestions(lang)) {
      assert.ok(
        !fakeProof.test(q.rationale),
        `${lang} 目标 ${q.id} 的 rationale 疑似虚构社会证明: ${q.rationale}`
      );
    }
  }
});