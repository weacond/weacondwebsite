// tests/smoke.test.mjs — scripts/smoke.mjs 纯逻辑 + 编排回归测试（全部用 mock fetch，绝不触网）
//
// 锁死：路由清单单一事实源 / 状态归类（含护栏 401|403）/ URL 拼接 / base 解析 / 过滤 /
// 结论归约 / 退出码 / runSmoke 编排（全过 / 有失败 / 探不到 / dry 不联网）。
// 防「新增关键路由忘记进冒烟」类静默漂移。
import test from "node:test";
import assert from "node:assert/strict";
import {
  SMOKE_ROUTES,
  expectedStatuses,
  classifyRoute,
  routeUrl,
  resolveBase,
  filterRoutes,
  smokeVerdict,
  exitCodeFor,
  renderHuman,
  runSmoke,
} from "../scripts/smoke.mjs";

// ── SMOKE_ROUTES 单一事实源 ──
test("SMOKE_ROUTES：结构合法 + 关键路由在列（防漂移）", () => {
  assert.ok(SMOKE_ROUTES.length >= 15, "至少覆盖 15 条关键路由");
  for (const r of SMOKE_ROUTES) {
    assert.ok(typeof r.path === "string" && r.path.startsWith("/"), `path 须绝对：${r.path}`);
    assert.ok(["page", "api", "guard"].includes(r.group), `group 非法：${r.group}`);
    assert.ok(r.expect != null, `expect 不可缺：${r.path}`);
  }
  const paths = SMOKE_ROUTES.map((r) => r.path);
  // 防漂移锚点：这几条必须永远在清单里。
  for (const must of ["/", "/api/health", "/api/launch-check", "/strategies", "/api/strategies", "/terms", "/api/admin/privacy"]) {
    assert.ok(paths.includes(must), `关键路由 ${must} 必须在冒烟清单`);
  }
  assert.equal(new Set(paths).size, paths.length, "路由不得重复");
});

test("护栏路由：匿名 /api/admin/* 期望被拒（[401,403]），非 200", () => {
  const guard = SMOKE_ROUTES.find((r) => r.group === "guard");
  assert.ok(guard, "应至少有一条护栏路由");
  const want = expectedStatuses(guard);
  assert.ok(want.has(401) && want.has(403), "护栏应接受 401|403");
  assert.ok(!want.has(200), "护栏绝不把 200 判为通过（匿名进后台是坏信号）");
});

// ── expectedStatuses / classifyRoute ──
test("expectedStatuses：数字 / 数组 / 缺省(200) 归一化", () => {
  assert.deepEqual([...expectedStatuses({ expect: 200 })], [200]);
  assert.deepEqual([...expectedStatuses({ expect: [401, 403] })].sort(), [401, 403]);
  assert.deepEqual([...expectedStatuses({})], [200]); // 缺省 200
  assert.deepEqual([...expectedStatuses({ expect: "200" })], [200]); // 字符串可转
});

test("classifyRoute：命中 / 未命中 / 护栏", () => {
  assert.equal(classifyRoute({ path: "/x", expect: 200 }, 200).ok, true);
  assert.equal(classifyRoute({ path: "/x", expect: 200 }, 500).ok, false);
  const g = { path: "/api/admin/privacy", group: "guard", note: "g", expect: [401, 403] };
  assert.equal(classifyRoute(g, 401).ok, true);
  assert.equal(classifyRoute(g, 403).ok, true);
  assert.equal(classifyRoute(g, 200).ok, false); // 匿名进后台 → 失败
  assert.equal(classifyRoute(g, 500).ok, false);
});

// ── routeUrl ──
test("routeUrl：取 origin + 拼 path，忽略 base 的 query/hash", () => {
  assert.equal(routeUrl("https://x.pages.dev", { path: "/api/health" }), "https://x.pages.dev/api/health");
  assert.equal(routeUrl("https://x.pages.dev/old?q=1#h", { path: "/y" }), "https://x.pages.dev/y");
  assert.equal(routeUrl("http://localhost:3000", { path: "/z" }), "http://localhost:3000/z");
  assert.throws(() => routeUrl("not-a-url", { path: "/x" }));
  assert.throws(() => routeUrl("", { path: "/x" }));
});

