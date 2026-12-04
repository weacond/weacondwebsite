#!/usr/bin/env node
// 跨源一致性守卫：check:deploy（"现在能不能买书"的购买门禁）与 launchReadiness（/api/launch-check 的
// 上线就绪单一事实源 READINESS_CHECKS）对「共享密钥的严重度」不得互相矛盾。
//
// 背景：本项目铁律是「单一事实源」。check:deploy 本地门禁与 /api/launch-check 历史各维护一份密钥清单，
// 极易静默漂移（§0w 加 privacy.sql 时差点只改一边；本目录已用 checkDeploy.test.mjs 的 FILES 守卫防回退）。
// 本守卫再补一道，锁定不变量，防两边悄悄走偏：
//   ① 凡 check:deploy 判为 critical（阻断购买）的密钥，只要它也出现在 launchReadiness 里，
//     就必须同为 blocker。语义：「能买书」是「能上线」的子集——购买阻断 ⊆ 上线阻断。
//   ② 显式锁定一处【有意的 scope 差异】：ALPHA_VANTAGE 在 check:deploy 非 critical（缺则仅行情降级、
//     不影响卖书），但在 launchReadiness 为 blocker（完整上线要实时行情）。把它写死成断言，避免日后有人
//     误把它当 bug「改成两边一致」而破坏该语义，或反之悄悄抹平。
//
// 注意：本守卫只锁「共享变量」的严重度一致性 + 已知差异；它【不】要求两组门禁完全相等——
//   两组本就该回答不同问题（购买门禁 vs 完整上线），允许 launchReadiness 含更多 blocker。
//   可见性测试会打印两组不对称项供人工核对（非断言）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { INTEGRATIONS } from "../../scripts/checkDeploy.mjs";
import { READINESS_CHECKS } from "../../lib/launchReadiness.js";

// 从 check:deploy 提取「阻断购买」的密钥集合
const criticalVars = new Set(
  INTEGRATIONS.filter((it) => it.critical).flatMap((it) => it.vars)
);

// 从 launchReadiness 提取 变量 → 严重度 映射（blocker / recommended / optional）
const readinessByVar = new Map(READINESS_CHECKS.map((c) => [c.var, c.severity]));

test("check:deploy critical 密钥若见于 launchReadiness，其严重度必须为 blocker（购买阻断 ⊆ 上线阻断）", () => {
  for (const v of criticalVars) {
    if (!readinessByVar.has(v)) continue; // 仅出现在购买门禁、未进就绪清单的，不在本不变量约束内
    assert.equal(
      readinessByVar.get(v),
      "blocker",
      `严重度漂移：${v} 在 check:deploy 为 critical（阻断购买），但在 launchReadiness 严重度为 ` +
        `「${readinessByVar.get(v)}」（非 blocker）。单一事实源要求一致，请对齐两边。`
    );
  }
});

test("已知有意差异锁定：ALPHA_VANTAGE 在 check:deploy 非 critical、在 launchReadiness 为 blocker", () => {
  const inCheckDeployCritical = criticalVars.has("ALPHA_VANTAGE_API_KEY");
  assert.equal(
    inCheckDeployCritical,
    false,
    "ALPHA_VANTAGE 不应是 check:deploy 的 critical（缺行情仅降级演示数据，不影响卖书链路）"
  );
  assert.equal(
    readinessByVar.get("ALPHA_VANTAGE_API_KEY"),
    "blocker",
    "ALPHA_VANTAGE 在 launchReadiness 应为 blocker（完整上线需要实时行情，缺则不视为就绪）"
  );
});

test("可见性：打印两组门禁的不对称项（非断言，仅供人工核对；防静默漂移）", () => {
  const rlBlockers = new Set(
    READINESS_CHECKS.filter((c) => c.severity === "blocker").map((c) => c.var)
  );
  const onlyInCheckDeploy = [...criticalVars].filter((v) => !readinessByVar.has(v));
  const onlyInLaunchReadiness = [...rlBlockers].filter((v) => !criticalVars.has(v));
  console.log(
    "[checkDeploy⊆launchReadiness] 仅出现在 check:deploy 购买门禁的密钥：",
    onlyInCheckDeploy.length ? onlyInCheckDeploy.join(", ") : "（无）"
  );
  console.log(
    "[checkDeploy⊆launchReadiness] 仅出现在 launchReadiness 上线门禁的密钥：",
    onlyInLaunchReadiness.length ? onlyInLaunchReadiness.join(", ") : "（无）"
  );
});
