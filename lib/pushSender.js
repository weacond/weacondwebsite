// lib/pushSender.js — Web Push 发送器（VAPID + ECDH-ES + A256GCM），自门控，未配置即 inert
//
// 角色：价格告警主线「最后通电」一环——把 dispatchDecision 产出的 payload 真正推到订阅端点。
// 单一事实源：lib/alertDispatch.js 的 dispatchDecision 产出 payload；本文件负责「加密 + 签名 + 发送」。
//
// 诚实分层：
//   1) 纯可测原语（__test 导出）：vapidBase64Url / buildJwsHeader / vapidAud / assembleAuthorization——
//      确定性，CI 可单测（不依赖活端点）。
//   2) 异步 crypto 发送 sendWebPush：用 Web Crypto（globalThis.crypto，Node 18+ 与 Cloudflare Workers 通用）
//      做 ECDH P-256 共享密钥 + 规范 HKDF(RFC 5869) + AES-128-GCM 内容加密 + VAPID ES256 JWS 签名。
//      自门控：缺密钥 / 密钥无效 / crypto 不可用 / 发送失败 → { ok:false, skipped:true, reason }，绝不抛、绝不发半成品。
//
// ⚠️ 端到端诚实标注：本实现按规范对齐；发送路径（ECDH + 规范 HKDF + AES-128-GCM + VAPID ES256 签名 + 传输）
// 可经 __setTestOverrides({ fetch }) 在 CI 用假 fetch 结构跑通（见 tests/pushSender.test.mjs）；但**真正送达**仍需
// 真实浏览器订阅端点 + 通知权限，CI 无法覆盖——接入时请在 staging 用真实订阅跑通再放量。HKDF 为规范实现
// （HMAC-SHA256，基于原生 Web Crypto，Node 18+ 与 Cloudflare Workers 通用，故不引 @noble 之类 JS 重实现）。
//
// 密钥形态：vapidPrivateKey 接受 JWK（{kty:'EC',crv:'P-256',x,y,d}）最稳；也接受 PEM（pkcs8 导入）。
// vapidSubject 必须为 mailto: 或 https:// URL（VAPID 规范要求）。

import { urlBase64ToUint8Array } from "./push.js";

// ── 纯原语（确定性，可单测）───────────────────────────────────────────────────────

