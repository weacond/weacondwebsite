// tests/pushSender.test.mjs — lib/pushSender.js（VAPID Web Push 发送器，自门控 + 纯原语）
//
// 覆盖策略（诚实分层）：
//   - 纯原语（确定性，可 CI 验）：vapidBase64Url / buildJwsHeader / vapidAud / assembleAuthorization / hkdfSha256。
//   - 自门控（确定性，可 CI 验）：sendWebPush 缺 endpoint / 缺 VAPID / 坏密钥 → { ok:false, skipped:true, reason }。
//   - 发送路径（Node 18+ 有 globalThis.crypto.subtle）：真 P-256 密钥对 + 注入假 fetch，跑通
//     ECDH 协商 + HKDF + AES-128-GCM 加密 + VAPID ES256 签名 + 传输，断言 happy(201)/410/400/异常/无传输。
//     这组用例是【回归护栏】——它直接钉死过两个曾使 Web Push「永不送达」的 bug：
//       (1) ECDSA 密钥被喂给 ECDH deriveBits（须独立 ECDH 上下文）；(2) 不可 extractable 的私钥致 exportKey 公钥失败。
//
// ⚠️ 诚实边界：端到端「浏览器能否解密 + 收到通知」需真实订阅端点 + 通知权限，CI 无法覆盖；
// 本测试保证「自门控正确 + 纯原语正确 + 加密/签名/传输结构正确」，不声称真实送达成功。
import { test } from "node:test";
import assert from "node:assert/strict";
import { __test, sendWebPush, makeVapidSender, __setTestOverrides } from "../lib/pushSender.js";

const { vapidBase64Url, buildJwsHeader, vapidAud, assembleAuthorization, hkdfSha256 } = __test;

test("vapidBase64Url: 无 +/=/ 且与 Node 标准 base64 仅差字符映射", () => {
  const bytes = new Uint8Array([251, 255, 191, 0, 65, 66, 67, 254, 128]);
  const out = vapidBase64Url(bytes);
  assert.ok(!out.includes("+") && !out.includes("/") && !out.includes("="), "url-base64 不含 +/=/");
  // 对照 Node 标准 base64：应仅差字符映射 + 去 padding
  const std = Buffer.from(bytes).toString("base64");
  assert.equal(out, std.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
});

test("vapidBase64Url: 空 / 非字节数组 → 空串（不抛）", () => {
  assert.equal(vapidBase64Url(new Uint8Array(0)), "");
  assert.equal(vapidBase64Url(undefined), "");
});

test("buildJwsHeader: 字段齐 + uat 取整 + aud 透传", () => {
  const h = buildJwsHeader({ aud: "fcm.googleapis.com", uat: 1234567890.7 });
  assert.equal(h.alg, "ES256");
  assert.equal(h.crv, "P-256");
  assert.equal(h.aud, "fcm.googleapis.com");
  assert.equal(h.uat, 1234567890, "uat 应 Math.floor 取整");
  assert.equal(h.typ, "JWT");
});

test("vapidAud: 取 host（去 scheme）；非法 URL → 空串", () => {
  assert.equal(vapidAud("https://fcm.googleapis.com/fcm/send/x"), "fcm.googleapis.com");
  assert.equal(vapidAud("not-a-url"), "");
  assert.equal(vapidAud(""), "");
});

test("assembleAuthorization: 输出 vapid t=..; s=..; k=.. 三段 + url-base64", () => {
  const header = { typ: "JWT", alg: "ES256", crv: "P-256", aud: "host", uat: 1 };
  const auth = assembleAuthorization({ header, signature: new Uint8Array([1, 2, 3]), pubJwk: { kty: "EC", crv: "P-256", x: "aa", y: "bb" } });
  assert.ok(auth.startsWith("vapid t="));
  assert.ok(auth.includes("; s="));
  assert.ok(auth.includes("; k="));
  for (const seg of auth.replace(/^vapid /, "").split("; ")) {
    const val = seg.split("=")[1];
    assert.ok(!val.includes("+") && !val.includes("/") && !val.includes("="), "url-base64 无标准字符");
  }
});

test("hkdfSha256: 确定性（同输入同输出）+ 不同 info 不同派生", async () => {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) return; // 无 crypto 环境跳过（不假装通过）
  const ikm = new TextEncoder().encode("shared-secret-32-bytes-xxxxxxx");
  const salt = new TextEncoder().encode("auth-secret-16by");
  const info = new TextEncoder().encode("Web Push: info");
  const a = await hkdfSha256(subtle, ikm, salt, info, 16);
  const b = await hkdfSha256(subtle, ikm, salt, info, 16);
  assert.deepEqual(Array.from(a), Array.from(b), "同输入应确定性一致");
  assert.equal(a.length, 16, "输出长度 = L");
  const c = await hkdfSha256(subtle, ikm, salt, new TextEncoder().encode("Web Push: auth"), 32);
  assert.notDeepEqual(Array.from(a), Array.from(c).slice(0, 16), "不同 info 应不同派生");
});

