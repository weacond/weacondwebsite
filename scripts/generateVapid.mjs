// scripts/generateVapid.mjs — 生成 Web Push VAPID 密钥对（EC P-256）
//
// 用法：node scripts/generateVapid.mjs
// 输出（复制进 .env.local 及 Cloudflare Variables）：
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY=<base64url 公钥>   —— 前端 subscribe 用
//   VAPID_PRIVATE_KEY=<PEM 私钥>                    —— 仅服务端推送用，绝不下发前端
//   VAPID_SUBJECT=<https URL 或 mailto:>            —— VAPID 必需（推荐 mailto:push@weacond.com）
// 三者就绪后，设 NEXT_PUBLIC_USE_WEB_PUSH=true 并重新构建/部署即启用推送。
// 提醒：私钥一旦泄露须立即换对；换公钥后旧订阅需用户重新订阅。

import crypto from "node:crypto";

const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
  namedCurve: "P-256",
});

// 公钥 → SPKI(der) → base64url（Web Push applicationServerKey 形式）
const spki = publicKey.export({ type: "spki", format: "der" });
const publicKeyB64Url = spki
  .toString("base64")
  .replace(/\+/g, "-")
  .replace(/\//g, "_")
  .replace(/=+$/, "");

// 私钥 → PKCS8 PEM（仅服务端保存）
const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" });

// VAPID subject：必须是 https URL 或 mailto:
const subject = process.env.VAPID_SUBJECT || "mailto:push@weacond.com";

console.log("=== 复制以下到 .env.local（及 Cloudflare Variables）===");
console.log("NEXT_PUBLIC_USE_WEB_PUSH=true");
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKeyB64Url}`);
console.log(`VAPID_SUBJECT=${subject}`);
console.log("");
console.log("VAPID_PRIVATE_KEY=");
console.log(privateKeyPem);
console.log("");
console.log("私钥仅放服务端（.env.local / Cloudflare Variables 的 VAPID_PRIVATE_KEY），切勿进 git。");