// ── resolveBase ──
test("resolveBase：--url > 位置 URL > env 回退", () => {
  assert.equal(resolveBase({ argv: ["--url", "https://a.dev"], env: {} }), "https://a.dev");
  assert.equal(resolveBase({ argv: ["https://b.dev", "--json"], env: {} }), "https://b.dev");
  assert.equal(resolveBase({ argv: ["--json"], env: { PAGES_URL: "https://p.dev" } }), "https://p.dev");
  assert.equal(resolveBase({ argv: [], env: { CF_PAGES_URL: "https://cf.dev" } }), "https://cf.dev");
  assert.equal(resolveBase({ argv: [], env: { DEPLOY_URL: "https://d.dev" } }), "https://d.dev");
  assert.equal(resolveBase({ argv: [], env: {} }), null);
});
// ── filterRoutes / smokeVerdict / exitCodeFor ──
test("filterRoutes：按 group 过滤 / 缺省全跑", () => {
  const api = filterRoutes(SMOKE_ROUTES, "api");
  assert.ok(api.length >= 5 && api.every((r) => r.group === "api"));
  assert.equal(filterRoutes(SMOKE_ROUTES, undefined).length, SMOKE_ROUTES.length);
  assert.equal(filterRoutes(SMOKE_ROUTES, "nope").length, 0);
});

test("smokeVerdict：全过 / 有失败 / 探不到 优先级", () => {
  const ok = smokeVerdict([{ ok: true, status: 200 }, { ok: true, status: 200 }]);
  assert.equal(ok.level, "ok");
  const failed = smokeVerdict([{ ok: true, status: 200 }, { ok: false, status: 500 }]);
  assert.equal(failed.level, "failed");
  assert.equal(failed.failed.length, 1);
  const unreach = smokeVerdict([{ ok: false, status: null, unreachable: true }]);
  assert.equal(unreach.level, "unreachable");
  // 探不到优先于失败（即使同时存在）
  const mixed = smokeVerdict([
    { ok: false, status: 500 },
    { ok: false, status: null, unreachable: true },
  ]);
  assert.equal(mixed.level, "unreachable");
});

test("exitCodeFor：ok→0 / failed→1 / unreachable→2", () => {
  assert.equal(exitCodeFor({ level: "ok" }), 0);
  assert.equal(exitCodeFor({ level: "failed" }), 1);
  assert.equal(exitCodeFor({ level: "unreachable" }), 2);
});

// ── renderHuman：绝不回显密钥，只打印 path/status ──
test("renderHuman：含 base + 结论，不含任何密钥字样", () => {
  const results = [
    { path: "/", group: "page", note: "首页", status: 200, want: [200], ok: true },
    { path: "/api/admin/privacy", group: "guard", note: "g", status: 401, want: [401, 403], ok: true },
  ];
  const lines = renderHuman("https://x.dev", results, smokeVerdict(results));
  const text = lines.join("\n");
  assert.match(text, /https:\/\/x\.dev/);
  assert.match(text, /全部 2 条/);
  assert.doesNotMatch(text, /token|secret|key|bearer/i);
});

// ── runSmoke 编排（mock fetch，不联网）──
test("runSmoke：全 200 → ok + exitCode 0", async () => {
  const fetchImpl = async () => ({ status: 200 });
  const out = await runSmoke({ routes: filterRoutes(SMOKE_ROUTES, "api"), base: "https://x.dev", fetchImpl });
  assert.equal(out.verdict.level, "ok");
  assert.equal(out.exitCode, 0);
});

test("runSmoke：某路由 500 → failed + exitCode 1（且定位到该路由）", async () => {
  const fetchImpl = async (url) => ({ status: url.endsWith("/api/sitemap") ? 500 : 200 });
  const out = await runSmoke({ routes: filterRoutes(SMOKE_ROUTES, "api"), base: "https://x.dev", fetchImpl });
  assert.equal(out.verdict.level, "failed");
  assert.equal(out.exitCode, 1);
  assert.deepEqual(out.verdict.failed.map((r) => r.path), ["/api/sitemap"]);
});

test("runSmoke：护栏 200 → 判失败（证 fail-closed 失效是坏信号）", async () => {
  const fetchImpl = async () => ({ status: 200 }); // 后台对匿名也 200 = 守卫漏了
  const out = await runSmoke({ routes: filterRoutes(SMOKE_ROUTES, "guard"), base: "https://x.dev", fetchImpl });
  assert.equal(out.verdict.level, "failed");
  assert.equal(out.exitCode, 1);
});

test("runSmoke：fetch 抛错 → unreachable + exitCode 2", async () => {
  const fetchImpl = async () => {
    throw new Error("ECONNREFUSED");
  };
  const out = await runSmoke({ routes: SMOKE_ROUTES.slice(0, 1), base: "https://x.dev", fetchImpl });
  assert.equal(out.verdict.level, "unreachable");
  assert.equal(out.exitCode, 2);
});

test("runSmoke：--dry 不联网（fetchImpl 不被调用）", async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return { status: 200 };
  };
  const out = await runSmoke({ routes: SMOKE_ROUTES, base: "https://x.dev", fetchImpl, dry: true });
  assert.equal(called, false, "dry 不得触网");
  assert.equal(out.dry, true);
  assert.ok(out.results.every((r) => r.ok === null && r.dry === true));
});