test("sendWebPush: 缺 endpoint → skipped:no_endpoint", async () => {
  const r = await sendWebPush({ keys: {} }, {}, { vapidPrivateKey: "x", vapidSubject: "mailto:a@b.com" });
  assert.equal(r.ok, false);
  assert.equal(r.skipped, true);
  assert.equal(r.reason, "no_endpoint");
});

test("sendWebPush: 缺 VAPID → skipped:no_vapid", async () => {
  const r = await sendWebPush({ endpoint: "https://fcm/x", keys: {} }, {}, {});
  assert.equal(r.ok, false);
  assert.equal(r.skipped, true);
  assert.equal(r.reason, "no_vapid");
});

test("sendWebPush: 绝不抛（坏密钥/坏端点也自门控返回对象）", async () => {
  const r = await sendWebPush({ endpoint: "https://fcm/x", keys: {} }, {}, { vapidPrivateKey: "not-a-key", vapidSubject: "mailto:a@b.com" });
  assert.equal(typeof r, "object");
  assert.equal(r.ok, false);
});

test("makeVapidSender: 返回 send 函数 + 缺 VAPID 自门控", async () => {
  const send = makeVapidSender("", "mailto:a@b.com");
  assert.equal(typeof send, "function");
  const r = await send({ endpoint: "https://fcm/x", keys: {} }, {});
  assert.equal(r.ok, false);
  assert.equal(r.skipped, true);
});

// ── 发送路径（经 __setTestOverrides({ fetch }) 注入假 fetch，确定性端到端；不触网、不声称送达）──
// 用真实 P-256 密钥对跑通 ECDH + HKDF + AES-128-GCM + VAPID ES256 签名 + 传输调用，断言结构正确。
// （替换原「真密钥走 crypto 不崩」测试——那个发起真实网络 fetch，是潜在 flaky 点。）

const CRYPTO = (typeof globalThis !== "undefined" && globalThis.crypto) || null;
const canCrypto = !!(CRYPTO && CRYPTO.subtle);
const SUBJECT = "mailto:alerts@weacond.com";

// 假 fetch：记录调用、返回可控状态；绝不触网
function makeFakeFetch(status = 201) {
  let captured = null;
  const fn = async (url, init) => {
    captured = { url, init };
    return { ok: status < 400, status };
  };
  fn.captured = () => captured;
  return fn;
}

// 生成真 VAPID 私钥(JWK) + 合法订阅（p256dh=0x04||X||Y 65 字节，auth=16 字节）
async function makeCryptoFixture() {
  const { publicKey } = await CRYPTO.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const raw = new Uint8Array(await CRYPTO.subtle.exportKey("raw", publicKey));
  const { privateKey } = await CRYPTO.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const enc = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return {
    vapidJwk: await CRYPTO.subtle.exportKey("jwk", privateKey),
    sub: { endpoint: "https://push.example.com/abc", keys: { p256dh: enc(raw), auth: enc(CRYPTO.getRandomValues(new Uint8Array(16))) } },
  };
}

