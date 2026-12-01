// tests/edgeRes.guard.test.mjs — Cloudflare Edge 适配层回归守卫
//
// 背景（真实高价值盲区）：lib/edge-res.js 的 toEdge() 把"Node 风格 res.status().json()"包装成
// Cloudflare Edge 可运行的 new Response——它是【全站所有 edge API 路由】的命脉（被 30+ 路由 import），
// 但此前【0 直接测试】。若未来有人改坏 toEdge（删掉 204/205/304 无体分支、改坏镜像、读体逻辑出错），
// 会让整站 API 路由 500，而各路由行为测试只断言"业务返回"，未必直接锁死 edge-res 的包装不变量。
// 本守卫直接锁定 toEdge + readJsonBody 的关键不变量，把"全站 edge 命脉"回归防护永久锁死。
//
// 不变量：
//   ① toEdge 返回 async；handler 用 status().json() → 返回 new Response（status/headers/body 透传）。
//   ② handler 已自行 return Web Response → 直接采用，不二次包装。
//   ③ 无体状态码 204/205/304 → new Response(null)（Cloudflare 对带 body 的 204 会报错）。
//   ④ json() 自动补 Content-Type；send() 走文本；redirect() 设 Location + 状态码。
//   ⑤ setHeader/setHeaders 镜像到"坏" passedRes 时 safe() 静默吞错，绝不抛、绝不阻断返回。
//   ⑥ readJsonBody：Web 流(req.json())/Node 对象/Node 字符串/非法 JSON/无 req → 正确解析或 {}，绝不抛。
//   ⑦ 反例自检：删除"204 无体强制"会让 204 带 body（Cloudflare 拒）→ 守卫必须捕获。
import { test } from "node:test";
import assert from "node:assert/strict";
import { toEdge, readJsonBody } from "../lib/edge-res.js";

// 构造 Cloudflare 风格的"坏" res（无 status/json/setHeader 能力），验证 toEdge 内部 fake res 兜底。
function brokenRes() {
  return { headers: {}, statusCode: undefined, body: undefined };
}
// 构造 Node 风格 mock res（toEdge 镜像目标，验证既有测试断言口径不变）。
function nodeRes() {
  const r = { statusCode: 200, headers: {}, body: undefined };
  r.status = (c) => ((r.statusCode = c), r);
  r.json = (o) => ((r.body = o), r);
  r.setHeader = (k, v) => ((r.headers[k] = v), r);
  r.setHeaders = (o) => Object.assign(r.headers, o || {});
  r.send = (t) => ((r.body = t), r);
  r.redirect = (c, l) => ((r.statusCode = c), (r.redirectLocation = l), r);
  return r;
}

// ①
test("toEdge：handler 用 status().json() → 返回 new Response，status/headers/body 透传", async () => {
  const handler = async (_req, res) => res.status(201).setHeader("X-A", "1").json({ ok: true, n: 5 });
  const wrapped = toEdge(handler);
  assert.equal(typeof wrapped, "function");
  const out = await wrapped({}, brokenRes());
  assert.ok(out instanceof Response, "toEdge 必须返回 Web 标准 Response（Cloudflare 实际使用的）");
  assert.equal(out.status, 201);
  const ct = out.headers.get("content-type") || out.headers.get("Content-Type");
  assert.match(ct || "", /application\/json/);
  assert.equal(out.headers.get("X-A") || out.headers.get("x-a"), "1");
  assert.deepEqual(JSON.parse(await out.text()), { ok: true, n: 5 });
});

// ②
test("toEdge：handler 已 return Web Response → 直接采用，不二次包装", async () => {
  const handler = async () => new Response("raw-body", { status: 200, headers: { "x-y": "z" } });
  const out = await toEdge(handler)({}, brokenRes());
  assert.ok(out instanceof Response);
  assert.equal(out.status, 200);
  assert.equal(await out.text(), "raw-body");
  assert.equal(out.headers.get("x-y") || out.headers.get("X-Y"), "z");
});

