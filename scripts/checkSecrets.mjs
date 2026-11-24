#!/usr/bin/env node
/**
 * CI 密钥就绪体检 — 主动检查"配进 GitHub Actions 的必需密钥"是否真的存在，
 * 缺哪个就点名告警（**绝不回显密钥值**，只报 present/missing 名字）。
 *
 * 目的：把"CI 绿 ≠ 功能正常"的头号隐患——"忘了把 secret 配进 Actions"——
 * 从"事后猜"变成"事前点名"。deploy.yml 的 verify-secrets job 在部署前调本脚本。
 *
 * 退出码：全部 present = 0；有缺失 = 1。
 *   CI 里配 continue-on-error：缺失只告警不阻断（部署仍走优雅降级），
 *   但缺失会在日志里醒目可见，逼操作者去看"到底缺哪个"。
 *
 * 注意：本脚本只校验 GitHub Secrets 是否"配进 Actions"，不校验"是否成功写入 Cloudflare"
 * （后者需 CF API，易碎；功能性由下游 smoke job 的 200 检查兜底）。
 *
 * 用法：
 *   node scripts/checkSecrets.mjs
 *   import { checkSecrets, DEFAULT_LIST, SECRET_GROUPS } from "./checkSecrets.mjs";  // 供单测
 */
import { fileURLToPath } from "url";
import path from "path";

// 必需 CI 密钥，按"用途"分组（仅用于日志分块展示；校验用 DEFAULT_LIST 全集）。
export const SECRET_GROUPS = [
  {
    group: "部署到 Cloudflare（Pages 项目 + 写运行时密钥）",
    names: ["CF_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"],
  },
  {
    group: "运行时密钥（CI 写进 Cloudflare 运行时）",
    names: [
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "SUPABASE_SERVICE_ROLE_KEY",
      "R2_ACCOUNT_ID",
      "R2_API_TOKEN",
      "R2_PUBLIC_URL",
    ],
  },
  {
    group: "Web Push / 价格告警（运行时密钥 + 构建期公钥；此前缺失是告警静默不投递的根因之一）",
    names: [
      "VAPID_PRIVATE_KEY",
      "VAPID_SUBJECT",
      "ALPHA_VANTAGE_API_KEY",
      "ALERTS_CRON_SECRET",
      "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
      "NEXT_PUBLIC_USE_WEB_PUSH",
    ],
  },
];
// 校验全集 = 所有分组拍平。
export const DEFAULT_LIST = SECRET_GROUPS.flatMap((g) => g.names);

/**
 * 纯函数：给定 env（默认 process.env）与待查名字，返回 present/missing 名单。
 * 绝不返回任何密钥值，故结果可安全 JSON 化 / 进测试。
 * 空字符串 / 纯空白 = 视为 missing。
 */
export function checkSecrets(env = {}, list = DEFAULT_LIST) {
  const present = [];
  const missing = [];
  for (const name of list) {
    const v = env[name];
    if (typeof v === "string" && v.trim() !== "") present.push(name);
    else missing.push(name);
  }
  return {
    present,
    missing,
    allPresent: missing.length === 0,
    total: list.length,
    missingCount: missing.length,
  };
}

/** 打印分组矩阵 + 结论（绝不回显值）。 */
export function printResult(result, groups = SECRET_GROUPS, list = DEFAULT_LIST) {
  const presentSet = new Set(result.present);
  console.log("=== CI 密钥就绪体检 ===");
  for (const g of groups) {
    console.log("--- " + g.group + " ---");
    for (const name of g.names) {
      const ok = list.includes(name) ? presentSet.has(name) : true;
      console.log("  " + (ok ? "✅ 已配" : "⚠️ 缺失") + "  " + name);
    }
  }
  console.log("");
  if (result.allPresent) {
    console.log("✅ " + result.total + " 个必需 CI 密钥全部就绪。");
  } else {
    console.log(
      "🔴 还有 " + result.missingCount + " 个必需 CI 密钥未配进 GitHub Actions：" +
        result.missing.join("、")
    );
    console.log("   → 仓库 Settings → Secrets and variables → Actions 补齐；详见 docs/LAUNCH_RUNBOOK.md / docs/plans/DEPLOY.md。");
  }
}

// CLI 入口（被 import 时不触发）：打印 + 退出码。
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = checkSecrets(process.env, DEFAULT_LIST);
  printResult(result);
  process.exit(result.allPresent ? 0 : 1);
}