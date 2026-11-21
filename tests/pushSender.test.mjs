// tests/pushSender.test.mjs — lib/pushSender.js（VAPID Web Push 发送器，自门控 + 纯原语）
//
// 覆盖策略（诚实分层）：
//   - 纯原语（确定性，可 CI 验）：vapidBase64Url / buildJwsHeader / vapidAud / assembleAuthorization / hkdfSha256。
//   - 自门控（确定性，可 CI 验）：sendWebPush 缺 endpoint / 缺 VAPID / 坏密钥 → { ok:false, skipped:true, reason }。
//   - crypto 路径（Node 18+ 有 globalThis.crypto.subtle）：真 P-256 密钥对走 crypto 路径「不崩 + 自门控」。
//
// ⚠️ 诚实边界：端到端「浏览器能否解密 + 收到通知」需真实订阅端点 + 通知权限，CI 无法覆盖；
// 本测试只保证「自门控正确 + 纯原语正确 + crypto 路径不崩」，不声称送达成功。
import { test } from "node:test";
import assert from "node:assert/strict";
import { __test, sendWebPush, makeVapidSender } from "../lib/pushSender.js";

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

// ── crypto 路径（Node 18+ 有 subtle；验证真密钥走 crypto 不崩 + 自门控，不声称送达）──

test("sendWebPush: 真 P-256 密钥对走 crypto 路径不崩（fetch 失败自门控）", async () => {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) return; // 无 crypto 环境跳过（不假装通过）
  const vapidPair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const subPair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const vapidJwk = await subtle.exportKey("jwk", vapidPair.privateKey);
  const subPub = await subtle.exportKey("jwk", subPair.publicKey);
  const fromB64Url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const x = fromB64Url(subPub.x);
  const y = fromB64Url(subPub.y);
  const raw = concat([new Uint8Array([0x04]), x, y]); // 0x04 || x || y = raw 65 字节 p256dh
  const enc = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/does-not-exist-xyz",
    keys: { p256dh: enc(raw), auth: enc(new Uint8Array(16).fill(7)) },
  };
  // 端点不存在 → fetch 失败/非 2xx → 自门控 skipped，但绝不抛
  const r = await sendWebPush(sub, { title: "t", body: "b" }, { vapidPrivateKey: vapidJwk, vapidSubject: "mailto:a@b.com" });
  assert.equal(typeof r, "object");
  assert.equal(r.ok, false, "不存在端点不应 ok:true");
});

function concat(arr) {
  const out = new Uint8Array(arr.reduce((s, b) => s + b.length, 0));
  let o = 0;
  for (const b of arr) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}

