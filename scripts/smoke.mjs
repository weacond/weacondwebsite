#!/usr/bin/env node
// scripts/smoke.mjs — 部署后「公网路由冒烟」：对一组关键路由打 HTTP 断言状态码。
//
// 背景（见 docs/LAUNCH_RUNBOOK.md「上线流程」第 4 步 + §0x）：
//   部署后 CI 的 smoke job 用一段 bash 循环对【硬编码】的路由列表做 200 检查——
//   新增的关键路由（如 /strategies、/api/strategies、/terms 法域页）不会自动进冒烟，
//   会静默漂移。本脚本把路由清单抽成【单一事实源】(SMOKE_ROUTES)，CLI + 单测共用，
//   且纳入「护栏冒烟」：匿名访问 /api/admin/* 必须被拒（证 fail-closed 真生效）。
//   本地 `node --test` 验逻辑、`npm run build` 验编译，但都验不到【线上】是否白屏/5xx——
//   故需一个能打到部署 URL 的冒烟（与 scripts/verifyAlertsPipeline.mjs 互补）。
//
// 用法：
//   node scripts/smoke.mjs --url https://weacondwebsite.pages.dev
//   node scripts/smoke.mjs https://weacondwebsite.pages.dev        # 位置参数亦可
//   PAGES_URL=https://... node scripts/smoke.mjs                    # 或读 env
//   node scripts/smoke.mjs --url https://... --json                # 机读 JSON
//   node scripts/smoke.mjs --url https://... --dry                 # 只打印将探的 URL，不联网
//   node scripts/smoke.mjs --url https://... --only api            # 只探某 group
//   node scripts/smoke.mjs --url https://... --timeout 20000
//
// env 回退（按序）：--url 位置参数 > 位置 URL > PAGES_URL > CF_PAGES_URL > DEPLOY_URL
//
// 退出码：
//   0 = 全部路由符合预期
//   1 = 有路由可达但状态不符（白屏/4xx/5xx 但 base 能通）
//   2 = base 探不到（网络/超时/域名错/部署未起）—— 与 verifyAlertsPipeline 同款语义
import { fileURLToPath } from "node:url";
import path from "node:path";

// ── 单一事实源：冒烟路由清单 ──
// 每条 { path, expect, group, note }：
//   expect：单个状态码或可接受状态码数组（默认 200）。护栏路由用 [401,403] 表「被拒即通过」。
//   group：page（页面，演示兜底仍应 200）/ api（接口，演示兜底仍应 200）/ guard（匿名必须被拒）。
//   只放【公开可达】路由；需登录的 /admin/* 页面不入（会 401，非白屏），但 /api/admin/* 作护栏入。
export const SMOKE_ROUTES = [
  { path: "/", expect: 200, group: "page", note: "首页" },
  { path: "/signals", expect: 200, group: "page", note: "信号（演示兜底）" },
  { path: "/backtest", expect: 200, group: "page", note: "回测" },
  { path: "/watchlist", expect: 200, group: "page", note: "自选（演示兜底）" },
  { path: "/paper", expect: 200, group: "page", note: "模拟盘" },
  { path: "/macro", expect: 200, group: "page", note: "宏观（演示兜底）" },
  { path: "/strategies", expect: 200, group: "page", note: "策略市场（已纳入防漂移）" },
  { path: "/calculators", expect: 200, group: "page", note: "金融工具集" },
  { path: "/ebooks", expect: 200, group: "page", note: "电子书" },
  { path: "/terms", expect: 200, group: "page", note: "条款（法域声明）" },
  { path: "/privacy", expect: 200, group: "page", note: "隐私（法域 / DSR）" },
  { path: "/contract", expect: 200, group: "page", note: "诚实契约（文案机器审查公开页，波十三）" },
  { path: "/verify", expect: 200, group: "page", note: "公开验证台账（指纹重验）" },
  { path: "/support", expect: 200, group: "page", note: "客服工单（未配库时演示降级）" },
  { path: "/api/health", expect: 200, group: "api", note: "健康探针（恒 200）" },
  { path: "/api/launch-check", expect: 200, group: "api", note: "上线就绪报告（恒 200，绝不回密钥）" },
  { path: "/api/marketdata?symbol=SPY", expect: 200, group: "api", note: "行情取数（演示兜底）" },
  { path: "/api/marketdata?fred=DFF", expect: 200, group: "api", note: "宏观取数（演示兜底）" },
  { path: "/api/signals", expect: 200, group: "api", note: "信号 API（演示兜底）" },
  { path: "/api/strategies", expect: 200, group: "api", note: "策略列表（空数组兜底）" },
  { path: "/api/sitemap", expect: 200, group: "api", note: "站点地图 XML" },
  // 护栏冒烟：匿名访问管理端点必须被拒（证 fail-closed 真生效；200 反而是坏信号）。
  { path: "/api/admin/privacy", expect: [401, 403], group: "guard", note: "匿名 DSR 后台 → 必须拒" },
  { path: "/api/admin/tickets", expect: [401, 403], group: "guard", note: "匿名工单后台 → 必须拒" },
];

