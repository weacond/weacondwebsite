"use client";

// pages/developers.js — B 端 API Sandbox / 开发者门户（波十）
//
// 三块：① 机读 API 目录（lib/apiCatalog.js 单一事实源，守卫测试防漂移）；
// ② 交互控制台（同源 fetch，GET 表单 / MCP JSON-RPC body，可选 Bearer key 仅存内存）；
// ③ 合规段（Route A：非投资建议 / 数据出处诚实 / 原始 feeds 仅服务端授权密钥透传 / 限流成本防护）。
// 约定：双语字典、诚实降级、fail-closed；控制台绝不持久化任何密钥。

import { useState } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import Link from "next/link";
import {
  listCatalog,
  getSandboxCatalog,
  buildGetUrl,
  buildRpcBody,
  buildCurl,
} from "../lib/apiCatalog.js";
import { listToolDefs } from "../lib/mcp/tools.js";

const CONTACT_EMAIL = "weacond@gmail.com";

const zh = {
  title: "开发者门户 · API Sandbox",
  subtitle:
    "把 Weacond 的确定性金融计算暴露为机读 API：交互调试、curl 片段、限流与鉴权如实标注。计算型输出，非投资建议。",
  catalogTitle: "API 目录",
  catalogHint: "每条端点的限流/鉴权字段由守卫测试对照 API 源码核对，绝不与实现漂移。",
  paramsLabel: "查询参数",
  none: "无",
  authOpen: "公开（仍限流）",
  authOptionalKey: "可选密钥：设置 MCP_API_KEY 后需 Bearer / x-api-key",
  rateTpl: "限流 {env} = {def}/min / IP",
  rateNone: "无限流（公开只读）",
  openConsole: "在控制台打开 →",
  consoleTitle: "交互控制台",
  consoleHint:
    "同源直调本部署的端点（与站内功能同一条路径）。生产 B 端用法 = 服务器到服务器 + 你的密钥。",
  keyLabel: "API 密钥（可选，仅存内存、绝不持久化）",
  runBtn: "运行",
  runningBtn: "运行中…",
  respTitle: "响应",
  statusTpl: "HTTP {status} · {ms} ms",
  errPrefix: "请求失败：",
  paramOptional: "可选",
  paramDefaultTpl: "默认 {v}",
  rpcMethodList: "tools/list（列工具）",
  rpcMethodCall: "tools/call（调工具）",
  toolLabel: "工具",
  argsLabel: "arguments（JSON）",
  argsHint: "非法 JSON 会诚实报错，绝不静默吞掉。",
  curlTitle: "curl 片段",
  copy: "复制",
  copied: "已复制",
  complianceTitle: "合规与数据出处（必读）",
  complianceIntro:
    "本平台走 Route A（SaaS + 数据 + 教育）：以下四点不是免责声明装饰，是产品边界。",
  c1: "所有输出不构成投资建议；端点响应恒带免责声明字段。",
  c2: "数据出处诚实：dataMode = live / partial / estimated，缺授权密钥绝不冒充 live。",
  c3: "原始行情 feeds 仅在服务端配置授权密钥时透传；B 端应消费我们计算后的确定性输出，而非再分发原始数据。",
  c4: "限流是成本防护（第三方配额），按 IP per-isolate 计数；生产全局限流走边缘层。",
  authTitle: "鉴权与 B 端密钥",
  authHint:
    "MCP 端点默认开放（便于 GEO 收录）；设置 MCP_API_KEY 后收口为 Bearer / x-api-key。B 端批量/商用接入请邮件联系获取密钥与数据授权说明。",
  contactTpl: "联系邮箱：{email}",
  sandboxNote: "控制台只收录只读/计算型端点；写操作（下单、支付、cron）不在沙箱面内。",
  disclaimer:
    "免责声明：本页面与 API 输出仅供教育与研究用途，不构成任何投资建议、税务或法律意见。",
};
const en = {
  title: "Developer Portal · API Sandbox",
  subtitle:
    "Weacond's deterministic finance math as machine-readable APIs: interactive console, curl snippets, rate limits and auth stated honestly. Computed output — not investment advice.",
  catalogTitle: "API catalog",
  catalogHint:
    "Every entry's rate-limit/auth fields are checked against the API source by a guard test — the catalog never drifts from the implementation.",
  paramsLabel: "Query params",
  none: "none",
  authOpen: "Open (still rate-limited)",
  authOptionalKey: "Optional key: set MCP_API_KEY to require Bearer / x-api-key",
  rateTpl: "Rate limit {env} = {def}/min per IP",
  rateNone: "No rate limit (public read-only)",
  openConsole: "Open in console →",
  consoleTitle: "Interactive console",
  consoleHint:
    "Calls this deployment same-origin (the same path the site itself uses). Production B-side usage = server-to-server + your key.",
  keyLabel: "API key (optional; memory-only, never persisted)",
  runBtn: "Run",
  runningBtn: "Running…",
  respTitle: "Response",
  statusTpl: "HTTP {status} · {ms} ms",
  errPrefix: "Request failed: ",
  paramOptional: "optional",
  paramDefaultTpl: "default {v}",
  rpcMethodList: "tools/list (list tools)",
  rpcMethodCall: "tools/call (invoke tool)",
  toolLabel: "Tool",
  argsLabel: "arguments (JSON)",
  argsHint: "Invalid JSON fails loudly — never silently swallowed.",
  curlTitle: "curl snippet",
  copy: "Copy",
  copied: "Copied",
  complianceTitle: "Compliance & data provenance (read first)",
  complianceIntro:
    "This platform runs Route A (SaaS + data + education). The four points below are product boundaries, not decorative disclaimers.",
  c1: "No output constitutes investment advice; endpoint responses always carry disclaimer fields.",
  c2: "Honest data provenance: dataMode = live / partial / estimated — never fakes live without a licensed key.",
  c3: "Raw market feeds pass through only when a licensed key is configured server-side; B-side should consume our computed deterministic output, not redistribute raw data.",
  c4: "Rate limits protect third-party quota costs; counted per IP per isolate. Global production limiting lives at the edge layer.",
  authTitle: "Auth & B-side keys",
  authHint:
    "The MCP endpoint is open by default (GEO-friendly); setting MCP_API_KEY locks it to Bearer / x-api-key. For B-side bulk/commercial access, email us for keys and data-licensing terms.",
  contactTpl: "Contact: {email}",
  sandboxNote:
    "The console only lists read-only / computed endpoints; write operations (orders, payments, cron) are outside the sandbox surface.",
  disclaimer:
    "Disclaimer: this page and API outputs are for education and research only; they are not investment, tax or legal advice.",
};

