import assert from "node:assert";
import {
  extractExecutable,
  buildExecutableRun,
  isExecutable,
  hasExecutableSpec,
  normalizeParamDefs,
  reproduceStrategy,
  isAuditResult,
} from "../lib/strategyExecution.js";
import { STRATEGY_REGISTRY } from "../lib/backtest.js";

let passed = 0;
function check(name, cond) {
  if (!cond) throw new Error("FAIL: " + name);
  passed++;
}

// 1) extractExecutable：顶层 / executable / run 三种位置都取到 { strategyKey, params }
check("extract top-level", (() => {
  const e = extractExecutable({ strategyKey: "ma_cross", params: { fast: 10 } });
  return e.strategyKey === "ma_cross" && e.params.fast === 10;
})());
check("extract nested.executable", extractExecutable({ executable: { strategyKey: "donchian", params: {} } }).strategyKey === "donchian");
check("extract nested.run", extractExecutable({ run: { strategyKey: "rsi", params: { period: 14 } } }).strategyKey === "rsi");
check("extract snake strategy_key", extractExecutable({ strategy_key: "ma_cross", params: {} }).strategyKey === "ma_cross");

// 2) 非可执行：仅指标 / 垃圾 / 无 key → null（调用方据此回退到展示已发布指标）
check("extract legacy metrics only -> null", extractExecutable({ sharpe: 1.2, maxDD: 8, winRate: 55, trades: 100 }) === null);
check("extract null -> null", extractExecutable(null) === null);
check("extract array -> null", extractExecutable([1, 2, 3]) === null);
check("extract no key -> null", extractExecutable({ params: { fast: 10 } }) === null);
check("extract empty key -> null", extractExecutable({ strategyKey: "", params: {} }) === null);

// 3) buildExecutableRun：合法 → ok + 按输入取参（在界内不夹）
check("valid ma_cross ok", (() => {
  const r = buildExecutableRun({ strategyKey: "ma_cross", params: { fast: 20, slow: 60 } });
  return r.ok && r.strategyKey === "ma_cross" && r.params.fast === 20 && r.params.slow === 60;
})());

// 4) 越界夹紧：fast 999 -> 60(上界)，slow 1 -> 10(下界)；缺省补 default
check("out-of-bounds clamps to [min,max]", (() => {
  const p = buildExecutableRun({ strategyKey: "ma_cross", params: { fast: 999, slow: 1 } }).params;
  return p.fast === 60 && p.slow === 10;
})());
check("missing params -> defaults", (() => {
  const p = buildExecutableRun({ strategyKey: "ma_cross", params: {} }).params;
  return p.fast === 10 && p.slow === 30; // 注册表 default
})());
check("string numbers coerced", (() => {
  const p = buildExecutableRun({ strategyKey: "ma_cross", params: { fast: "20", slow: "60" } }).params;
  return p.fast === 20 && p.slow === 60;
})());
check("non-finite -> default", (() => {
  const p = buildExecutableRun({ strategyKey: "ma_cross", params: { fast: "abc", slow: null } }).params;
  return p.fast === 10 && p.slow === 30;
})());
check("float clamp (supertrend mult 99 -> 5)", (() => {
  const p = buildExecutableRun({ strategyKey: "supertrend", params: { mult: 99 } }).params;
  return p.mult === 5;
})());

// 5) overrides 合并再夹（运行期微调优先，但仍受边界约束）
check("overrides merged + clamped", (() => {
  const p = buildExecutableRun({ strategyKey: "donchian", params: { period: 20 } }, { period: 999 }).params;
  return p.period === 100; // override 999 夹到上界 100
})());

// 6) 安全：只回注册表声明的参数，剔除创作者乱填的杂项键（不泄任意字段）
check("garbage keys dropped", (() => {
  const p = buildExecutableRun({ strategyKey: "ma_cross", params: { fast: 20, junk: 1, evil: "x", __proto__: 1 } }).params;
  return Object.keys(p).sort().join(",") === "fast,slow" && !("junk" in p) && !("evil" in p);
})());

// 7) 未知 key / 非可执行 → ok:false + 明确 error（绝不猜、绝不放行未知策略）
check("unknown key -> unknown_strategy", (() => {
  const r = buildExecutableRun({ strategyKey: "foobar_strategy", params: {} });
  return r.ok === false && r.error === "unknown_strategy" && r.strategyKey === "foobar_strategy";
})());
check("no key -> not_executable", (() => {
  const r = buildExecutableRun({ sharpe: 1, maxDD: 5 });
  return r.ok === false && r.error === "not_executable" && r.params && Object.keys(r.params).length === 0;
})());

// 8) isExecutable / hasExecutableSpec 分流：旧投稿（仅指标）不可执行，携带规范者可执行
check("isExecutable legacy false", isExecutable({ sharpe: 1.2, maxDD: 8, trades: 100 }) === false);
check("isExecutable unknown false", isExecutable({ strategyKey: "nope", params: {} }) === false);
check("isExecutable valid true", isExecutable({ strategyKey: "rsi", params: {} }) === true);
check("hasExecutableSpec legacy false", hasExecutableSpec({ sharpe: 1 }) === false);
check("hasExecutableSpec exec true", hasExecutableSpec({ executable: { strategyKey: "ma_cross", params: {} } }) === true);

