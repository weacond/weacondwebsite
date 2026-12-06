// lib/publicLedger.js — 公开验证账本引擎（指纹链 · 纯函数、SSR/Edge 安全、可单测）
//
// 蓝图 2026-12：「建立『不可证伪』的权威：尽早自动化积累公开的实盘/回测记录。」
// 指纹链已有（lib/backtest.js：backtestFingerprint/verifyFingerprint——对
// 策略/参数/配置/数据窗口做 SHA-256，防「展示 A、卖 B」）；本引擎在其上叠
// 「账本」抽象，供 /verify 公开页与后续市场徽章复用：
//   normalizeLedgerEntry — 条目归一+校验（坏形状 → { valid:false, reason }，永不抛）
//   verifyLedgerEntry    — 用 spec 重算指纹，三态 verified / mismatch / undetermined
//   summarizeLedger      — 汇总计数（含 invalid）
//   buildDemoLedger      — 演示账本（runner 可注入，同 strategyExecution 的 seam 范式）
//
// 反幻觉原则：
//   - 演示条目强制 demo:true——绝伪装真实业绩；指标/指纹必须来自 runner 实算；
//   - runner 抛错/缺指纹/缺 K 线 → 诚实 { valid:false, reason }，绝不假装成功；
//   - spec 原样保留（不做 undefined→{} 之类归一）：指纹对 JSON 键序/存在性敏感，
//     任何「顺手归一」都可能把 verified 变成 mismatch。
//
// 复用（单一事实源）：verifyFingerprint / backtestFingerprint ← lib/backtest.js。

import { verifyFingerprint } from "./backtest.js";

export const LEDGER_STATUS = {
  VERIFIED: "verified",       // spec 重算 == 上报指纹
  MISMATCH: "mismatch",       // 重算 != 上报（篡改或口径漂移）
  UNDETERMINED: "undetermined", // 缺指纹 / 坏形状——无法判定（诚实呈现，不猜）
};

const FP_RE = /^[0-9a-f]{64}$/;

// ── 1) 条目归一 + 校验 ──
// 输入 { id?, title?, spec:{strategy,params?,config?,candles?}, fingerprint?, metrics?, demo?, dataSource?, note? }
// 输出 { valid, entry?|reason }。fingerprint 允许大小写/首尾空白（trim+lower）；
// 其余字段只做类型防护，不改语义。
export function normalizeLedgerEntry(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, reason: "entry must be an object" };
  }
  const spec = input.spec && typeof input.spec === "object" && !Array.isArray(input.spec) ? input.spec : null;
  if (!spec || typeof spec.strategy !== "string" || spec.strategy.trim() === "") {
    return { valid: false, reason: "spec.strategy (non-empty string) is required" };
  }
  let fp = null;
  if (input.fingerprint != null) {
    if (typeof input.fingerprint !== "string") return { valid: false, reason: "fingerprint must be a string or absent" };
    fp = input.fingerprint.trim().toLowerCase();
    if (fp === "") fp = null;
    else if (!FP_RE.test(fp)) return { valid: false, reason: "fingerprint must be 64-char hex" };
  }
  return {
    valid: true,
    entry: {
      id: typeof input.id === "string" && input.id !== "" ? input.id : null,
      title: typeof input.title === "string" ? input.title : "",
      spec, // 原样保留（见头注：指纹对键序/存在性敏感）
      fingerprint: fp,
      metrics: input.metrics && typeof input.metrics === "object" && !Array.isArray(input.metrics) ? input.metrics : null,
      demo: input.demo === true,
      dataSource: typeof input.dataSource === "string" && input.dataSource !== "" ? input.dataSource : "unknown",
      note: typeof input.note === "string" ? input.note : "",
    },
  };
}

// ── 2) 单条目验证（重算指纹，三态）──
// 输出 { status, ok, mismatch, expected?, reported?, reason? }
export function verifyLedgerEntry(entry) {
  const norm = normalizeLedgerEntry(entry && typeof entry === "object" && "spec" in entry ? entry : entry?.entry);
  const e = norm.valid ? norm.entry : null;
  if (!norm.valid || !e) {
    return { status: LEDGER_STATUS.UNDETERMINED, ok: false, mismatch: false, reason: norm.reason || "invalid entry" };
  }
  if (!e.fingerprint) {
    return { status: LEDGER_STATUS.UNDETERMINED, ok: false, mismatch: false, reason: "no_fingerprint" };
  }
  const v = verifyFingerprint(e.spec, e.fingerprint);
  return {
    status: v.ok ? LEDGER_STATUS.VERIFIED : LEDGER_STATUS.MISMATCH,
    ok: v.ok,
    mismatch: v.mismatch,
    expected: v.expected,
    reported: v.reported,
  };
}

