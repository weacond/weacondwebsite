import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { auditStrategy, buildStrategyAuditContext } from "../lib/strategyAuditor.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const strategiesSrc = readFileSync(join(__dirname, "..", "pages", "strategies.js"), "utf8");
const zh = strategiesSrc.match(/const zh = \{([\s\S]*?)\n\};/)[1];
const en = strategiesSrc.match(/const en = \{([\s\S]*?)\n\};/)[1];

// ── 引擎：示例策略（顶层 metrics + 百分数）→ 可审计 ──
test("§strategies{audit} 示例策略可被 auditStrategy 体检（百分数归一 + verdict/flags/suggestions）", () => {
  const demo = { name: "双均线趋势跟踪", category: "趋势", sharpe: 1.8, maxDD: 12, trades: 45, winRate: 62 };
  const a = auditStrategy(demo, { lang: "zh" });
  assert.ok(a.ok, "示例策略有核心指标 → 可审计");
  assert.equal(typeof a.verdict.band, "string", "verdict.band 字符串");
  assert.equal(typeof a.verdict.trustScore, "number", "verdict.trustScore 数值");
  assert.ok(Array.isArray(a.flags), "flags 是数组");
  assert.ok(Array.isArray(a.suggestions) && a.suggestions.length > 0, "有建议（兜底）");
  // 百分数归一：winRate 62 → 0.62，maxDD 12 → 0.12
  assert.ok(Math.abs(a.metrics.winRate - 0.62) < 1e-9, "winRate 62→0.62");
  assert.ok(Math.abs(a.metrics.maxDD - 0.12) < 1e-9, "maxDD 12→0.12");
});

test("§strategies{audit} buildStrategyAuditContext 产出接地上下文", () => {
  const a = auditStrategy({ name: "X", sharpe: 1.8, maxDD: 12, trades: 45, winRate: 62 }, { lang: "en" });
  const ctx = buildStrategyAuditContext(a, { lang: "en" });
  assert.match(ctx, /STRATEGY AUDIT/i, "含接地头");
  assert.match(ctx, /win rate/i, "含 win rate 事实");
});

// ── 接线：strategyAuditor 接入 /strategies（裁决 + 红旗 + 建议 + 导出）──
test("§strategies{audit} 接线：import + 体检区块 + 导出 + 双语 key", () => {
  assert.match(
    strategiesSrc,
    /import \{[^}]*auditStrategy[^}]*buildStrategyAuditContext[^}]*buildStrategyAuditSystemPrompt[^}]*\} from "\.\.\/lib\/strategyAuditor"/,
    "import auditStrategy + buildStrategyAuditContext + buildStrategyAuditSystemPrompt",
  );
  assert.match(strategiesSrc, /const audit = auditStrategy\(DEMO_STRATEGIES/, "对示例策略跑 auditStrategy");
  assert.match(strategiesSrc, /audit\.verdict\.band/, "渲染裁决 band");
  assert.match(strategiesSrc, /audit\.flags\.map/, "渲染红旗列表");
  assert.match(strategiesSrc, /audit\.suggestions\.map/, "渲染建议列表");
  assert.match(strategiesSrc, /buildStrategyAuditContext\(audit, \{ lang \}\)/, "接地事实（复制完整提示的内层）");
  assert.match(strategiesSrc, /buildStrategyAuditSystemPrompt\(buildStrategyAuditContext\(audit, \{ lang \}\), \{ lang \}\)/, "复制完整提示（反幻觉系统提示 + 接地事实）");
  assert.match(strategiesSrc, /buildStrategyReport\(audit, lang\)/, "下载 TXT 报告");
  assert.match(strategiesSrc, /createObjectURL/, "TXT 下载走 Blob+objectURL");
  assert.match(strategiesSrc, /typeof navigator === "undefined"/, "SSR 守卫");
  assert.match(zh, /auditTitle:\s*"策略体检"/, "zh auditTitle");
  assert.match(en, /auditTitle:\s*"Strategy Audit"/, "en auditTitle");
  for (const k of ["auditDesc", "auditPick", "auditVerdict", "auditFlags", "auditSuggestions", "auditCopyCtx", "auditDownload", "auditCopied", "auditDisclaimer"]) {
    assert.match(zh, new RegExp(k + ":"), "zh " + k);
    assert.match(en, new RegExp(k + ":"), "en " + k);
  }
});

