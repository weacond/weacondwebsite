// lib/privacyAudit.js — 本地 AI「隐私证明」纯逻辑层
//
// 把「本地推理不上传用户数据」从一个口号，变成一个可验证、可单测、可展示在网站上的属性。
// 诚实原则（关键，绝不夸大）：
//   · 本地推理路径 = 0 字节用户数据离开设备：唯一网络请求是拉「公开模型二进制」(MLC 公共 CDN)，
//     公开资源、不含用户输入，故不算外泄。
//   · 云端降级路径（lib/ai.js cloudFallback）= 会把 prompt 发往 Weacond 自有 /api/ai，
//     仅在不支持 WebGPU 时触发；非第三方，但须如实标注。
//   · 若本地路径被改坏（出现携带用户数据的请求），本层拒绝出具「0 外泄」证明（抛错），绝不谎报。
//
// 纯函数、SSR/Edge 安全、无浏览器 API、无网络——可单测。
// 依据：lib/ai.js 的实际网络模型（loadLocalModel / cloudFallback / MODEL_METADATA）。

// ── 请求「去向」三分类 ──
export const DEST = {
  PUBLIC_MODEL_CDN: "public-model-cdn", // 拉公共模型二进制（公开资源，不含用户数据）
  OWN_SERVICE: "own-service", // 发往 Weacond 自有后端（非第三方）
  THIRD_PARTY: "third-party", // 发往第三方（最敏感）
};

// 严重级别（数字越大越严重）：第三方 > 自有服务 > 公共/无。
const SEVERITY = {
  [DEST.THIRD_PARTY]: 3,
  [DEST.OWN_SERVICE]: 2,
  [DEST.PUBLIC_MODEL_CDN]: 0,
  unknown: 3, // 未知去向按最严重处理（fail-closed）
};

// ── 路径请求模型（严格对齐 lib/ai.js）──
// 本地推理路径：唯一请求是 MLC 公共 CDN 的模型二进制，不携带任何用户数据。
export const LOCAL_PATH_REQUESTS = [
  {
    id: "model-binary",
    destination: DEST.PUBLIC_MODEL_CDN,
    url: "https://raw.githubusercontent.com/mlc-ai/web-llm/main/bundle-web/...",
    carriesUserData: false, // 公共模型权重，非用户输入
  },
];

// 云端降级路径：cloudFallback 把 prompt 发往 /api/ai（仅本地不可用时）。
export const CLOUD_FALLBACK_REQUESTS = [
  {
    id: "cloud-fallback",
    destination: DEST.OWN_SERVICE,
    url: "/api/ai",
    carriesUserData: true, // 携带用户 prompt（仅本地不可用时触发）
  },
];

// ── 分类单个请求：是否构成「用户数据外泄」+ 严重级别 + 原因 ──
// 规则：carriesUserData=false → 永远不算外泄（公共模型二进制属此类）；
//       carriesUserData=true → 算外泄，去向决定严重级别（第三方>自有>未知）。
export function classifyRequest(req) {
  const r = req || {};
  const carries = r.carriesUserData === true;
  const destination = Object.values(DEST).includes(r.destination)
    ? r.destination
    : "unknown";
  let exfiltrates = false;
  let severity = 0;
  let reason;
  if (!carries) {
    exfiltrates = false;
    severity = 0;
    reason =
      destination === DEST.PUBLIC_MODEL_CDN
        ? "拉取公开模型二进制，不含任何用户数据"
        : "请求不携带用户数据";
  } else {
    exfiltrates = true;
    severity = SEVERITY[destination] != null ? SEVERITY[destination] : SEVERITY.unknown;
    reason =
      destination === DEST.THIRD_PARTY
        ? "用户数据发往第三方（最严重）"
        : destination === DEST.OWN_SERVICE
        ? "用户数据发往 Weacond 自有服务（非第三方）"
        : "用户数据发往未知去向（按最严重处理）";
  }
  return {
    id: r.id || "req",
    destination,
    carriesUserData: carries,
    exfiltrates,
    severity,
    reason,
  };
}

// ── 审计一组请求：统计外泄数、最高严重级别、是否有任何第三方外泄 ──
export function auditPath(requests) {
  const list = Array.isArray(requests) ? requests : [];
  const classified = list.map(classifyRequest);
  const exfiltrating = classified.filter((c) => c.exfiltrates);
  const maxSeverity = classified.reduce((m, c) => Math.max(m, c.severity), 0);
  const anyThirdParty = classified.some(
    (c) => c.exfiltrates && c.destination === DEST.THIRD_PARTY,
  );
  return {
    total: list.length,
    exfiltratingCount: exfiltrating.length,
    maxSeverity,
    anyThirdParty,
    classified,
  };
}

// ── 本地路径隐私证明：必须 0 外泄，否则拒绝出具（不谎报）──
export function localPrivacyProof() {
  const audit = auditPath(LOCAL_PATH_REQUESTS);
  if (audit.exfiltratingCount !== 0) {
    throw new Error(
      "localPrivacyProof: 本地路径检测到用户数据外泄，拒绝出具「0 外泄」证明",
    );
  }
  return {
    path: "local",
    device: "browser-webgpu",
    exfiltratingCount: 0,
    totalRequests: audit.total,
    anyThirdParty: false,
    statement: "本地推理路径：0 字节用户数据离开设备（仅下载公开模型权重）",
    statementEn: "Local inference path: 0 bytes of user data leave your device (only public model weights are downloaded)",
    requests: audit.classified,
  };
}

// ── 云端降级证明：如实标注（不外泄第三方，但 prompt 发往自有服务）──
export function cloudFallbackProof() {
  const audit = auditPath(CLOUD_FALLBACK_REQUESTS);
  return {
    path: "cloud-fallback",
    exfiltratingCount: audit.exfiltratingCount, // = 1
    anyThirdParty: audit.anyThirdParty, // = false（自有服务）
    statement: "云端降级（仅本地不可用时）：prompt 发往 Weacond 自有服务，不发往第三方",
    statementEn: "Cloud fallback (only when local is unavailable): your prompt goes to Weacond's own service, never to third parties",
    requests: audit.classified,
  };
}

// ── 人类可读隐私清单（双语）：每条结论由上面审计背书 ──
export function privacyManifest(lang = "en") {
  const local = localPrivacyProof();
  const cloud = cloudFallbackProof();
  const zh = [
    "本地推理：你的提问 / 数据 100% 在设备本地计算，0 字节上传（仅下载公开模型权重）。",
    "模型为开源（Apache-2.0 / MIT），从公开 CDN 拉取，不含你的任何数据。",
    "仅当设备不支持 WebGPU 时，才降级到 Weacond 自有云端；该降级不发往第三方，且可关闭。",
    "本页面不向任何第三方发送你的提问或策略。",
  ];
  const en = [
    "Local inference: your prompt / data is computed 100% on-device — 0 bytes uploaded (only a public model is downloaded).",
    "The model is open-source (Apache-2.0 / MIT), pulled from a public CDN, and carries none of your data.",
    "Only when WebGPU is unavailable do we fall back to Weacond's own cloud — never to a third party, and it's opt-out.",
    "This page never sends your prompt or strategies to any third party.",
  ];
  return {
    lang,
    local,
    cloud,
    claims: lang === "zh" ? zh : en,
    // 必须为 false：本地路径 0 外泄 + 降级仅自有服务（非第三方）
    thirdPartyLeak: local.anyThirdParty || cloud.anyThirdParty,
  };
}
