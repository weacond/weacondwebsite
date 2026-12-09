// tests/apiCatalog.guard.test.mjs — B 端 API 沙箱目录契约守卫（波十）
//
// 锁死四件事：
// ① 目录每条 path 在 pages/api 下真实存在（端点漂移即抓回）；
// ② rateLimit / authKind 字段与 API 源码一致（扫描源码核对 makeLimiter / MCP_API_KEY）；
// ③ 纯函数契约（buildGetUrl 编码与跳空 / buildRpcBody JSON-RPC 形状 / buildCurl）；
// ④ /developers 门户单一事实源（import lib/apiCatalog）+ 双语免责声明恒在。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  CATALOG,
  getSandboxCatalog,
  getCatalogEntry,
  buildGetUrl,
  buildRpcBody,
  buildCurl,
} from "../lib/apiCatalog.js";

const ROOT = join(process.cwd(), ".");
// catalog path 已含 /api 前缀（与门户 fetch 同一口径），故拼在 pages/ 下。
const src = (path) => readFileSync(join(ROOT, "pages", `${path}.js`), "utf8");
const pageSrc = readFileSync(join(ROOT, "pages/developers.js"), "utf8");

test("① catalog paths exist under pages/api", () => {
  for (const e of CATALOG) {
    assert.ok(
      existsSync(join(ROOT, "pages", `${e.path}.js`)),
      `catalog ${e.id}: pages${e.path}.js missing`
    );
    assert.ok(["GET", "POST"].includes(e.method), `${e.id}: bad method ${e.method}`);
    for (const k of ["nameEn", "nameZh", "summaryEn", "summaryZh"]) {
      assert.ok(typeof e[k] === "string" && e[k].length > 0, `${e.id}: ${k} empty`);
    }
  }
  const ids = CATALOG.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate catalog ids");
});

test("② rateLimit/auth fields match API source (single-source honesty)", () => {
  for (const e of CATALOG) {
    const code = src(e.path);
    if (e.rateLimit) {
      assert.ok(
        code.includes(e.rateLimit.env),
        `${e.id}: claims rateLimit env ${e.rateLimit.env} but source lacks it`
      );
      assert.ok(code.includes("makeLimiter"), `${e.id}: source lacks makeLimiter`);
    } else {
      assert.ok(
        !code.includes("makeLimiter"),
        `${e.id}: rateLimit:null but source has makeLimiter`
      );
    }
    if (e.authKind === "optional-key") {
      assert.ok(
        code.includes(e.authEnv || "MCP_API_KEY"),
        `${e.id}: authKind optional-key but source lacks key env`
      );
    }
  }
});

test("③ sandbox entries are console-safe (GET or JSON-RPC POST)", () => {
  for (const e of getSandboxCatalog()) {
    assert.ok(
      e.method === "GET" || (e.method === "POST" && e.rpc),
      `${e.id}: sandbox entry must be GET or rpc POST`
    );
  }
  assert.ok(getSandboxCatalog().length >= 4, "sandbox catalog too small to be useful");
  assert.ok(getCatalogEntry("mcp"), "mcp entry missing");
  assert.ok(getCatalogEntry("nope") === null, "unknown id must return null");
});

test("③b buildGetUrl / buildRpcBody / buildCurl contracts", () => {
  const md = getCatalogEntry("marketdata");
  assert.equal(buildGetUrl(md, {}), md.path, "empty values → bare path");
  assert.equal(
    buildGetUrl(md, { symbol: "SPY", fred: "" }),
    "/api/marketdata?symbol=SPY",
    "empty values skipped"
  );
  assert.equal(
    buildGetUrl(md, { symbol: "BRK.B" }),
    "/api/marketdata?symbol=BRK.B",
    "dots preserved"
  );
  const enc = buildGetUrl(md, { symbol: "A B" });
  assert.ok(enc.includes("symbol=A+B") || enc.includes("symbol=A%20B"), "space encoded");

  const list = buildRpcBody("tools/list");
  assert.equal(list.jsonrpc, "2.0");
  assert.equal(list.method, "tools/list");
  assert.deepEqual(list.params, {});
  const call = buildRpcBody("tools/call", "kelly", '{"winRate":0.55,"odds":1}');
  assert.equal(call.params.name, "kelly");
  assert.deepEqual(call.params.arguments, { winRate: 0.55, odds: 1 });
  const emptyArgs = buildRpcBody("tools/call", "kelly", "  ");
  assert.deepEqual(emptyArgs.params.arguments, {}, "blank args → {}");
  assert.throws(() => buildRpcBody("tools/call", "kelly", "{bad json"), "bad JSON throws");

  const curl = buildCurl(md, { symbol: "SPY" }, "http://localhost:3000");
  assert.ok(curl.startsWith("curl -X GET 'http://localhost:3000/api/marketdata?symbol=SPY'"));
  const curlRpc = buildCurl(getCatalogEntry("mcp"), {}, "");
  assert.ok(curlRpc.includes("curl -X POST 'https://weacond.com/api/mcp'"));
  assert.ok(curlRpc.includes("Bearer $MCP_API_KEY"), "rpc curl carries key placeholder");
  assert.ok(!curlRpc.includes("sk_"), "no real key material in snippets");
});

test("④ portal uses single source + bilingual disclaimer always present", () => {
  assert.ok(
    pageSrc.includes('from "../lib/apiCatalog.js"'),
    "developers page must import lib/apiCatalog (single source)"
  );
  assert.ok(
    pageSrc.includes("不构成投资建议") &&
      pageSrc.includes("No output constitutes investment advice"),
    "disclaimer must exist in both languages"
  );
  assert.ok(pageSrc.includes("getSandboxCatalog") || pageSrc.includes("listCatalog"));
});