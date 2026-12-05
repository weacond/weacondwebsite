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