// ── 红旗级别颜色全字面（JIT 安全）──
test("§strategies{audit} FLAG_CLS 全字面 Tailwind 类（JIT 安全）", () => {
  const flagCls = strategiesSrc.match(/const FLAG_CLS = \{([\s\S]*?)\n\};/)[1];
  assert.match(flagCls, /good:\s*"text-emerald-700 bg-emerald-50"/, "good 全字面");
  assert.match(flagCls, /bad:\s*"text-red-700 bg-red-50"/, "bad 全字面");
  assert.match(flagCls, /warn:\s*"text-amber-700 bg-amber-50"/, "warn 全字面");
  assert.doesNotMatch(flagCls, /\$\{/, "无动态拼接类");
});

// ── 指纹徽章：硬编码信任声明已废除，徽章由 publicLedger 指纹链实算 ──
test("§strategies{badge} 硬编码 verified 已废除——徽章必须走指纹链 + /verify 出口", () => {
  // \b 词界确保 fpUnverified: 这类键名不误伤
  assert.doesNotMatch(strategiesSrc, /\bverified:\s*(true|false)/, "DEMO_STRATEGIES 不得硬编码 verified 信任声明");
  assert.doesNotMatch(strategiesSrc, /s\.verified/, "徽章不得读硬编码字段");
  assert.match(strategiesSrc, /import \{ buildDemoLedger, LEDGER_STATUS \} from "\.\.\/lib\/publicLedger"/, "import publicLedger");
  assert.match(strategiesSrc, /import \{ runFullBacktest \} from "\.\.\/lib\/marketdata"/, "import marketdata");
  assert.match(strategiesSrc, /buildDemoLedger\(specs, \(s\) =>/, "徽章经 buildDemoLedger 实算");
  assert.match(strategiesSrc, /fpMap\[String\(s\.id\)\] === LEDGER_STATUS\.VERIFIED/, "徽章状态来自实算 verdict");
  assert.match(strategiesSrc, /href="\/verify"/, "说明链接到 /verify 重验出口");
  // 人性化深链：徽章点击 → router.push 携带紧凑负载直达重验框（不再只是普通链接）
  assert.match(strategiesSrc, /import \{ useRouter \} from "next\/router"/, "import useRouter");
  assert.match(strategiesSrc, /router\.push\(\{ pathname: "\/verify", query: \{ payload \} \}\)/, "徽章深链携带 payload");
  // 负载缓存必须 useRef：此前是普通对象（每次渲染重建），payload 只在首渲染 effect 闭包写入一次，
  // 第二次渲染后徽章 onClick 读到空对象 → 「已验证」徽章点击永远无响应（死按钮，已修复）。
  assert.match(strategiesSrc, /const fpPayloads = useRef\(\{\}\)/, "负载缓存为 useRef（防每渲染重建致死按钮）");
  assert.match(strategiesSrc, /fpPayloads\.current\[String\(s\.id\)\] = JSON\.stringify/, "紧凑重验负载缓存写入 .current");
  assert.match(strategiesSrc, /const payload = fpPayloads\.current\[String\(s\.id\)\]/, "徽章深链从 .current 读负载");
  assert.match(strategiesSrc, /candlesMeta: \{/, "负载含窗口元数据（紧凑格式）");
  // 人性化：pending 徽章必须解释原因（不是让用户对着灰徽章猜）
  assert.match(strategiesSrc, /title=\{L\.fpPendingTitle\}/, "pending 徽章有 title 解释");
  // 诚实呈现：无 ledgerSpec 的策略必须显示未验证徽章（不是消失、不是假装）
  assert.match(strategiesSrc, /s\.ledgerSpec \?/, "有/无 ledgerSpec 分支渲染");
  assert.match(strategiesSrc, /\{L\.fpUnverified\}/, "无 spec → 未验证徽章");
  for (const k of ["fpVerified", "fpPending", "fpUnverified", "fpBadgeTitle", "fpUnverifiedTitle", "fpNote", "fpVerifyLink"]) {
    assert.match(zh, new RegExp(k + ":"), "zh " + k);
    assert.match(en, new RegExp(k + ":"), "en " + k);
  }
});

test("§strategies{badge} ledgerSpec 诚实映射注册表引擎 + 指纹链端到端 verified", async () => {
  const { STRATEGY_REGISTRY } = await import("../lib/backtest.js");
  const { buildDemoLedger } = await import("../lib/publicLedger.js");
  const { runFullBacktest } = await import("../lib/marketdata.js");
  // 页面里所有 ledgerSpec 的 strategy 键必须真实存在于 STRATEGY_REGISTRY（防「挂羊头卖狗肉」映射）
  const keys = [...strategiesSrc.matchAll(/ledgerSpec:\s*\{\s*strategy:\s*"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 1, "至少一条策略带 ledgerSpec");
  for (const k of keys) assert.ok(STRATEGY_REGISTRY[k], `ledgerSpec strategy '${k}' 必须在 STRATEGY_REGISTRY`);
  // 诚实锚点：id 1 卡片描述「10/30 日均线交叉」→ ledgerSpec 必须是 ma_cross fast:10 slow:30（描述与规格不得漂移）
  assert.match(strategiesSrc, /ledgerSpec:\s*\{\s*strategy:\s*"ma_cross",\s*params:\s*\{\s*fast:\s*10,\s*slow:\s*30\s*\}/, "描述-规格诚实锚定");
  // 端到端：与页面同构的 spec 经真 runner 必须 verified（徽章不是装饰）
  const config = { initialCapital: 100000, commission: 0.001, slippage: 0.0005, maxPositionPct: 0.25, direction: "long" };
  const ledger = buildDemoLedger(
    [{ id: "1", title: "MA", strategy: "ma_cross", params: { fast: 10, slow: 30 }, config, preset: "SPY_2023" }],
    (s) => {
      const r = runFullBacktest({ strategy: s.strategy, params: s.params, config: s.config, preset: s.preset });
      return { fingerprint: r.fingerprint, spec: { strategy: s.strategy, params: s.params, config: r.effectiveConfig, candles: r.rawCandles } };
    },
  );
  assert.equal(ledger[0].status, "verified", "同构 spec 端到端必须 verified");
});