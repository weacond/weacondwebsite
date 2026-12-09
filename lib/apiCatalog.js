// lib/apiCatalog.js — B 端 API 沙箱目录（单一事实源）
//
// 约定 §2「单一事实源」：/developers 门户、交互控制台、curl 片段、守卫测试
// （tests/apiCatalog.guard.test.mjs）全部读本文件，禁止各处手写重复清单。
// 增删端点 = 只改这里；守卫测试会逐条扫描 pages/api 源码核对
// rateLimit / auth 字段与实现一致（写了限流但源码无 makeLimiter → 测试抓回）。
//
// 合规定位（PLAN Route A）：本目录只收录**计算型确定性输出**端点；
// 原始行情 feeds 仅在服务端配了授权密钥时透传（fail-closed），
// B 端应消费我们计算后的结果而非再分发原始数据（见 /developers 合规段）。

// 沙箱目录条目。字段契约（守卫测试断言）：
// - id: 唯一标识
// - sandbox: true = 进 /developers 交互控制台
// - method: GET | POST
// - path: pages/api 下的路径（守卫测试核对文件存在）
// - rpc: true = body 为 JSON-RPC 2.0（仅 POST）
// - params: GET 查询参数表单（name/type/default/required/labelEn/labelZh）
// - authKind: "open" | "optional-key"（optional-key → 源码必含 MCP_API_KEY）
// - rateLimit: { env, default } | null（null → 源码必无 makeLimiter）
export const CATALOG = [
  {
    id: "mcp",
    sandbox: true,
    rpc: true,
    method: "POST",
    path: "/api/mcp",
    nameEn: "MCP JSON-RPC endpoint",
    nameZh: "MCP JSON-RPC 端点",
    summaryEn:
      "Model Context Protocol over stateless HTTP. Exposes every deterministic calculator as an AI-callable tool (tools/list, tools/call).",
    summaryZh:
      "无状态 HTTP 上的 Model Context Protocol。把全部确定性计算器暴露为 AI 可调用工具（tools/list、tools/call）。",
    params: [],
    authKind: "optional-key",
    authEnv: "MCP_API_KEY",
    rateLimit: { env: "MCP_RATE_LIMIT_PER_MIN", default: 120 },
  },
  {
    id: "marketdata",
    sandbox: true,
    method: "GET",
    path: "/api/marketdata",
    nameEn: "Market data",
    nameZh: "行情数据",
    summaryEn:
      "Candles + fundamentals + FRED macro series. Honest dataMode: live / partial / estimated — never fakes live data without a licensed key.",
    summaryZh:
      "K 线 + 基本面 + FRED 宏观系列。诚实 dataMode：live / partial / estimated——无授权密钥绝不冒充 live。",
    params: [
      { name: "symbol", type: "string", default: "SPY", required: false, labelEn: "Symbol", labelZh: "标的" },
      { name: "source", type: "string", default: "alphaVantage", required: false, labelEn: "Source", labelZh: "数据源" },
      { name: "includeFundamentals", type: "boolean", default: "false", required: false, labelEn: "Include fundamentals", labelZh: "含基本面" },
      { name: "fred", type: "string", default: "", required: false, labelEn: "FRED series (comma list)", labelZh: "FRED 系列（逗号分隔）" },
    ],
    authKind: "open",
    rateLimit: { env: "MARKETDATA_RATE_LIMIT_PER_MIN", default: 30 },
  },
  {
    id: "signals",
    sandbox: true,
    method: "GET",
    path: "/api/signals",
    nameEn: "Signal consensus",
    nameZh: "信号共识",
    summaryEn:
      "Three-engine signals sorted by win rate, with confidence intervals, assumptions and disclaimer. Always 200 with honest dataMode.",
    summaryZh:
      "按胜率排序的三引擎信号 + 置信区间 + 假设 + 免责声明。恒 200，诚实 dataMode。",
    params: [],
    authKind: "open",
    rateLimit: { env: "SIGNALS_RATE_LIMIT_PER_MIN", default: 6 },
  },
  {
    id: "strategies",
    sandbox: true,
    method: "GET",
    path: "/api/strategies",
    nameEn: "Strategy registry",
    nameZh: "策略注册表",
    summaryEn:
      "Machine-readable strategy registry (id, class, metadata) backing the backtest/compare surfaces.",
    summaryZh:
      "机读策略注册表（id、类别、元数据），回测/对比 UI 的同一份源。",
    params: [],
    authKind: "open",
    rateLimit: { env: "STRATEGIES_RATE_LIMIT_PER_MIN", default: 60 },
  },
  {
    id: "health",
    sandbox: true,
    method: "GET",
    path: "/api/health",
    nameEn: "Service health",
    nameZh: "服务健康",
    summaryEn:
      "Liveness/readiness probe with honest degraded health. No PII, no secrets.",
    summaryZh:
      "存活/就绪探针，异常时诚实降级为 health 报告。无 PII、无密钥。",
    params: [],
    authKind: "open",
    rateLimit: null,
  },
];

export function listCatalog() {
  return CATALOG;
}

export function getSandboxCatalog() {
  return CATALOG.filter((e) => e.sandbox);
}

export function getCatalogEntry(id) {
  return CATALOG.find((e) => e.id === id) || null;
}

// 纯函数：GET 查询串（跳过空值，URL 编码）。控制台与测试共用。
export function buildGetUrl(entry, values) {
  const qs = new URLSearchParams();
  for (const p of entry.params || []) {
    const v = values ? values[p.name] : undefined;
    if (v === undefined || v === null || v === "") continue;
    qs.set(p.name, String(v));
  }
  const s = qs.toString();
  return s ? `${entry.path}?${s}` : entry.path;
}

// 纯函数：MCP JSON-RPC body。method ∈ tools/list | tools/call。
export function buildRpcBody(method, toolName, argsText) {
  const body = { jsonrpc: "2.0", id: Date.now(), method };
  if (method === "tools/call") {
    let args = {};
    const trimmed = String(argsText || "").trim();
    if (trimmed) args = JSON.parse(trimmed); // 非法 JSON 由调用方 catch 并诚实报错
    body.params = { name: toolName, arguments: args };
  } else {
    body.params = {};
  }
  return body;
}

// 纯函数：curl 片段（门户复制按钮用）。origin 由调用方传入（window.location.origin）。
export function buildCurl(entry, values, origin) {
  const base = origin || "https://weacond.com";
  if (entry.rpc) {
    const body = JSON.stringify(buildRpcBody("tools/list"), null, 2);
    const hdr =
      entry.authKind === "optional-key"
        ? ` \\\n  -H 'Authorization: Bearer $MCP_API_KEY'`
        : "";
    return `curl -X POST '${base}${entry.path}'${hdr} \\\n  -H 'Content-Type: application/json' \\\n  -d '${body}'`;
  }
  return `curl -X GET '${base}${buildGetUrl(entry, values)}'`;
}