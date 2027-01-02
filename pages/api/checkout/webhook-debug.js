export const config = { runtime: "edge" };
// 临时诊断端点（2027-01-02 webhook 400 排障专用，定位后立即删除）：
// 把 edge 运行时内部状态暴露成 JSON：headers 类型/取签方式、运行时密钥长度+前缀、
// crypto.subtle 自检、运行时密钥对固定消息的 HMAC（离线与正确密钥比对，不泄密钥本体）。
import { toEdge } from "../../../lib/edge-res.js";

async function handler(req, res) {
  const out = {};
  out.headerType = req.headers
    ? typeof req.headers.get === "function"
      ? "Headers"
      : "plainObject"
    : "none";
  const sigIdx = req.headers ? req.headers["stripe-signature"] : undefined;
  out.sigViaIndex = sigIdx ? "present" : "undefined";
  out.sigViaGet =
    req.headers && typeof req.headers.get === "function"
      ? req.headers.get("stripe-signature")
        ? "present"
        : "undefined"
      : "n/a";
  const secret = process.env.STRIPE_WEBHOOK_SECRET || "";
  out.secretLen = secret.length;
  out.secretPrefix = secret.slice(0, 6);
  const enc = new TextEncoder();
  const hex = (buf) =>
    Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  const key1 = await crypto.subtle.importKey(
    "raw",
    enc.encode("fixed-selftest-key"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  out.cryptoSelfTestHex = hex(
    await crypto.subtle.sign("HMAC", key1, enc.encode("1.selftest-message"))
  );
  const key2 = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  out.runtimeHmacFixedMsg = hex(
    await crypto.subtle.sign("HMAC", key2, enc.encode("probe-fixed-msg-20270102"))
  );
  const raw = await req.text();
  out.bodyLen = raw.length;
  return res.status(200).json(out);
}

export default toEdge(handler);