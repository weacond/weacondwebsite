// scripts/syncR2.js — R2 双桶同步校验器（与 lib/r2.js / uploadR2.mjs 的双桶架构对齐）
//
// 判据（与上传脚本同源：以本地目录为「应上传清单」）：
//   公开桶 weacond-public  ← public/ebooks/preview/* + index.json（API HEAD 校验内容在不在）
//   私有桶 weacond-private ← private/ebooks/content/* + files/*（付费交付路径，缺 = 校验失败）
//   公开 URL 可达性（R2_PUBLIC_URL/index.json）仅告警不判负：站点页面有本地 public/ebooks/ 兜底。
//
// 用法：node scripts/syncR2.js   （退出 0 = 私有桶全齐；1 = 有缺失）

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function loadEnvLocal() {
  const p = join(ROOT, ".env.local");
  const out = {};
  if (existsSync(p)) {
    for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return out;
}
const env = { ...loadEnvLocal(), ...process.env };

const ACCOUNT_ID = env.R2_ACCOUNT_ID;
const TOKEN = env.R2_API_TOKEN;
const PUBLIC_URL = env.R2_PUBLIC_URL;
const PUB = env.R2_PUBLIC_BUCKET || "weacond-public";
const PRIV = env.R2_PRIVATE_BUCKET || "weacond-private";

if (!ACCOUNT_ID || !TOKEN) {
  console.error("❌ 缺少 R2_ACCOUNT_ID / R2_API_TOKEN。填到 .env.local 后重试。");
  process.exit(1);
}

function objectUrl(bucket, key) {
  return `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/r2/buckets/${bucket}/objects/${encodeURIComponent(key)}`;
}

// HEAD 判存在；S3 兼容层若拒 HEAD（405/501）降级为 Range GET 首字节
async function headObject(bucket, key) {
  let res = await fetch(objectUrl(bucket, key), {
    method: "HEAD",
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  if (!res.ok && (res.status === 405 || res.status === 501)) {
    res = await fetch(objectUrl(bucket, key), {
      method: "GET",
      headers: { Authorization: `Bearer ${TOKEN}`, Range: "bytes=0-0" },
    });
  }
  return res.ok;
}

async function checkDir(srcDir, bucket, keyPrefix, label) {
  if (!existsSync(srcDir)) {
    console.warn(`  ⚠ 跳过（本地目录不存在）：${srcDir}`);
    return { ok: 0, miss: 0 };
  }
  const files = readdirSync(srcDir).filter((f) => !f.startsWith("."));
  let ok = 0, miss = 0;
  for (const f of files) {
    const key = keyPrefix + f;
    if (await headObject(bucket, key)) ok++;
    else { miss++; console.warn(`  ⚠ 缺失 ${bucket}/${key}`); }
  }
  console.log(`  ${label}：${ok}/${files.length} 在桶内${miss ? `（缺 ${miss}）` : ""}`);
  return { ok, miss };
}

async function main() {
  console.log(`\n=== R2 同步校验（账号 ${ACCOUNT_ID}）===`);

  // 1) 公开桶内容（API 校验，不依赖公网 URL）
  console.log(`【公开桶 ${PUB}】`);
  const pub = await checkDir(join(ROOT, "public", "ebooks", "preview"), PUB, "preview/", "预览");
  let idxOk = false;
  if (existsSync(join(ROOT, "public", "ebooks", "index.json"))) {
    idxOk = await headObject(PUB, "index.json");
    console.log(`  目录：index.json ${idxOk ? "在桶内" : "⚠ 缺失"}`);
  }

  // 2) 私有桶内容（付费路径，关键）
  console.log(`【私有桶 ${PRIV}】`);
  const content = await checkDir(join(ROOT, "private", "ebooks", "content"), PRIV, "content/", "全文");
  const pdfs = await checkDir(join(ROOT, "private", "ebooks", "files"), PRIV, "files/", "PDF");

  // 3) 公开 URL 可达性（仅告警：站点有本地兜底）
  if (PUBLIC_URL) {
    try {
      const r = await fetch(`${PUBLIC_URL}/index.json`, { headers: { "Cache-Control": "no-cache" } });
      if (r.ok) console.log("✓ 公开 URL 可达");
      else console.warn(`⚠ 公开 URL 返回 ${r.status}（站点本地兜底，不阻断）`);
    } catch (e) {
      console.warn(`⚠ 公开 URL 不可达（${String(e.message).slice(0, 60)}）——站点本地兜底，不阻断`);
    }
  } else {
    console.warn("⚠ R2_PUBLIC_URL 未设置（站点本地兜底，不阻断）");
  }

  const privateMiss = content.miss + pdfs.miss;
  const publicMiss = pub.miss + (idxOk ? 0 : 1);
  console.log(`\n结果：私有缺失 ${privateMiss}，公开缺失 ${publicMiss}`);
  if (privateMiss || publicMiss) {
    console.error("❌ 不同步：跑 node scripts/uploadR2.mjs 补传后重跑本脚本");
    process.exit(1);
  }
  console.log("✅ R2 双桶与本地目录同步");
}

main().catch((e) => {
  console.error("❌ 校验崩溃：", e.message);
  process.exit(1);
});