// ── 纯函数（可单测，不触网）──

// 把 expect（数字或数字数组）归一化为「可接受状态码集合」。
export function expectedStatuses(route) {
  const e = route && route.expect == null ? 200 : route.expect;
  const arr = Array.isArray(e) ? e : [e];
  return new Set(arr.map((n) => Number(n)));
}

// 判定单条路由：status ∈ 可接受集合即通过。护栏路由 expect=[401,403] 时，200/500 判失败。
export function classifyRoute(route, status) {
  const want = expectedStatuses(route);
  const ok = want.has(Number(status));
  return {
    path: route.path,
    group: route.group,
    note: route.note,
    status,
    want: [...want].sort((a, b) => a - b),
    ok,
  };
}

// 拼出某路由完整 URL（取 base 的 origin，忽略 base 上的 query/hash）。
export function routeUrl(base, route) {
  if (!base || typeof base !== "string") throw new Error("缺少 base URL（--url 或 PAGES_URL 等）");
  let origin;
  try {
    origin = new URL(base).origin;
  } catch (e) {
    throw new Error(`无法解析 base URL：${base}（${e.message}）`);
  }
  const p = route.path.startsWith("/") ? route.path : "/" + route.path;
  return origin + p;
}
// 解析 base：--url 位置参数 > 位置 URL > env 回退。
export function resolveBase({ argv = [], env = {} } = {}) {
  const i = argv.indexOf("--url");
  if (i !== -1 && argv[i + 1]) return argv[i + 1];
  const positional = argv.find((a) => /^https?:\/\//i.test(a));
  if (positional) return positional;
  for (const k of ["PAGES_URL", "CF_PAGES_URL", "DEPLOY_URL"]) {
    if (env[k]) return env[k];
  }
  return null;
}

// 按 --only <group> 过滤路由（缺省全跑）。
export function filterRoutes(routes, group) {
  if (!group) return routes.slice();
  return routes.filter((r) => r.group === group);
}

// 把逐路由结果归约成人话结论（level + 是否全过 + 失败明细 + 探不到标志）。纯函数。
//   ok         = 全部路由状态符合预期。
//   failed     = 有路由可达但状态不符（白屏/4xx/5xx）。
//   unreachable= base 整体探不到（网络/超时/域名错/部署未起）—— 非单路由问题。
export function smokeVerdict(results) {
  if (results.some((r) => r.unreachable)) {
    return { level: "unreachable", ok: false, failed: results.filter((r) => r.unreachable) };
  }
  const failed = results.filter((r) => r.ok === false && r.status != null);
  if (failed.length > 0) return { level: "failed", ok: false, failed };
  return { level: "ok", ok: true, failed: [] };
}

// 退出码映射（与 verifyAlertsPipeline 同款语义）。
export function exitCodeFor(verdict) {
  if (verdict.level === "unreachable") return 2;
  if (verdict.level === "failed") return 1;
  return 0;
}

// 人话报告（绝不回显任何密钥值；只打印 path / status / 期望）。
export function renderHuman(base, results, verdict) {
  const lines = [];
  lines.push("=== 部署后路由冒烟 ===");
  lines.push("探测 base：" + base);
  for (const r of results) {
    if (r.unreachable) lines.push(`  🔴 ${r.path} → 探不到`);
    else lines.push(`  ${r.ok ? "✅" : "❌"} ${r.path} → ${r.status}（期望 ${r.want.join("|")}） ${r.note || ""}`);
  }
  if (verdict.level === "unreachable") lines.push("🔴 base 探不到（网络/超时/域名错/部署未起）");
  else if (verdict.level === "failed") {
    lines.push(`❌ ${verdict.failed.length} 条路由状态不符：` + verdict.failed.map((r) => `${r.path}(${r.status})`).join(", "));
  } else lines.push(`✅ 全部 ${results.length} 条路由符合预期`);
  return lines;
}

// 编排器：对每条路由打 fetch（注入 fetchImpl 以便单测），逐条归类、汇总、出结论。
// dry=true 时只拼 URL 不联网（返回带 dry 标记的 results）。绝不回显密钥。
export async function runSmoke({ routes, base, fetchImpl, dry = false, timeoutMs = 30000 } = {}) {
  if (!base && !dry) throw new Error("缺少 base URL（--url 或 PAGES_URL 等）");
  const list = Array.isArray(routes) ? routes : SMOKE_ROUTES;
  const fetchFn = fetchImpl || globalThis.fetch;
  const results = [];
  for (const route of list) {
    const url = dry ? "(dry)" : routeUrl(base, route);
    if (dry) {
      results.push({ path: route.path, group: route.group, note: route.note, status: null, want: [...expectedStatuses(route)].sort((a, b) => a - b), ok: null, dry: true });
      continue;
    }
    let status = null;
    let unreachable = false;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      const res = await fetchFn(url, { method: "GET", signal: ctrl.signal });
      clearTimeout(t);
      status = res.status;
    } catch (e) {
      unreachable = true;
    }
    if (unreachable) {
      results.push({ path: route.path, group: route.group, note: route.note, status: null, want: [...expectedStatuses(route)].sort((a, b) => a - b), ok: false, unreachable: true });
    } else {
      results.push(classifyRoute(route, status));
    }
  }
  const verdict = smokeVerdict(results);
  return { base, results, verdict, dry, exitCode: exitCodeFor(verdict) };
}