function fill(tpl, map) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (map[k] === undefined ? "" : map[k]));
}
export default function DevelopersPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const catalog = listCatalog();
  const sandbox = getSandboxCatalog();
  const toolNames = listToolDefs().map((t) => t.name);

  const [selId, setSelId] = useState(sandbox[0] ? sandbox[0].id : "");
  const [values, setValues] = useState({});
  const [apiKey, setApiKey] = useState("");
  const [rpcMethod, setRpcMethod] = useState("tools/list");
  const [rpcTool, setRpcTool] = useState(toolNames[0] || "kelly");
  const [rpcArgs, setRpcArgs] = useState("{}");
  const [resp, setResp] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState("");

  const sel = catalog.find((e) => e.id === selId) || null;
  const isSelSandbox = sel && sel.sandbox;

  async function run() {
    if (!sel) return;
    setBusy(true);
    setResp(null);
    const t0 = Date.now();
    try {
      let res;
      const headers = { Accept: "application/json" };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      if (sel.rpc) {
        const body = buildRpcBody(rpcMethod, rpcTool, rpcArgs);
        res = await fetch(sel.path, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      } else {
        res = await fetch(buildGetUrl(sel, values), { headers });
      }
      const text = await res.text();
      let pretty = text;
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        /* 非 JSON 响应原样展示（诚实） */
      }
      setResp({ status: res.status, ms: Date.now() - t0, text: pretty, isErr: !res.ok });
    } catch (e) {
      setResp({
        status: 0,
        ms: Date.now() - t0,
        text: L.errPrefix + (e && e.message ? e.message : String(e)),
        isErr: true,
      });
    } finally {
      setBusy(false);
    }
  }

  function copySnippet(id, text) {
    try {
      navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(""), 1500);
    } catch {
      /* 剪贴板不可用（非 https / 权限）时静默，片段仍可见可手选 */
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Head>
        <title>{L.title}</title>
      </Head>
      <SeoHead title={L.title} description={L.subtitle} path="/developers" />
      <Navbar />
      <main className="flex-1 max-w-5xl mx-auto px-4 py-10 w-full">
        <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
        <p className="text-sm opacity-80 mb-8">{L.subtitle}</p>

        <p
          role="note"
          className="mb-8 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm"
        >
          {L.disclaimer}
        </p>

        <section className="mb-10">
          <h2 className="text-xl font-semibold mb-1">{L.catalogTitle}</h2>
          <p className="text-xs opacity-70 mb-4">{L.catalogHint}</p>
          <div className="grid gap-4 md:grid-cols-2">
            {catalog.map((e) => (
              <article
                key={e.id}
                className="rounded-lg border border-gray-300 dark:border-gray-700 p-4"
              >
                <header className="flex items-center gap-2 mb-2">
                  <span className="rounded bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 px-2 py-0.5 text-xs font-mono">
                    {e.method}
                  </span>
                  <code className="text-sm font-mono">{e.path}</code>
                </header>
                <h3 className="font-medium mb-1">
                  {lang === "en" ? e.nameEn : e.nameZh}
                </h3>
                <p className="text-xs opacity-80 mb-2">
                  {lang === "en" ? e.summaryEn : e.summaryZh}
                </p>
                <ul className="text-xs space-y-1 mb-3">
                  <li>
                    <span className="opacity-70">{L.paramsLabel}:</span>{" "}
                    {e.params && e.params.length
                      ? e.params
                          .map((p) => `${p.name}${p.required ? "" : ` (${L.paramOptional})`}`)
                          .join(", ")
                      : L.none}
                  </li>
                  <li>{e.authKind === "optional-key" ? L.authOptionalKey : L.authOpen}</li>
                  <li>
                    {e.rateLimit
                      ? fill(L.rateTpl, { env: e.rateLimit.env, def: e.rateLimit.default })
                      : L.rateNone}
                  </li>
                </ul>
                {e.sandbox ? (
                  <button
                    type="button"
                    className="text-sm underline"
                    onClick={() => {
                      setSelId(e.id);
                      setValues({});
                      setResp(null);
                    }}
                  >
                    {L.openConsole}
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        </section>
        {sel && isSelSandbox ? (
          <section className="mb-10 rounded-lg border border-gray-300 dark:border-gray-700 p-4">
            <h2 className="text-xl font-semibold mb-1">{L.consoleTitle}</h2>
            <p className="text-xs opacity-70 mb-1">{L.consoleHint}</p>
            <p className="text-xs opacity-70 mb-4">{L.sandboxNote}</p>

            <label className="block text-xs mb-4">
              {L.keyLabel}
              <input
                type="password"
                className="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 bg-transparent px-2 py-1 font-mono"
                value={apiKey}
                onChange={(ev) => setApiKey(ev.target.value)}
                autoComplete="off"
              />
            </label>

            {sel.rpc ? (
              <div className="mb-4 grid gap-3 md:grid-cols-2">
                <label className="text-xs">
                  JSON-RPC method
                  <select
                    className="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 bg-transparent px-2 py-1"
                    value={rpcMethod}
                    onChange={(ev) => setRpcMethod(ev.target.value)}
                  >
                    <option value="tools/list">{L.rpcMethodList}</option>
                    <option value="tools/call">{L.rpcMethodCall}</option>
                  </select>
                </label>
                {rpcMethod === "tools/call" ? (
                  <>
                    <label className="text-xs">
                      {L.toolLabel}
                      <select
                        className="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 bg-transparent px-2 py-1 font-mono"
                        value={rpcTool}
                        onChange={(ev) => setRpcTool(ev.target.value)}
                      >
                        {toolNames.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs md:col-span-2">
                      {L.argsLabel}
                      <textarea
                        className="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 bg-transparent px-2 py-1 font-mono text-xs"
                        rows={3}
                        value={rpcArgs}
                        onChange={(ev) => setRpcArgs(ev.target.value)}
                      />
                      <span className="opacity-70">{L.argsHint}</span>
                    </label>
                  </>
                ) : null}
              </div>
            ) : (
              <div className="mb-4 grid gap-3 md:grid-cols-2">
                {(sel.params || []).map((p) => (
                  <label key={p.name} className="text-xs">
                    {p.name}
                    {p.required ? "" : ` (${L.paramOptional})`}
                    {p.default ? ` · ${fill(L.paramDefaultTpl, { v: p.default })}` : ""}
                    <input
                      className="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 bg-transparent px-2 py-1 font-mono"
                      value={values[p.name] ?? ""}
                      onChange={(ev) =>
                        setValues((prev) => ({ ...prev, [p.name]: ev.target.value }))
                      }
                    />
                  </label>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={run}
              className="rounded-md bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {busy ? L.runningBtn : L.runBtn}
            </button>

            {resp ? (
              <div className="mt-4">
                <h3 className="text-sm font-medium mb-1">{L.respTitle}</h3>
                <p
                  className={`text-xs font-mono mb-2 ${
                    resp.isErr
                      ? "text-red-600 dark:text-red-400"
                      : "text-green-700 dark:text-green-400"
                  }`}
                >
                  {fill(L.statusTpl, { status: resp.status, ms: resp.ms })}
                </p>
                <pre className="rounded border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 p-3 text-xs overflow-x-auto max-h-96">
                  {resp.text}
                </pre>
              </div>
            ) : null}
          </section>
        ) : null}
        <section className="mb-10">
          <h2 className="text-xl font-semibold mb-1">{L.curlTitle}</h2>
          <div className="grid gap-3">
            {catalog.map((e) => {
              const snippet = buildCurl(
                e,
                values,
                typeof window !== "undefined" ? window.location.origin : ""
              );
              return (
                <div
                  key={e.id}
                  className="rounded border border-gray-300 dark:border-gray-700 p-3"
                >
                  <div className="flex items-center justify-between mb-1">
                    <code className="text-xs font-mono opacity-70">
                      {e.method} {e.path}
                    </code>
                    <button
                      type="button"
                      className="text-xs underline"
                      onClick={() => copySnippet(e.id, snippet)}
                    >
                      {copiedId === e.id ? L.copied : L.copy}
                    </button>
                  </div>
                  <pre className="text-xs overflow-x-auto">{snippet}</pre>
                </div>
              );
            })}
          </div>
        </section>

        <section className="mb-10 rounded-lg border border-gray-300 dark:border-gray-700 p-4">
          <h2 className="text-xl font-semibold mb-1">{L.complianceTitle}</h2>
          <p className="text-xs opacity-70 mb-3">{L.complianceIntro}</p>
          <ol className="list-decimal list-inside text-sm space-y-2">
            <li>{L.c1}</li>
            <li>{L.c2}</li>
            <li>{L.c3}</li>
            <li>{L.c4}</li>
          </ol>
          <h3 className="text-sm font-semibold mt-4 mb-1">{L.authTitle}</h3>
          <p className="text-xs opacity-80 mb-2">{L.authHint}</p>
          <p className="text-xs">
            <Link className="underline" href={`mailto:${CONTACT_EMAIL}`}>
              {fill(L.contactTpl, { email: CONTACT_EMAIL })}
            </Link>
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}