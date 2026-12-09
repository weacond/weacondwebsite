"use client";
// pages/admin/index.js — 审核控制台统一入口（§8 护城河的人工闸门收口）。
//
// 背景：/admin/review · /admin/settle · /admin/audit 三控制台此前各自独立、全仓无任何入口链接，
// 操作员须手敲 URL 才能到达——这是「孤儿页」UX 缺口。本 hub 把三者收口到 /admin：
//   · review：列投稿 + 状态流转（通过/驳回/下架），并透出可复现性审计三态（续作⑨）；
//   · settle：跑/预览分润月结 + 查台账（§8 分润的落库闸门）；
//   · audit：重算 SHA-256 指纹 ↔ 存储逐字比对（续作⑧，§8 反「展示 A、卖 B」）。
// 访问控制由各控制台服务端白名单（ADMIN_EMAILS）兜底——本 hub 只导航、不持有数据、不做鉴权，
// 未授权者点击任一卡片仍会在对应控制台收到 401（保持单一事实源、避免重复实现鉴权）。
// 客户端组件、SSR 安全（纯静态导航，无 effect、无 fetch，天然无 hydration mismatch）、双语。
import { useLanguage } from "../../contexts/LanguageContext";
import Link from "next/link";
import Head from "next/head";

// 五个控制台（顺序即展示顺序：先审→再审计→后结算→隐私合规→客服工单，贴合 §8 工作流 + GDPR/CCPA + Phase 1 MVP 客服）
const CONSOLES = [
  { href: "/admin/review", key: "review" },
  { href: "/admin/audit", key: "audit" },
  { href: "/admin/settle", key: "settle" },
  { href: "/admin/privacy", key: "privacy" },
  { href: "/admin/tickets", key: "tickets" },
];

export default function AdminIndex() {
  const { lang } = useLanguage();
  const L = lang === "en" ? LOCALE_EN : LOCALE_ZH;
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Head><title>{L.title}</title><meta name="robots" content="noindex, nofollow" /></Head>
      <h1 className="text-2xl font-bold mb-1">{L.title}</h1>
      <p className="text-sm text-slate-500 mb-4">{L.sub}</p>

      {/* 访问控制说明：与各控制台服务端白名单对齐，避免误导未授权者 */}
      <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-3 mb-6">
        {L.gate}
      </p>

      {/* 四个控制台卡片 */}
      <div className="grid gap-3">
        {CONSOLES.map((c) => {
          const meta = L[c.key] || { title: c.key, desc: "" };
          return (
            <Link
              key={c.href}
              href={c.href}
              className="block border rounded-lg p-4 bg-white shadow-sm hover:border-indigo-300 hover:shadow transition-colors"
            >
              <div className="font-medium">{meta.title}</div>
              <div className="text-xs text-slate-500 mt-0.5">{meta.desc}</div>
              <div className="text-xs text-blue-600 mt-2">{L.open} →</div>
            </Link>
          );
        })}
      </div>
    </main>
  );
}

const LOCALE_ZH = {
  title: "审核控制台",
  sub: "§8 护城河的人工闸门：审核投稿、可复现性审计、分润月结。",
  gate: "各控制台由服务端白名单（ADMIN_EMAILS）校验审核员身份；未授权访问将收到 401。本入口仅导航，不持有数据、不做鉴权。",
  open: "打开",
  review: {
    title: "审核投稿",
    desc: "列投稿 + 状态流转（通过 / 驳回 / 下架），并透出可复现性审计三态，先审计后定夺。",
  },
  audit: {
    title: "可复现性审计",
    desc: "重算 SHA-256 指纹 ↔ 存储逐字比对，验证「展示的绩效与配方一致」，反『展示 A、卖 B』。",
  },
  settle: {
    title: "分润月结",
    desc: "跑 / 预览分润月结 + 查台账——§8 创作者分润的落库闸门。",
  },
  privacy: {
    title: "数据主体请求（DSR）",
    desc: "GDPR/CCPA：列用户行使访问/更正/删除/导出/撤回的请求，30 天内处理（open→处理中→已解决）。",
  },
  tickets: {
    title: "客服工单",
    desc: "用户提交的产品/账单/数据/Bug 工单；open→处理中→已解决，按 SLA 处理（VIP ≤5 分钟，普通 ≤2 小时）。",
  },
};
const LOCALE_EN = {
  title: "Review Console",
  sub: "The §8 moat's human gate: review submissions, reproducibility audit, revenue settlement.",
  gate: "Each console enforces the server-side reviewer whitelist (ADMIN_EMAILS); unauthorized access returns 401. This hub only navigates — it holds no data and performs no auth.",
  open: "Open",
  review: {
    title: "Review submissions",
    desc: "List submissions + status transitions (approve / reject / takedown), with reproducibility audit states — audit first, then decide.",
  },
  audit: {
    title: "Reproducibility audit",
    desc: "Recompute the SHA-256 fingerprint and compare byte-for-byte against storage — guard against 'show A, sell B'.",
  },
  settle: {
    title: "Revenue settlement",
    desc: "Run / preview monthly revenue settlement + ledger — the §8 creator revenue-share gate.",
  },
  privacy: {
    title: "Data Subject Requests (DSR)",
    desc: "GDPR/CCPA: list user access/correct/delete/export/withdraw requests; act within 30 days (open→in progress→resolved).",
  },
  tickets: {
    title: "Support tickets",
    desc: "User-submitted product / billing / data / bug tickets; open→in progress→resolved within SLA (VIP first response ≤5 min, standard ≤2 h).",
  },
};
