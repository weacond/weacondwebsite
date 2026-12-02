// tests/toolRouter.test.mjs — 计算工具「我想 ___」意图路由器守卫
//
// 守 5 件事(全为防回归):
//   1) 每个 ROUTES.toolId 必须真实存在于 TOOLS(经 getTool 解析,杜绝指向已删/拼错的工具页)。
//   2) 意图集完整、双语、非空。
//   3) routeToIntent:已知意图→对应工具;未知→回退首个意图(fallback=true);绝不抛错。
//   4) i18n:en 文案零 CJK。
//   5) 诚实:why 不含虚构社会证明(数字+users/reviews/★)。
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROUTES, getRoutes, routeToIntent } from "../lib/toolRouter.js";
import { getTool, TOOLS } from "../lib/toolsIndex.js";

test("每个意图的 toolId 都指向真实存在的工具页(经 getTool 解析)", () => {
  const known = new Set(TOOLS.map((t) => t.id));
  for (const r of ROUTES) {
    assert.ok(
      known.has(r.toolId),
      `意图 ${r.id} 的 toolId=${r.toolId} 不在 TOOLS 中`
    );
    // 不抛错 = getTool 能解析到
    assert.doesNotThrow(() => getTool(r.toolId), `getTool(${r.toolId}) 应能解析`);
    // 路由结果 href 与工具页 href 一致(单一事实源)
    const routed = routeToIntent(r.id, "zh");
    assert.equal(routed.toolHref, getTool(r.toolId).href, `${r.id} 路由 href 应与工具页一致`);
  }
});

test("意图集非空、id 唯一、双语字段非空", () => {
  assert.ok(ROUTES.length >= 6, "应有足够多意图覆盖高频需求");
  const ids = ROUTES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, "intent id 不应重复");
  for (const lang of ["zh", "en"]) {
    const rs = getRoutes(lang);
    assert.equal(rs.length, ROUTES.length, `${lang}: 应返回全部意图`);
    for (const r of rs) {
      assert.ok(r.id && r.icon && r.toolId, `${lang}: 意图缺 id/icon/toolId`);
      assert.ok(typeof r.label === "string" && r.label.trim(), `${lang}: label 非空`);
      assert.ok(typeof r.why === "string" && r.why.trim(), `${lang}: why 非空`);
    }
  }
});

test("routeToIntent: 已知意图 → 对应工具、fallback=false", () => {
  for (const r of ROUTES) {
    const out = routeToIntent(r.id, "en");
    assert.equal(out.toolId, r.toolId, `${r.id} 应解析到 ${r.toolId}`);
    assert.equal(out.fallback, false, `已知意图 ${r.id} 不应走回退`);
    assert.equal(out.toolHref, getTool(r.toolId).href);
  }
});

test("routeToIntent: 未知意图 → 回退首个意图、fallback=true、绝不抛错", () => {
  const out = routeToIntent("__no_such_intent__", "zh");
  assert.equal(out.toolId, ROUTES[0].toolId, "回退应为首个意图的工具");
  assert.equal(out.fallback, true, "回退应标记 fallback=true");
  assert.ok(out.why && out.why.trim(), "回退也需有 why");
  assert.doesNotThrow(() => routeToIntent(undefined, "en"), "未知意图绝不抛错");
});

test("i18n: en 文案零 CJK(防中英串台)", () => {
  const cjk = /[一-鿿]/;
  for (const r of getRoutes("en")) {
    assert.ok(!cjk.test(r.label), `en label 含 CJK: ${r.label}`);
    assert.ok(!cjk.test(r.why), `en why 含 CJK: ${r.why}`);
  }
});

// 诚实守卫(守站点「反幻觉:不编造收益/评分」)。
test("诚实: why 不含虚构社会证明(数字+users/reviews/★/testimonial)", () => {
  const fakeProof =
    /(\d[\d,]*\+?\s*(?:users?|reviews?|ratings?|customers?|members))|★|testimonial/i;
  for (const lang of ["zh", "en"]) {
    for (const r of getRoutes(lang)) {
      assert.ok(!fakeProof.test(r.why), `${lang} 意图 ${r.id} 的 why 疑似虚构社会证明: ${r.why}`);
    }
  }
});