// 9) normalizeParamDefs：数组 / 对象 / 非法三种形态
check("normalize array", (() => {
  const n = normalizeParamDefs(STRATEGY_REGISTRY.ma_cross.params);
  return n.length === 2 && n[0].key === "fast" && n[1].key === "slow";
})());
check("normalize object", (() => {
  const n = normalizeParamDefs({ fast: { default: 10, min: 3, max: 60 }, slow: { default: 30, min: 10, max: 200 } });
  return n.length === 2 && n.every((x) => x.key && x.meta);
})());
check("normalize garbage -> []", normalizeParamDefs(42).length === 0);

// ── reproduceStrategy：重量档完整性审计（重跑重算 + 与存储指纹逐字比对，三态）──
const FP = "a".repeat(64); // 64 位十六进制
const FP_OTHER = "b".repeat(64);

check("reproduce reproduced（重算 == 存储）", (() => {
  const r = reproduceStrategy(
    { executable: { strategyKey: "ma_cross", params: { fast: 10, slow: 30 } }, integrityFingerprint: FP },
    { runner: () => ({ fingerprint: FP }) },
  );
  return r.status === "reproduced" && r.ok === true && r.expected === FP && r.reported === FP;
})());
check("reproduce tampered（重算 != 存储，均合法）", (() => {
  const r = reproduceStrategy(
    { executable: { strategyKey: "ma_cross", params: {} }, integrityFingerprint: FP },
    { runner: () => ({ fingerprint: FP_OTHER }) },
  );
  return r.status === "tampered" && r.ok === false && r.expected === FP_OTHER && r.reported === FP;
})());
check("reproduce 大小写无关（存储大写 == 重算小写）", (() => {
  const r = reproduceStrategy(
    { executable: { strategyKey: "ma_cross", params: {} }, integrityFingerprint: FP.toUpperCase() },
    { runner: () => ({ fingerprint: FP }) },
  );
  return r.status === "reproduced" && r.reported === FP;
})());
check("reproduce 无可执行规范 → undetermined(not_executable)", (() => {
  const r = reproduceStrategy({ sharpe: 1.5 }, { runner: () => ({ fingerprint: FP }) });
  return r.status === "undetermined" && r.reason === "not_executable" && r.ok === false;
})());
check("reproduce 未知策略 key → undetermined(unknown_strategy)", (() => {
  const r = reproduceStrategy(
    { executable: { strategyKey: "nope", params: {} }, integrityFingerprint: FP },
    { runner: () => ({ fingerprint: FP }) },
  );
  return r.status === "undetermined" && r.reason === "unknown_strategy";
})());
check("reproduce 无存储指纹 → undetermined(no_fingerprint)", (() => {
  const r = reproduceStrategy({ executable: { strategyKey: "ma_cross", params: {} } }, { runner: () => ({ fingerprint: FP }) });
  return r.status === "undetermined" && r.reason === "no_fingerprint";
})());
check("reproduce 缺 runner → undetermined(no_runner)", (() => {
  const r = reproduceStrategy({ executable: { strategyKey: "ma_cross", params: {} }, integrityFingerprint: FP }, {});
  return r.status === "undetermined" && r.reason === "no_runner";
})());
check("reproduce runner 抛错 → undetermined(runner_error)，绝不谎称复现成功", (() => {
  const r = reproduceStrategy(
    { executable: { strategyKey: "ma_cross", params: {} }, integrityFingerprint: FP },
    { runner: () => {
      throw new Error("boom");
    } },
  );
  return r.status === "undetermined" && r.reason === "runner_error";
})());
check("reproduce 重算指纹非法 → undetermined(bad_recompute)", (() => {
  const r = reproduceStrategy(
    { executable: { strategyKey: "ma_cross", params: {} }, integrityFingerprint: FP },
    { runner: () => ({ fingerprint: "not-a-hash" }) },
  );
  return r.status === "undetermined" && r.reason === "bad_recompute";
})());
check("reproduce 非法入参（null/array）→ undetermined，不抛异常", () => {
  const a = reproduceStrategy(null, { runner: () => ({ fingerprint: FP }) });
  const b = reproduceStrategy([1, 2], { runner: () => ({ fingerprint: FP }) });
  return a.status === "undetermined" && b.status === "undetermined";
});
check("reproduce 传 runner 的是归一夹紧后的参数（越界夹紧，非原始值）", (() => {
  let seen = null;
  const r = reproduceStrategy(
    { executable: { strategyKey: "ma_cross", params: { fast: 999, slow: 1 } }, integrityFingerprint: FP },
    { runner: (spec) => {
      seen = spec.params;
      return { fingerprint: FP };
    } },
  );
  return r.status === "reproduced" && seen && seen.fast === 60 && seen.slow === 10;
})());

// ── isAuditResult：审计结果合法性校验（三态 + 布尔 ok）──
check("isAuditResult 三态合法 → true", (() => {
  return ["reproduced", "tampered", "undetermined"].every((s) => isAuditResult({ status: s, ok: true }));
})());
check("isAuditResult 非法 → false", () => {
  return (
    isAuditResult({ status: "weird", ok: true }) === false &&
    isAuditResult({ status: "reproduced", ok: "yes" }) === false &&
    isAuditResult(null) === false &&
    isAuditResult([1]) === false &&
    isAuditResult(undefined) === false
  );
});

console.log(`strategyExecution: ${passed} assertions passed`);