// ---- CLI（isMain 守护；纯函数已在上面导出供单测）----
async function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes("--json");
  const dry = argv.includes("--dry");
  const onlyIdx = argv.indexOf("--only");
  const only = onlyIdx !== -1 ? argv[onlyIdx + 1] : undefined;
  const timeoutIdx = argv.indexOf("--timeout");
  const timeoutMs = timeoutIdx !== -1 ? Number(argv[timeoutIdx + 1]) || 30000 : 30000;

  const base = resolveBase({ argv, env: process.env });
  const routes = filterRoutes(SMOKE_ROUTES, only);

  if (!dry && !base) {
    const msg = "缺少 base URL。用法：node scripts/smoke.mjs --url https://<部署URL>（或 PAGES_URL / CF_PAGES_URL / DEPLOY_URL）";
    if (json) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    else console.error(msg);
    process.exit(2);
    return;
  }

  const outcome = await runSmoke({ routes, base, dry, timeoutMs });

  if (json) {
    console.log(JSON.stringify(outcome, null, 2));
  } else if (dry) {
    console.log("=== 冒烟（--dry，不联网）将探以下路由：===");
    for (const r of outcome.results) console.log(`  ${r.path}  →  期望 ${r.want.join("|")}  ${r.note || ""}`);
    console.log(`共 ${outcome.results.length} 条（--only=${only || "全部"}）`);
  } else {
    for (const line of renderHuman(base, outcome.results, outcome.verdict)) console.log(line);
  }
  process.exit(outcome.exitCode);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => {
  console.error("冒烟脚本异常：" + (e && e.message ? e.message : String(e)));
  process.exit(2);
});