test("sendWebPush: 真密钥 + 假 fetch 201 → ok/sent + Authorization 形如 vapid + 二进制 body", { skip: !canCrypto }, async () => {
  const { vapidJwk, sub } = await makeCryptoFixture();
  const fake = makeFakeFetch(201);
  __setTestOverrides({ fetch: fake });
  try {
    const r = await sendWebPush(sub, { data: { type: "price_alert", ticker: "SPY" } }, { vapidPrivateKey: vapidJwk, vapidSubject: SUBJECT });
    assert.equal(r.ok, true);
    assert.equal(r.sent, true);
    assert.equal(r.skipped, false);
    const { url, init } = fake.captured();
    assert.equal(url, sub.endpoint, "投递到订阅端点");
    assert.equal(init.method, "POST");
    assert.ok(/^vapid t=[A-Za-z0-9_-]+; s=[A-Za-z0-9_-]+; k=[A-Za-z0-9_-]+$/.test(init.headers.Authorization), "VAPID 授权头完整");
    assert.equal(init.headers["Content-Type"], "application/octet-stream");
    assert.ok(init.body instanceof ArrayBuffer || init.body instanceof DataView, "body 是加密二进制");
  } finally {
    __setTestOverrides(null);
  }
});

test("sendWebPush: 410（过期订阅）→ ok:false, skipped:true（调用方可清理死订阅）", { skip: !canCrypto }, async () => {
  const { vapidJwk, sub } = await makeCryptoFixture();
  const fake = makeFakeFetch(410);
  __setTestOverrides({ fetch: fake });
  try {
    const r = await sendWebPush(sub, { data: {} }, { vapidPrivateKey: vapidJwk, vapidSubject: SUBJECT });
    assert.equal(r.ok, false);
    assert.equal(r.skipped, true, "410 → skipped:true");
    assert.equal(r.status, 410);
    assert.match(r.reason, /push_failed:410/);
  } finally {
    __setTestOverrides(null);
  }
});

test("sendWebPush: 400（坏订阅/临时失败）→ ok:false, skipped:false（保留订阅）", { skip: !canCrypto }, async () => {
  const { vapidJwk, sub } = await makeCryptoFixture();
  const fake = makeFakeFetch(400);
  __setTestOverrides({ fetch: fake });
  try {
    const r = await sendWebPush(sub, { data: {} }, { vapidPrivateKey: vapidJwk, vapidSubject: SUBJECT });
    assert.equal(r.ok, false);
    assert.equal(r.skipped, false, "400 → skipped:false（非过期）");
    assert.equal(r.status, 400);
    assert.match(r.reason, /push_failed:400/);
  } finally {
    __setTestOverrides(null);
  }
});

test("sendWebPush: fetch 抛异常 → fetch_exception（graceful，绝不抛出）", { skip: !canCrypto }, async () => {
  const { vapidJwk, sub } = await makeCryptoFixture();
  __setTestOverrides({ fetch: async () => { throw new Error("network down"); } });
  try {
    const r = await sendWebPush(sub, { data: {} }, { vapidPrivateKey: vapidJwk, vapidSubject: SUBJECT });
    assert.equal(r.skipped, true);
    assert.equal(r.reason, "fetch_exception");
  } finally {
    __setTestOverrides(null);
  }
});

test("sendWebPush: 订阅密钥非法 → encrypt_failed（绝不发半成品，根本不调用 fetch）", { skip: !canCrypto }, async () => {
  const { vapidJwk } = await makeCryptoFixture();
  const fake = makeFakeFetch(201);
  __setTestOverrides({ fetch: fake });
  try {
    const r = await sendWebPush({ endpoint: "https://x/y", keys: { p256dh: "", auth: "" } }, {}, { vapidPrivateKey: vapidJwk, vapidSubject: SUBJECT });
    assert.equal(r.skipped, true);
    assert.equal(r.reason, "encrypt_failed");
    assert.equal(fake.captured(), null, "加密失败 → 不调用 fetch");
  } finally {
    __setTestOverrides(null);
  }
});

// 生产无 override → 走全局 fetch（零副作用）；无 fetch 无 override → 优雅 no_transport
test("sendWebPush: 无传输（无 override 且无全局 fetch）→ no_transport（绝不抛）", { skip: !canCrypto }, async () => {
  const { vapidJwk, sub } = await makeCryptoFixture();
  const origFetch = globalThis.fetch;
  __setTestOverrides({ fetch: undefined }); // 非函数 override → 回退全局；再删全局 fetch
  delete globalThis.fetch;
  try {
    const r = await sendWebPush(sub, { data: {} }, { vapidPrivateKey: vapidJwk, vapidSubject: SUBJECT });
    assert.equal(r.skipped, true);
    assert.equal(r.reason, "no_transport");
  } finally {
    __setTestOverrides(null);
    globalThis.fetch = origFetch;
  }
});

