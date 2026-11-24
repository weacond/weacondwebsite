#!/usr/bin/env node
// scripts/verifyAlertsPipeline.mjs — 探测【已部署】的「价格告警 + Web Push」管线是否就绪。
//
// 背景（见 docs/price-alerts-deploy.md §5 / docs/LAUNCH_RUNBOOK.md P2.5）：
//   放量前必须确认线上 `/api/cron/alerts/health` 真的 ok；CI 绿 ≠ 密钥已写入 CF 运行时，
//   故需一个能打到【部署后 URL】的探针（本地 `npm test` 只验证逻辑，验不到线上密钥/部署）。
//
// health 端点（pages/api/cron/alerts/health.js）返回（隐私安全，绝不回显邮箱/密钥）：
//   { ok, live, configured, missing[], tables:{alerts,pushSubs}, source, summary?, error? }
// 本脚本据此给出人话结论 + 下一步动作；缺啥就点名（missing[]），绝不回显任何密钥值。
//
// 用法：
//   node scripts/verifyAlertsPipeline.mjs --url https://weacondwebsite.pages.dev
//   node scripts/verifyAlertsPipeline.mjs https://weacondwebsite.pages.dev        # 位置参数亦可
//   PAGES_URL=https://... node scripts/verifyAlertsPipeline.mjs                    # 或读 env
//   node scripts/verifyAlertsPipeline.mjs --url https://... --json                # 机读 JSON
//   node scripts/verifyAlertsPipeline.mjs --url https://... --dry                 # 只打印将要探的 URL，不联网
//   node scripts/verifyAlertsPipeline.mjs --url https://... --require-live        # 未 live 也判非 0（CI 门禁用）
//
// env 回退（按序）：--url 位置参数 > PAGES_URL > CF_PAGES_URL > DEPLOY_URL > ALERTS_DEPLOY_URL
//
// 退出码：
//   0 = 健康（live；或 inert-preview：管线配好但暂无订阅/告警，属正常「无活儿」态）
//   1 = 有问题（configured-not-live：有数据但缺 env 仍走 preview；或 unhealthy：内部探针取数异常）
//   2 = 探不到（网络/超时/域名错/部署未起）
import { fileURLToPath } from "node:url";
import path from "node:path";

const DEFAULT_PATH = "/api/cron/alerts/health";

// ---- 纯函数（可单测，不触网、不读密钥）----

// 取 base 的 origin（协议+host+port），拼出 health 端点完整 URL（忽略 base 上的 query/hash）。
export function healthUrl(base, pathname = DEFAULT_PATH) {
  if (!base || typeof base !== "string") throw new Error("缺少 base URL（--url 或 PAGES_URL 等）");
  let origin;
  try {
    origin = new URL(base).origin;
  } catch (e) {
    throw new Error(`无法解析 base URL：${base}（${e.message}）`);
  }
  const p = pathname.startsWith("/") ? pathname : "/" + pathname;
  return origin + p;
}

