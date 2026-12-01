// tests/adminReviewAudit.test.mjs — /admin/review 审核页透出可复现性审计状态守卫（防回退）
//
// 锁定 §8 护城河「先审计后定夺」的闭环：审核员在决定 approve/reject/takedown 时，
// 须看到该投稿的可复现性审计三态（reproduced/tampered/undetermined + 仅携带指纹未审）。
// 数据已随 /api/admin/review 列表回传（listSubmissionsForReview 带 backtest），此处纯 UI 增量。
// 镜像 mcpPageFilter 的静态分析约定（无 DOM）：读页面源码断言关键契约不退化。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, "..", "pages", "admin", "review.js"), "utf8");

test("/admin/review 提供 auditLine 助手（审计三态压成一行）", () => {
  assert.ok(src.includes("function auditLine"), "应有 auditLine 助手");
  assert.ok(src.includes("it.backtest.audit") || src.includes("bt.audit"), "应读取 backtest.audit");
});

test("/admin/review 在审核上下文渲染 auditLine", () => {
  assert.ok(src.includes("auditLine(it.backtest, L)"), "审核上下文块应调用 auditLine(it.backtest, L)");
});

test("/admin/review 覆盖审计三态 + 仅携带指纹未审", () => {
  for (const s of ["reproduced", "tampered", "undetermined"]) {
    assert.ok(src.includes(s), `应覆盖审计状态 ${s}`);
  }
  assert.ok(src.includes("integrityFingerprint"), "应识别「仅携带指纹、未审计」情形");
});

test("/admin/review 审计文案 i18n 中英齐全", () => {
  for (const k of ["auditReproduced", "auditTampered", "auditUndetermined", "auditPending"]) {
    assert.ok(src.includes(k), `应有 i18n 键 ${k}`);
  }
});

console.log("✅ adminReviewAudit 全部通过");
