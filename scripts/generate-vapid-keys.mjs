#!/usr/bin/env node
// scripts/generate-vapid-keys.mjs — 生成 VAPID 密钥对（EC P-256），输出可直接填入 env 的三段：
//   VAPID_SUBJECT            例：mailto:alerts@yourdomain.com 或 https://yourdomain.com
//   VAPID_PRIVATE_KEY        服务端私钥（PKCS8 PEM）→ 放服务端 env（绝不上前端）
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY  公钥（url-base64）→ 放前端 env，subscribeToPush 用它
//
// 用法：node scripts/generate-vapid-keys.mjs
// 安全：私钥绝不要提交进版本库 / 暴露到前端。
import { webcrypto } from "node:crypto";

function toUrlBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return Buffer.from(bin, "binary").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// 把密钥配到哪里的"下一步"指引（纯函数；与 .github/workflows/deploy.yml 的 secrets 白名单对齐，
// 避免"生成完不知道往哪填"）。供脚本打印 + 测试断言。
export function nextSteps() {
  return [
    "下一步：把这 3 段配到位（与 deploy.yml 的 secrets 白名单对齐，CI 会自动写入 Cloudflare 运行时）：",
    "  ① VAPID_SUBJECT（改成 mailto:alerts@你的域名）+ VAPID_PRIVATE_KEY → 服务端运行时密钥：",
    "     放进 GitHub Secrets（CI 自动写入 CF 运行时）；本地开发放 .env.local。",
    "  ② NEXT_PUBLIC_VAPID_PUBLIC_KEY → 构建期 env（必须烘焙进客户端 bundle，不能只靠 CF 运行时 secret）：",
    "     同样放进 GitHub Secrets；本地开发放 .env.local。",
    "  ③ 把 NEXT_PUBLIC_USE_WEB_PUSH 设为 true（否则前端不启用推送）。",
    "  验证：node scripts/verifyAlertsPipeline.mjs --url https://<域名> --token $ALERTS_CRON_SECRET 应报 ✅/🟢",
    "     （即 npm run verify:alerts -- --url https://<域名> --token $ALERTS_CRON_SECRET）。",
  ].join("\n");
}

async function main() {
  const subtle = webcrypto.subtle;
  // 生成 P-256 密钥对
  const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);

  // 公钥：JWK → raw 65 字节（0x04 || x || y）→ url-base64（Web Push applicationServerKey 形式）
  const pubJwk = await subtle.exportKey("jwk", pair.publicKey);
  const b64url = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const x = b64url(pubJwk.x);
  const y = b64url(pubJwk.y);
  const raw = Buffer.concat([Buffer.from([0x04]), x, y]);
  const publicKeyUrlB64 = toUrlBase64(raw);

  // 公钥也输出 JWK 形式（可选，供需要 JWK 的发送器）
  const pubJwkStr = JSON.stringify({ kty: "EC", crv: "P-256", x: pubJwk.x, y: pubJwk.y });

  // 私钥 PKCS8 PEM（exportKey 返回 ArrayBuffer，须先转 Uint8Array 才能 .byteLength/.slice）
  const pkcs8Buf = await subtle.exportKey("pkcs8", pair.privateKey);
  const pkcs8 = pkcs8Buf instanceof Uint8Array ? pkcs8Buf : new Uint8Array(pkcs8Buf);
  const pems = [];
  for (let i = 0; i < pkcs8.byteLength; i += 64) {
    pems.push(Buffer.from(pkcs8.subarray(i, i + 64)).toString("base64"));
  }
  const privateKeyPem = `-----BEGIN PRIVATE KEY-----\n${pems.join("\n")}\n-----END PRIVATE KEY-----`;

  // 私钥 JWK（含 d，供接受 JWK 的发送器）
  const privJwk = await subtle.exportKey("jwk", pair.privateKey);
  const privJwkStr = JSON.stringify({ kty: privJwk.kty, crv: privJwk.crv, x: privJwk.x, y: privJwk.y, d: privJwk.d });

  console.log("VAPID 密钥已生成。请填入 env（私钥切勿提交进版本库 / 暴露到前端）：\n");
  console.log("VAPID_SUBJECT=mailto:alerts@yourdomain.com");
  console.log("");
  console.log("VAPID_PRIVATE_KEY=" + privateKeyPem.replace(/\n/g, "\\n"));
  console.log("");
  console.log("NEXT_PUBLIC_VAPID_PUBLIC_KEY=" + publicKeyUrlB64);
  console.log("");
  console.log("# 备选：私钥 JWK 形式（你的发送器若接受 JWK 可直接用，需先 JSON.parse）：");
  console.log("VAPID_PRIVATE_KEY_JWK=" + privJwkStr);
  console.log("");
  console.log("# 公钥 JWK（备用）：");
  console.log(pubJwkStr);
  console.log("");
  console.log(nextSteps());
}

// 作为脚本直接运行时才生成密钥 + 打印；被 import（测试）时不自动生成，避免污染测试输出 / 误生成密钥。
if (process.env.MOCK_TEST !== "true") {
  main().catch((e) => {
    console.error("生成失败：", e);
    process.exit(1);
  });
}