// ③
test("toEdge：204/205/304 无体状态码 → 不带 body（Cloudflare 对带 body 的 204 会报错）", async () => {
  for (const code of [204, 205, 304]) {
    const handler = async (_req, res) => res.status(code).json({ ignored: true }); // 即使 handler 设了 body
    const out = await toEdge(handler)({}, brokenRes());
    assert.equal(out.status, code);
    assert.equal(await out.text(), "", `状态码 ${code} 必须强制空 body（Cloudflare 兼容）`);
  }
});

// ④
test("toEdge：json() 自动补 Content-Type；send() 走文本；redirect() 设 Location+状态码", async () => {
  const j = await toEdge(async (_r, res) => res.json({ a: 1 }))({}, brokenRes());
  assert.match(j.headers.get("content-type") || j.headers.get("Content-Type") || "", /application\/json/);

  const s = await toEdge(async (_r, res) => res.status(200).send("plain text"))({}, brokenRes());
  assert.equal(await s.text(), "plain text");

  const r = await toEdge(async (_r, res) => res.redirect(302, "/next"))({}, brokenRes());
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("Location") || r.headers.get("location"), "/next");
});

// ⑤
test("toEdge：镜像到「写入即抛」的 passedRes 时 safe() 静默吞错，绝不抛、返回仍正确", async () => {
  // 构造一个「任何写入都抛」的 res：模拟 Cloudflare 真实 res 不支持 Node 风格写入的场景。
  // 关键：toEdge 用内部 fake res 累积，镜像失败绝不影响返回的 new Response。
  const throwing = Object.create(null);
  Object.defineProperty(throwing, "statusCode", { set() { throw new Error("edge write failed"); } });
  Object.defineProperty(throwing, "headers", { get() { throw new Error("edge write failed"); }, set() {} });

  let out;
  let threw = false;
  try {
    out = await toEdge(async (_r, res) => res.status(200).json({ ok: 1 }))(null, throwing);
  } catch (_e) {
    threw = true;
  }
  assert.equal(threw, false, "镜像到坏 res 不应向上抛出（safe 兜底）");
  assert.ok(out instanceof Response, "即使 passedRes 全坏，toEdge 仍返回正确 new Response");
  assert.equal(out.status, 200);
  assert.deepEqual(JSON.parse(await out.text()), { ok: 1 });
});

// ⑥
test("readJsonBody：Web 流/Node 对象/Node 字符串/非法 JSON/无 req → 正确解析或 {}，绝不抛", async () => {
  // Web 风格：有 .json()
  const web = { json: async () => ({ a: 1 }) };
  assert.deepEqual(await readJsonBody(web), { a: 1 });
  // Web 风格非法：json() 抛 → {}
  const webBad = { json: async () => { throw new Error("bad json"); } };
  assert.deepEqual(await readJsonBody(webBad), {});
  // Node 对象
  assert.deepEqual(await readJsonBody({ body: { b: 2 } }), { b: 2 });
  // Node 字符串 → JSON.parse
  assert.deepEqual(await readJsonBody({ body: '{"c":3}' }), { c: 3 });
  // 非法字符串 → {}
  assert.deepEqual(await readJsonBody({ body: "{not json" }), {});
  // 空 body / 无 req → {}
  assert.deepEqual(await readJsonBody({ body: undefined }), {});
  assert.deepEqual(await readJsonBody(null), {});
  // Web 流返回非对象 → {}
  assert.deepEqual(await readJsonBody({ json: async () => 42 }), {});
});

// ⑦ 反例自检：证明 204/205/304「无体强制」分支必要
test("守卫有效性：带 body 的 204 会让 new Response 抛错——正是 toEdge 无体分支存在的原因", () => {
  // Cloudflare/undici 拒绝 204 带 body：若删掉 toEdge 的 204/205/304 分支，handler 的 .json() 累积的
  // body 会被透传给 new Response → 抛 "Invalid response status code 204" → 全站该路由 500。
  // 故该分支不可删；本断言锁死这一「带 body 的 204 必抛」事实，作为反例自检。
  assert.throws(
    () => new Response(JSON.stringify({ x: 1 }), { status: 204 }),
    /Invalid response status/i,
    "204 带 body 必抛——toEdge 的无体强制分支正是为此而设，删之即回归",
  );
  // 反向：204 空 body 合法
  assert.doesNotThrow(() => new Response(null, { status: 204 }), "204 空 body 合法");
});