// ── 3) 汇总计数 ──
// 接受 buildDemoLedger 输出（{valid,entry?,status?}）或裸条目数组，两种都吃。
export function summarizeLedger(entries = []) {
  const out = { total: 0, verified: 0, mismatch: 0, undetermined: 0, invalid: 0 };
  for (const item of Array.isArray(entries) ? entries : []) {
    out.total++;
    if (item && typeof item === "object" && item.valid === false) { out.invalid++; continue; }
    const entry = item && typeof item === "object" && item.entry ? item.entry : item;
    const v = verifyLedgerEntry(entry);
    out[v.status] = (out[v.status] || 0) + 1;
  }
  return out;
}

// ── 4) 演示账本（runner 可注入；生产注入 runFullBacktest，测试注入假 runner）──
// 输入 specs: [{ id?, title?, strategy, params?, config?, candles?, preset?, dataSource? }]
// runner(spec) → { fingerprint?, metrics? }（须返回 fingerprint；缺 → 该条 undetermined，不硬凑）
// 输出 [{ valid, entry, status, reason? }]，每条都带 demo:true——演示数据绝不伪装真实业绩。
export function buildDemoLedger(specs = [], runner) {
  if (!Array.isArray(specs)) return [];
  const run = typeof runner === "function" ? runner : null;
  return specs.map((s) => {
    if (!s || typeof s !== "object") return { valid: false, reason: "spec item must be an object", demo: true };
    const strategy = typeof s.strategy === "string" ? s.strategy : "";
    if (strategy === "") return { valid: false, reason: "strategy is required", demo: true };
    let fingerprint = null;
    let metrics = null;
    let runnerSpec; // runner 实算所用 spec——条目必须存同一份，否则重验时 data 窗口不符
    if (run) {
      try {
        const r = run(s) || {};
        if (typeof r.fingerprint === "string") fingerprint = r.fingerprint;
        if (r.metrics && typeof r.metrics === "object") metrics = r.metrics;
        // 生产约定：runner 返回实际喂给回测的 spec（含真实 K 线数组 rawCandles）
        if (r.spec && typeof r.spec === "object") runnerSpec = r.spec;
      } catch {
        // runner 抛错 → 诚实降级为无指纹条目（undetermined），绝不让整页崩
      }
    }
    const norm = normalizeLedgerEntry({
      id: s.id,
      title: s.title,
      // spec：runner 实算所用优先（指纹自洽），否则用调用方传入的（含 candles 时同样可重验）
      spec: runnerSpec || { strategy, params: s.params, config: s.config, candles: s.candles },
      fingerprint,
      metrics,
      demo: true, // 强制：演示条目永远带标
      dataSource: typeof s.dataSource === "string" ? s.dataSource : "demo",
      note: typeof s.note === "string" ? s.note : "",
    });
    if (!norm.valid) return { valid: false, reason: norm.reason, demo: true };
    const v = verifyLedgerEntry(norm.entry);
    return { valid: true, entry: norm.entry, status: v.status, reason: v.reason };
  });
}

// ── 5) 数据窗口 → 最小 K 线展开（粘贴重验工具用）──
// 指纹只覆盖数据身份 {n, start, end}（见 backtestFingerprint）——用户无需粘贴全量
// K 线，给出窗口三元组即可重验。展开成 n 根占位 K 线（首根 date=start、末根 date=end）。
// graceful：n 非数/≤0 → 0 根；n=1 → 单根 date=start（start 与 end 同值读取）。
export function specFromCandlesMeta(input) {
  const { strategy, params, config, n, start, end } = input && typeof input === "object" ? input : {};
  const count = Math.max(0, Math.floor(Number.isFinite(Number(n)) ? Number(n) : 0));
  const candles = [];
  for (let i = 0; i < count; i++) {
    const date = i === 0 ? (typeof start === "string" ? start : "") : i === count - 1 && typeof end === "string" ? end : "";
    candles.push({ date });
  }
  return {
    strategy: typeof strategy === "string" ? strategy : "",
    params,
    config,
    candles,
  };
}

export default buildDemoLedger;