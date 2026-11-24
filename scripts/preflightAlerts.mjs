#!/usr/bin/env node
// scripts/preflightAlerts.mjs — 价格告警 + Web Push 上线「交叉一致性」预检
//
// 与现有体检的分工（三者互补，各自抓一类隐患）：
//   - scripts/checkSecrets.mjs    → 只查密钥「在否」（CI 是否配进 Actions）
//   - scripts/checkDeploy.mjs     → 查购买链路就绪（Stripe/Supabase/R2，与告警无关）
//   - 本脚本                      → 查告警管线的「交叉一致性」，抓“看似配齐但功能实际不通”的
//                                    静默失败（runbook 反复要消灭的那一类）：
//     · NEXT_PUBLIC_USE_WEB_PUSH=true 却缺 VAPID 三件套 → 订阅/推送静默失效（block）
//     · VAPID_SUBJECT 非 mailto: / 公私钥不成对        → 启用前必坏（warn，web push 关闭时属隐患）
//     · ALERTS_CRON_SECRET 缺 → 端点开放；ALPHA_VANTAGE 缺 → 价格走 mock；ALERTS_COOLDOWN_MS 缺 → 轰炸风险（warn）
//
// 设计（镜像 checkDeploy / checkSecrets 范式）：纯函数 inline 导出供单测，CLI 经 isMain 守护；
//   复用 checkDeploy 导出的 varState（占位符识别 + 状态归约）；绝不回显任何密钥值（只报 code/message）。
//
// 退出码：有 block（功能已启用却配坏）= 1；仅 warn / 全绿 = 0；--strict 时 warn 也判 1。
//
// 用法：
//   node scripts/preflightAlerts.mjs                       # 读 .env.local（无则用 process.env）
//   node scripts/preflightAlerts.mjs /path/to/.env         # 指定 env 文件
//   node scripts/preflightAlerts.mjs --json                # 机读 JSON（可管道）
//   node scripts/preflightAlerts.mjs --strict              # warn 也判非 0（CI 门禁用）
//   import { alertCoherenceIssues, preflightVerdict } from "./preflightAlerts.mjs";  // 供单测
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { varState } from "./checkDeploy.mjs"; // 复用占位符识别 + 状态归约（missing/placeholder/ok）

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAILTO = /^mailto:/i;
// 可用 = 存在且非占位符（varState: "missing" | "placeholder" | "ok"）。
const isUsable = (v) => varState(v) === "ok";

// —— 解析 .env（与 checkDeploy 同款：KEY=VALUE，忽略注释/空行，剥首尾引号）——
function loadEnv(file) {
  const env = {};
  if (!fs.existsSync(file)) return { env, found: false };
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = raw.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return { env, found: true };
}

const block = (code, message) => ({ severity: "block", code, message });
const warn = (code, message) => ({ severity: "warn", code, message });

/**
 * 纯：算告警管线的「交叉一致性问题」。绝不回显密钥值（只给 code + message）。
 * 唯一 block：NEXT_PUBLIC_USE_WEB_PUSH=true（功能已启用）却 VAPID 三件套不齐/不合规 → 静默失效。
 * 其余为 warn（优雅降级 / 隐患 / advisory）。env 缺省 {} = 全未配（功能关，不报 block）。
 * @param {Record<string, string>} [env]
 * @returns {{severity:"block"|"warn", code:string, message:string}[]}
 */