// 字节 → url-base64（VAPID 规范：-/_，无 padding）。
export function vapidBase64Url(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let bin = "";
  for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// VAPID JWS header（ES256）。aud = 端点 host（去 scheme）；uat = 签发时刻（unix 秒）。
export function buildJwsHeader({ aud, uat }) {
  return { typ: "JWT", alg: "ES256", crv: "P-256", aud, uat: Math.floor(uat) };
}

// 由端点 URL 取 aud（host，去 scheme）。
export function vapidAud(endpoint) {
  try {
    return new URL(endpoint).host;
  } catch (_e) {
    return "";
  }
}

// 去 undefined（JWS header 不含 undefined 值）。
function stripUndefined(o) {
  const out = {};
  for (const key of Object.keys(o || {})) if (o[key] !== undefined) out[key] = o[key];
  return out;
}

// 拼装 Authorization：vapid t=<头base64url>; s=<签名base64url>; k=<公钥JWK base64url>
export function assembleAuthorization({ header, signature, pubJwk }) {
  const t = vapidBase64Url(new TextEncoder().encode(JSON.stringify(stripUndefined(header))));
  const s = vapidBase64Url(signature);
  const k = vapidBase64Url(new TextEncoder().encode(JSON.stringify(pubJwk)));
  return `vapid t=${t}; s=${s}; k=${k}`;
}

// ── helpers ────────────────────────────────────────────────────────────────────────

function getSubtle() {
  try {
    const c = (typeof globalThis !== "undefined" && globalThis.crypto) || null;
    return c && c.subtle ? c.subtle : null;
  } catch (_e) {
    return null;
  }
}

function getRng(n) {
  const b = new Uint8Array(n);
  try {
    const cr = (typeof globalThis !== "undefined" && globalThis.crypto) || null;
    if (cr && cr.getRandomValues) cr.getRandomValues(b);
  } catch (_e) {
    /* 留空数组（自门控会因后续派生失败而 skip）*/
  }
  return b;
}

function concatBytes(arr) {
  const total = arr.reduce((s, b) => s + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const b of arr) {
    out.set(b, off);
    off += b.length;
  }
  return out;
}

// 规范 HKDF-SHA256（RFC 5869，extract + expand，用 subtle HMAC 实现）。
// 返回 L 字节。用于从 ECDH 共享密钥派生 encKey(16) / serverAuth(32)。
export async function hkdfSha256(subtle, ikm, salt, info, L) {
  const prk = await hmac(subtle, salt, ikm);
  let t = new Uint8Array(0);
  let out = new Uint8Array(0);
  let counter = 1;
  while (out.length < L) {
    t = await hmac(subtle, prk, concatBytes([t, info, new Uint8Array([counter])]));
    out = concatBytes([out, t]);
    counter += 1;
  }
  return out.subarray(0, L);
}

async function hmac(subtle, key, data) {
  const k = await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await subtle.sign("HMAC", k, data.buffer);
  return new Uint8Array(mac);
}

// 导入 VAPID 私钥（JWK 优先；PEM 回退 pkcs8）。algorithm 决定密钥上下文：
//   "ECDSA" + ["sign"]        → 用于 VAPID JWS 签名（assembleAuthorization 的 s）
//   "ECDH"  + ["deriveBits"]  → 用于 ECDH 密钥协商（派生 encKey/serverAuth）
// ⚠️ 关键修复：Web Crypto 要求 ECDH 协商与 ECDSA 签名为【两个独立密钥上下文】。
// 同一 P-256 私钥须分别按 ECDH / ECDSA 各导入一次，不可把 ECDSA 密钥喂给 deriveBits，
// 否则抛 DOMException「baseKey does not have deriveBits usage」（此即此前 Web Push 永不送达的根因）。
async function importP256Key(subtle, keyInput, algorithm) {
  const usages = algorithm === "ECDH" ? ["deriveBits"] : ["sign"];
  // extractable=true：须能从私钥导出公钥 JWK（VAPID 头 k= 字段）。服务端内存态密钥，导出无害。
  if (keyInput && typeof keyInput === "object" && keyInput.kty === "EC") {
    // 关键：剥离 JWK 内嵌的 key_ops/ext——按 ECDSA 导出的 JWK 会带 key_ops:["sign","verify"]，
    // 它锁定密钥用法，直接当 ECDH/deriveBits 导入会抛「Key operations and usage mismatch」。
    // 只留 {kty,crv,x,y,d}，用法交由本次 importKey 的 usages 决定。
    const jwk = { kty: "EC", crv: keyInput.crv || "P-256", x: keyInput.x, y: keyInput.y, d: keyInput.d };
    return subtle.importKey("jwk", jwk, { name: algorithm, namedCurve: "P-256" }, true, usages);
  }
  const pem = String(keyInput || "").replace(/-----BEGIN [^-]+-----/g, "").replace(/-----END [^-]+-----/g, "").replace(/\s+/g, "");
  const raw = urlBase64ToUint8Array(pem);
  if (!raw || raw.length === 0) return null;
  return subtle.importKey("pkcs8", raw.buffer, { name: algorithm, namedCurve: "P-256" }, true, usages);
}

// ECDSA 上下文（VAPID 签名用）。
export async function importVapidPrivateKey(subtle, keyInput) {
  if (!subtle) return null;
  try {
    return await importP256Key(subtle, keyInput, "ECDSA");
  } catch (_e) {
    return null;
  }
}

// ECDH 上下文（ECDH 密钥协商用）。
export async function importVapidEcdhKey(subtle, keyInput) {
  if (!subtle) return null;
  try {
    return await importP256Key(subtle, keyInput, "ECDH");
  } catch (_e) {
    return null;
  }
}

// ── 内容加密（ECDH-ES + A256GCM，规范 HKDF）─────────────────────────────────────────

async function encryptPayload(subtle, vapidPriv, sub, payload) {
  try {
    const p256dh = urlBase64ToUint8Array(sub.keys && sub.keys.p256dh);
    const auth = urlBase64ToUint8Array(sub.keys && sub.keys.auth);
    if (!p256dh || p256dh.length === 0 || !auth || auth.length !== 16) return null;
    const subPubJwk = {
      kty: "EC",
      crv: "P-256",
      x: vapidBase64Url(p256dh.subarray(1, 33)),
      y: vapidBase64Url(p256dh.subarray(33, 65)),
    };
    const subPubKey = await subtle.importKey("jwk", subPubJwk, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const sharedSecret = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: subPubKey }, vapidPriv, 256));
    // HKDF：salt = 订阅 auth(16)；encKey=HKDF(SS, salt, "Web Push: info", 16)；serverAuth=HKDF(..., "Web Push: auth", 32)
    const encKey = await hkdfSha256(subtle, sharedSecret, auth, new TextEncoder().encode("Web Push: info"), 16);
    const serverAuth = await hkdfSha256(subtle, sharedSecret, auth, new TextEncoder().encode("Web Push: auth"), 32);
    const content = new TextEncoder().encode(JSON.stringify(payload));
    const iv = getRng(12);
    const salt = getRng(16);
    const aesKey = await subtle.importKey("raw", encKey, "AES-GCM", false, ["encrypt"]);
    const cipher = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, aesKey, content));
    const mac = await hmac(subtle, serverAuth, concatBytes([iv, cipher, salt, encKey]));
    return concatBytes([new Uint8Array([0]), salt, iv, cipher, mac.subarray(0, 16)]);
  } catch (_e) {
    return null;
  }
}

