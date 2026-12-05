// tests/performanceImport.test.mjs — 守卫：/performance 已接入「券商导入」功能（防回退）
//
// 本次新增：交易日志/业绩页（pages/performance.js）接入了 lib/journalImport——把券商/平台导出的
// 脏 CSV/JSON 纯本地解析 + 归一，再喂给 lib/performance 的 tradeScorecard。本测试锁定这层接入不被
// 未来回退：(1) 页面 import journalImport 的 importJournal + toReturnSeries；(2) 渲染券商导入 UI
// （标题 / 解析入口 / 告警配色 / 抽收益率喂记分卡）；(3) zh/en 双语 key 齐备（防单语回退）。
// 纯源码文本守卫，不执行页面（JSX 由 esbuild / next build 编译）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, "..", "pages", "performance.js"), "utf8");

test("/performance 已接入 journalImport（importJournal + toReturnSeries）", () => {
  assert.ok(src.includes('from "../lib/journalImport"'), "应 import journalImport 模块");
  assert.ok(src.includes("importJournal"), "应使用 importJournal 解析");
  assert.ok(src.includes("toReturnSeries"), "应使用 toReturnSeries 抽收益率序列");
});

test("/performance 渲染券商导入 UI（标题 + 解析入口 + 告警 + 喂记分卡）", () => {
  assert.ok(src.includes("L.importTitle"), "应渲染导入区块标题");
  assert.ok(src.includes("importJournal(brokerRaw"), "应有解析入口（点击解析调用 importJournal）");
  assert.ok(src.includes("WARN_CLS"), "应有解析质量告警配色");
  assert.ok(src.includes("toReturnSeries(importReport.trades)"), "应从导入 trades 抽收益率喂记分卡");
});

test("/performance 新增 UI 文案 zh/en 双语齐备（防单语回退）", () => {
  for (const k of [
    "importTitle", "importHint", "importParse", "importActive",
    "importStat", "importSkipped", "importPlaceholder", "dateFormat", "numFormat",
  ]) {
    const count = src.split(k + ":").length - 1;
    assert.ok(count >= 2, `key "${k}" 应出现在 zh+en 各一次（共 ≥2），实际 ${count}`);
  }
});

test("/performance 数字格式(locale) 接入：numFmt state + 下拉 + 传给 importJournal", () => {
  assert.ok(src.includes("numFmt"), "应有 numFmt state");
  assert.ok(src.includes("L.numFormat"), "应渲染数字格式标签");
  assert.ok(src.includes('value="eu"'), "应有 EU 数字格式选项（欧式小数逗号）");
  assert.ok(src.includes("locale: numFmt"), "应把 locale 传给 importJournal");
});

test("/performance 行为体检接入：import runJournal + 渲染裁决/红旗/建议 + 双语 key", () => {
  assert.ok(src.includes('from "../lib/tradeJournal"'), "应 import tradeJournal（行为检测引擎）");
  assert.ok(src.includes("runJournal"), "应调用 runJournal 跑行为体检");
  assert.ok(src.includes("L.auditTitle"), "应渲染行为体检区块");
  assert.ok(src.includes("VERDICT_CLS"), "应有纪律裁决配色");
  assert.ok(src.includes("audit.flags.map"), "应渲染行为红旗列表");
  assert.ok(src.includes("audit.suggestions.map"), "应渲染改进建议列表");
  for (const k of ["auditTitle", "auditHint", "auditVerdict", "auditFlags", "auditSuggestions"]) {
    const count = src.split(k + ":").length - 1;
    assert.ok(count >= 2, `key "${k}" 应出现在 zh+en 各一次（共 ≥2），实际 ${count}`);
  }
});

test("/performance 行为体检导出：复制完整提示 + 下载 TXT（复用 buildJournalSystemPrompt + buildJournalContext，纯本地）", () => {
  assert.ok(src.includes("buildJournalContext"), "应 import 并使用 buildJournalContext（接地事实）");
  assert.ok(src.includes("buildJournalSystemPrompt"), "应复制完整提示（反幻觉系统提示 + 接地事实）");
  assert.ok(src.includes("buildAuditReport"), "应有本地报告构建器");
  assert.ok(src.includes("navigator.clipboard"), "应有复制入口");
  assert.ok(src.includes("createObjectURL"), "应有下载 TXT 入口（Blob + objectURL）");
  for (const k of ["auditExport", "auditCopy", "auditCopied", "auditDownload", "auditExportHint"]) {
    const count = src.split(k + ":").length - 1;
    assert.ok(count >= 2, `key "${k}" 应出现在 zh+en 各一次（共 ≥2），实际 ${count}`);
  }
});

console.log("✅ performanceImport 守卫通过");
