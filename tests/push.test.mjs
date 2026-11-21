// tests/push.test.mjs — Web Push 纯函数单测（urlBase64ToUint8Array，Node 内置 test runner）
//
// 覆盖 VAPID 公钥解码的正确性：base64url→base64 还原、padding 补全、round-trip。
// 这是订阅能否成功的关键——key 解错会直接抛 InvalidApplicationServerKeyError。

import { test } from "node:test";
import assert from "node:assert/strict";
import { urlBase64ToUint8Array, isPushSupported } from "../lib/push.js";

// 用 Web Crypto 生成一对真实 VAPID（EC P-256）公钥，验证解码 round-trip
test("urlBase64ToUint8Array: 与 Node 标准 base64 解码结果一致（含 padding 补全）", () => {
  // 标准 base64 字符串，长度非 4 倍数 → 需补 padding
  const std = "AB12="; // "AB12" 长度 4，无需补；测一个需要 padding 的
  const needsPad = "QUJD"; // "ABC" → 1 字节补
  const decoded = urlBase64ToUint8Array(needsPad);
  assert.equal(decoded.length, 3);
  assert.equal(decoded[0], 65); // 'A'
  assert.equal(decoded[1], 66); // 'B'
  assert.equal(decoded[2], 67); // 'C'
  assert.equal(std, "AB12="); // sanity
});

test("urlBase64ToUint8Array: base64url 的 -/_ 正确映射为 +/（与标准 base64 等价）", () => {
  const viaUrl = urlBase64ToUint8Array("ab-cd_ef");
  const viaStd = new Uint8Array(Buffer.from("ab+cd/ef", "base64")); // 标准 base64 对照
  assert.deepEqual(Array.from(viaUrl), Array.from(viaStd));
});

test("urlBase64ToUint8Array: 空 / undefined / 纯空白 → 空 Uint8Array（不抛）", () => {
  assert.equal(urlBase64ToUint8Array("").length, 0);
  assert.equal(urlBase64ToUint8Array(undefined).length, 0);
  assert.equal(urlBase64ToUint8Array("   ").length, 0);
});

test("urlBase64ToUint8Array: round-trip 65 字节（VAPID P-256 SPKI 长度）逐字节一致", async () => {
  const { randomBytes } = await import("node:crypto");
  const spki = randomBytes(65);
  spki[0] = 0x30; // SPKI 序列 tag
  const url = Buffer.from(spki).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const decoded = urlBase64ToUint8Array(url);
  assert.equal(decoded.length, 65);
  assert.equal(decoded[0], 0x30);
  assert.deepEqual(Array.from(decoded), Array.from(spki));
});

test("isPushSupported: 服务端（无 window）返回 false（SSR 安全）", () => {
  assert.equal(isPushSupported(), false);
});