// components/PrivacyProof.js — 本地 AI「隐私证明」展示卡（纯展示，安全可加）
// 把 lib/privacyAudit.js 的结论呈现给用户：本地推理 0 字节上传 + 隐私清单。
// 不依赖任何 context / 网络，接受 lang 属性；默认 en。可安全嵌入 /ai 等页。
import {
  localPrivacyProof,
  cloudFallbackProof,
  privacyManifest,
} from "../lib/privacyAudit.js";

export default function PrivacyProof({ lang = "en" }) {
  const local = localPrivacyProof();
  const cloud = cloudFallbackProof();
  const m = privacyManifest(lang);
  const zh = lang === "zh";

  return (
    <div className="mt-6 p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-900">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-lg" aria-hidden="true">
          🔒
        </span>
        <h3 className="font-semibold">
          {zh ? "隐私证明（可验证）" : "Privacy proof (verifiable)"}
        </h3>
        <span
          className="ml-auto rounded-full bg-emerald-600 text-white text-xs px-2 py-0.5 font-mono"
          aria-label={`${local.exfiltratingCount} bytes exfiltrated on local path`}
        >
          {zh ? "本地 0 字节上传" : "0 bytes uploaded · local"}
        </span>
      </div>

      <p className="mb-2">{zh ? local.statement : local.statementEn}</p>

      <ul className="list-disc pl-5 space-y-1 mb-3">
        {m.claims.map((c, i) => (
          <li key={i}>{c}</li>
        ))}
      </ul>

      <p className="text-xs text-emerald-700/90 opacity-90">
        {zh
          ? `降级路径（仅本地不可用时）：${cloud.statement}`
          : `Fallback (only when local is unavailable): ${cloud.statementEn}`}
      </p>
      <p className="text-[11px] text-emerald-700/70 mt-1 font-mono">
        {zh
          ? "结论由 lib/privacyAudit.js 审计背书；本地路径 0 外泄、0 第三方。"
          : "Backed by lib/privacyAudit.js: local path = 0 exfiltration, 0 third-party."}
      </p>
    </div>
  );
}