// ── 主发送（自门控）─────────────────────────────────────────────────────────────────

// 返回 { ok, skipped, sent?, status?, reason? }。绝不抛、绝不发半成品。
export async function sendWebPush(sub, payload, opts) {
  const { vapidPrivateKey, vapidSubject } = opts || {};
  const subtle = getSubtle();
  if (!sub || !sub.endpoint) return { ok: false, skipped: true, reason: "no_endpoint" };
  if (!vapidPrivateKey || !vapidSubject) return { ok: false, skipped: true, reason: "no_vapid" };
  if (!subtle) return { ok: false, skipped: true, reason: "no_crypto" };
  try {
    const priv = await importVapidPrivateKey(subtle, vapidPrivateKey); // ECDSA 签名上下文
    if (!priv) return { ok: false, skipped: true, reason: "bad_private_key" };
    const ecdhPriv = await importVapidEcdhKey(subtle, vapidPrivateKey); // ECDH 协商上下文（修复：不可复用 ECDSA 密钥）
    if (!ecdhPriv) return { ok: false, skipped: true, reason: "bad_private_key" };
    const pubJwk = await subtle.exportKey("jwk", priv);
    const bodyBytes = await encryptPayload(subtle, ecdhPriv, sub, payload);
    if (!bodyBytes) return { ok: false, skipped: true, reason: "encrypt_failed" };
    const header = buildJwsHeader({ aud: vapidAud(sub.endpoint), uat: Math.floor(Date.now() / 1000) });
    const tStr = vapidBase64Url(new TextEncoder().encode(JSON.stringify(stripUndefined(header))));
    const sig = await subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      priv,
      new TextEncoder().encode(tStr).buffer,
    );
    const auth = assembleAuthorization({ header, signature: new Uint8Array(sig), pubJwk });
    // 传输层：生产恒用真实全局 fetch；测试可经 __setTestOverrides({ fetch }) 注入假 fetch
    // （生产恒无 override → 走全局 fetch，零副作用）。都没有 → 优雅跳过 no_transport，绝不抛。
    const transport =
      (_testOverrides && typeof _testOverrides.fetch === "function" ? _testOverrides.fetch : null) ||
      (typeof fetch === "function" ? fetch : null);
    if (!transport) return { ok: false, skipped: true, reason: "no_transport" };
    let resp;
    try {
      resp = await transport(sub.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", TTL: "86400", Authorization: auth },
        body: bodyBytes.buffer,
      });
    } catch (_e) {
      return { ok: false, skipped: true, reason: "fetch_exception" };
    }
    if (!resp || !resp.ok) {
      const status = (resp && resp.status) || 0;
      return { ok: false, skipped: status === 410, reason: "push_failed:" + status, status };
    }
    return { ok: true, skipped: false, sent: true };
  } catch (_e) {
    return { ok: false, skipped: true, reason: "send_exception" };
  }
}

// 工厂：包成 dispatchDecision 期望的 send(sub, payload) => Promise<result>。
export function makeVapidSender(vapidPrivateKey, vapidSubject) {
  return (sub, payload) => sendWebPush(sub, payload, { vapidPrivateKey, vapidSubject });
}

// 测试注入点（生产恒无 override → 走真实全局 fetch，零副作用；仅单测经此注入假 fetch 跑发送路径）。
let _testOverrides = null;
export function __setTestOverrides(o) {
  _testOverrides = o || null;
}
export const __test = {
  vapidBase64Url,
  buildJwsHeader,
  vapidAud,
  assembleAuthorization,
  hkdfSha256,
  importVapidPrivateKey,
  importVapidEcdhKey,
  get _o() {
    return _testOverrides;
  },
};