export function alertCoherenceIssues(env = {}) {
  const issues = [];
  const v = (k) => (env[k] != null ? String(env[k]) : "");
  const webPushOn = v("NEXT_PUBLIC_USE_WEB_PUSH").trim().toLowerCase() === "true";
  const hasPriv = isUsable(v("VAPID_PRIVATE_KEY"));
  const hasPub = isUsable(v("NEXT_PUBLIC_VAPID_PUBLIC_KEY"));
  const subj = v("VAPID_SUBJECT");
  const subjUsable = isUsable(subj);
  const subjMailto = subjUsable && MAILTO.test(subj.trim());
  const alpha = isUsable(v("ALPHA_VANTAGE_API_KEY"));
  const cronSecret = isUsable(v("ALERTS_CRON_SECRET"));
  const cd = v("ALERTS_COOLDOWN_MS").trim();
  const cooldownOn = /^\d+$/.test(cd) && Number(cd) > 0;

  // ① 唯一硬阻断：Web Push 已启用，但 VAPID 三件套不齐/不合规 → 功能开了却静默失效。
  if (webPushOn) {
    if (!hasPriv) issues.push(block("webpush_no_private_key", "NEXT_PUBLIC_USE_WEB_PUSH=true 但 VAPID_PRIVATE_KEY 缺失/占位：服务端无法签名，推送静默失效"));
    if (!subjMailto) issues.push(block("webpush_bad_subject", "NEXT_PUBLIC_USE_WEB_PUSH=true 但 VAPID_SUBJECT 缺失/非 mailto:：Web Push 需 mailto: 主体，否则被拒"));
    if (!hasPub) issues.push(block("webpush_no_public_key", "NEXT_PUBLIC_USE_WEB_PUSH=true 但 NEXT_PUBLIC_VAPID_PUBLIC_KEY 缺失/占位：前端无法注册订阅，推送静默失效"));
  }
  // ② 以下为 warn（web push 关闭时属隐患，未启用不阻断；已启用则由 ① 覆盖）。
  // 静默误配：USE_WEB_PUSH 被设成非 'true' 的非空值（如 "1"/"enabled"/大小写不符）→ 实为关闭，但易被误以为已开。
  const webPushRaw = v("NEXT_PUBLIC_USE_WEB_PUSH").trim();
  if (webPushRaw && webPushRaw.toLowerCase() !== "true") issues.push(warn("webpush_toggle_not_true", "NEXT_PUBLIC_USE_WEB_PUSH 被设成非 'true' 的值 → 视为 Web Push 关闭（仅字面量 true 才启用，大小写不敏感）；若本意是开启请改为 'true'"));

  if (subjUsable && !subjMailto && !webPushOn) issues.push(warn("vapid_subject_not_mailto", "VAPID_SUBJECT 非 mailto:（VAPID 规范要求），启用 Web Push 前须修正"));
  if (hasPub && !hasPriv && !webPushOn) issues.push(warn("public_without_private", "NEXT_PUBLIC_VAPID_PUBLIC_KEY 已配但 VAPID_PRIVATE_KEY 缺失：公私钥须成对（generate-vapid-keys.mjs 一次生成）"));
  if (!cronSecret) issues.push(warn("cron_secret_missing", "ALERTS_CRON_SECRET 未配：/api/cron/alerts 开放（仅 dev/灰度；生产配 openssl rand -hex 32 并走 ?token=）"));
  if (!alpha) issues.push(warn("alpha_vantage_missing", "ALPHA_VANTAGE_API_KEY 未配/占位：取价降级 mock，告警将基于演示数据触发"));
  if (!cooldownOn) issues.push(warn("cooldown_unset", "ALERTS_COOLDOWN_MS 未设正整数：同一条仍触发的告警每个 cron 周期重复推送（建议 1800000=30min）"));
  return issues;
}

/**
 * 纯：把问题列表归约成结论。block 有任一 → level "blocked"、ok=false；仅 warn → "warns"；无 → "ready"。
 * @returns {{level:"ready"|"warns"|"blocked", blockers:number, warns:number, ok:boolean}}
 */
export function preflightVerdict(issues = []) {
  const arr = Array.isArray(issues) ? issues : [];
  const blockers = arr.filter((i) => i && i.severity === "block").length;
  const warns = arr.filter((i) => i && i.severity === "warn").length;
  const level = blockers > 0 ? "blocked" : warns > 0 ? "warns" : "ready";
  return { level, blockers, warns, ok: blockers === 0 };
}

// CLI 入口（被 import 时不触发）：读 env 文件（默认 .env.local，无则 process.env）→ 报告 → 退出码。
// CLI 入口（被 import 时不触发）：读 env 文件（默认 .env.local，无则 process.env）→ 报告 → 退出码。
function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes("--json");
  const strict = argv.includes("--strict");
  const positional = argv.find((a) => !a.startsWith("--"));
  const envFile = positional || path.join(ROOT, ".env.local");
  const { env: fileEnv, found } = loadEnv(envFile);
  const env = found ? fileEnv : process.env; // 本地：以文件为准；CI 无文件：用 process.env

  const issues = alertCoherenceIssues(env);
  const verdict = preflightVerdict(issues);

  if (json) {
    console.log(JSON.stringify({ source: found ? envFile : "process.env", verdict, issues }, null, 2));
    process.exit(strict ? verdict.blockers + verdict.warns > 0 : verdict.blockers > 0 ? 1 : 0);
  }

  console.log("=== 价格告警 + Web Push 上线预检（交叉一致性）===");
  console.log("env 来源: " + (found ? envFile + "  ✓" : "process.env（未找到 .env.local）"));
  console.log("");
  for (const it of issues) {
    const mark = it.severity === "block" ? "🔴" : "⚠️";
    console.log("  " + mark + "  " + it.code.padEnd(22) + "  " + it.message);
  }
  if (issues.length === 0) console.log("  ✅ 无一致性问题：告警管线交叉配置自洽。");
  console.log("");
  if (verdict.level === "ready") {
    console.log("✅ 预检通过：告警 + Web Push 交叉配置自洽。");
  } else if (verdict.level === "warns") {
    console.log("🟡 有 " + verdict.warns + " 项非阻断告警（功能优雅降级/隐患，不影响卖书，建议处理）。");
  } else {
    console.log("🔴 预检未通过：有 " + verdict.blockers + " 项阻断——Web Push 已启用却配坏，会静默失效。请按提示补齐（见 docs/price-alerts-deploy.md / LAUNCH_RUNBOOK P2.5）。");
  }
  process.exit((strict ? verdict.blockers + verdict.warns : verdict.blockers) > 0 ? 1 : 0);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();