// 解析要探测的 URL：--url 位置参数 > 位置 URL > env 回退。
export function resolveProbeUrl({ argv = [], env = {} } = {}) {
  const i = argv.indexOf("--url");
  if (i !== -1 && argv[i + 1]) return argv[i + 1];
  const positional = argv.find((a) => /^https?:\/\//i.test(a));
  if (positional) return positional;
  for (const k of ["PAGES_URL", "CF_PAGES_URL", "DEPLOY_URL", "ALERTS_DEPLOY_URL"]) {
    if (env[k]) return env[k];
  }
  return null;
}

// 把 health 响应归约成人话结论（level + 是否 ok + 缺失项）。纯函数、绝不回显密钥。
export function verdictFromHealth(data) {
  if (!data || typeof data !== "object" || data.ok === false) {
    return { level: "unhealthy", ok: false, error: data && data.error };
  }
  const { live, configured, missing } = data;
  if (configured && live) return { level: "live", ok: true };
  if (configured && !live) return { level: "configured-not-live", ok: true, missing: missing || [] };
  return { level: "inert-preview", ok: true }; // 配好但暂无订阅/告警：正常「无活儿」态
}

// 退出码映射。requireLive=true 时 inert-preview 也判 1（供 CI 门禁要求「已 live」）。
export function exitCodeFor(verdict, opts = {}) {
  const requireLive = !!opts.requireLive;
  switch (verdict.level) {
    case "live":
      return 0;
    case "inert-preview":
      return requireLive ? 1 : 0;
    case "configured-not-live":
    case "unhealthy":
      return 1;
    default:
      return 2; // unreachable / 其它
  }
}

// ---- 打印（绝不回显密钥值；只打 health 端点本就暴露的隐私安全字段）----
function renderHuman(url, data, verdict) {
  const lines = [];
  lines.push("=== 价格告警 + Web Push 管线自检 ===");
  lines.push("探测：" + url);
  if (verdict.level === "unhealthy") {
    lines.push("");
    lines.push("🔴 管线未就绪：" + (verdict.error || "health 端点返回 ok:false（内部取数异常或环境未配齐）"));
    lines.push("   下一步：见 docs/price-alerts-deploy.md（配 supabase/vapid/priceSource + 跑迁移 + 建 CF Cron Trigger）。");
    return lines;
  }
  lines.push("");
  if (verdict.level === "live") {
    lines.push("✅ 管线全绿：已配齐且有在册订阅/告警，cron 触发会真正评估 + 推送。可放量。");
  } else if (verdict.level === "configured-not-live") {
    lines.push("🟠 有在册订阅/告警，但仍有 env 缺失 → 仍走 preview（不会真推送）：");
    lines.push("   缺失：" + (verdict.missing || []).join("、"));
    lines.push("   下一步：补齐上述 env（见 docs/LAUNCH_RUNBOOK.md P2.5），再重探。");
  } else {
    lines.push("🟢 管线健康但暂无在册订阅/告警（inert-preview）：代码已通，等用户来设价 + 订阅。");
  }
  if (data && data.tables) lines.push("   在册：alerts=" + data.tables.alerts + "  subs=" + data.tables.pushSubs);
  if (data && data.source) lines.push("   价格源：" + data.source + "（mock=演示价不触发；live=真取价）");
  return lines;
}

async function main() {
  const argv = process.argv.slice(2);
  const dry = argv.includes("--dry");
  const json = argv.includes("--json");
  const requireLive = argv.includes("--require-live");
  const ti = argv.indexOf("--timeout");
  const timeoutMs = ti !== -1 ? Number(argv[ti + 1]) || 15000 : 15000;

  const base = resolveProbeUrl({ argv, env: process.env });
  if (!base) {
    if (json) console.log(JSON.stringify({ level: "no-url", ok: false }));
    else console.log("❌ 未提供部署 URL。用法：node scripts/verifyAlertsPipeline.mjs --url https://<你的 pages.dev 域名>（或设 PAGES_URL）");
    process.exit(2);
  }
  const url = healthUrl(base);

  if (dry) {
    console.log("将探测（--dry，未联网）：" + url);
    process.exit(0);
  }

  let data;
  let reachable = true;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { method: "GET", signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) {
      data = { ok: false, error: "HTTP " + res.status };
    } else {
      data = await res.json().catch(() => ({ ok: false, error: "响应非合法 JSON" }));
    }
  } catch (e) {
    reachable = false;
    data = { ok: false, error: "探不到：" + (e && e.message ? e.message : String(e)) };
  }

  if (!reachable) {
    if (json) {
      console.log(JSON.stringify({ level: "unreachable", ok: false, url, error: data.error }, null, 2));
    } else {
      console.log("=== 价格告警 + Web Push 管线自检 ===");
      console.log("探测：" + url);
      console.log("🔴 探不到（网络/超时/域名错/部署未起）：" + data.error);
      console.log("   下一步：确认部署 URL 对、CF Pages 已部署、health 路由存在；超时可调 --timeout <ms>。");
    }
    process.exit(2);
    return;
  }

  const verdict = verdictFromHealth(data);
  if (json) {
    console.log(JSON.stringify({ url, data, verdict, exitCode: exitCodeFor(verdict, { requireLive }) }, null, 2));
  } else {
    for (const line of renderHuman(url, data, verdict)) console.log(line);
  }
  process.exit(exitCodeFor(verdict, { requireLive }));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => {
  console.error("自检脚本异常：" + (e && e.message ? e.message : String(e)));
  process.exit(2);
});