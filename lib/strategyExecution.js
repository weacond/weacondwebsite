// lib/strategyExecution.js — 投稿策略的「执行模型」（手册 §8 创作者生态：把投稿策略跑进引擎）
//
// 设计取向（安全优先，无沙箱）：
//   一个投稿策略「可执行」当且仅当它携带【已知内置 strategyKey + 在界内的 params】。
//   ——绝不执行任意代码 / 表达式 / 用户上传的逻辑，因此无需代码沙箱、确定性可测、零注入面。
//   这是「把投稿策略在引擎里重跑」的安全解释：复用 STRATEGY_REGISTRY（ma_cross / donchian_breakout 等），
//   创作者只能选择「基于某个内置策略 + 调它的参数」，而非提交可执行代码。
//
// 单一事实源：参数边界/枚举来自 STRATEGY_REGISTRY，本文件只做「抽取 + 校验 + 夹紧」，
// 返回 runFullBackTest 可直接消费的 { strategyKey, params }（运行所需的 symbol/tf/interval/capital
// 等由调用方提供——它们是「跑哪段行情」，属引擎上下文，非策略定义）。
//
// 纯函数、SSR/Edge 安全、可单测；无网络、无 Supabase。
import { STRATEGY_REGISTRY } from "./backtest.js";

// 从投稿的 backtest jsonb（或任意 spec）抽取可执行规范 { strategyKey, params }。
// 兼容三种位置：spec.executable / spec.run / 顶层 spec.strategyKey（迁移期前向兼容）。
// 取不到已知 key 或无对象 → null（非可执行，调用方回退到展示已发布指标）。
export function extractExecutable(spec) {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return null;
  const s =
    (spec.executable && typeof spec.executable === "object" && !Array.isArray(spec.executable)
      ? spec.executable
      : spec.run && typeof spec.run === "object" && !Array.isArray(spec.run)
      ? spec.run
      : spec);
  const key = s.strategyKey ?? s.strategy_key;
  if (typeof key !== "string" || !key) return null;
  const rawParams =
    s.params && typeof s.params === "object" && !Array.isArray(s.params) ? s.params : {};
  return { strategyKey: key, params: rawParams };
}

// 把注册表的 params 声明归一为 [{ key, meta }]：数组形式取 item.key；对象形式取键名。
// 供 buildExecutableRun 统一遍历，调用方无需关心声明形态。
export function normalizeParamDefs(params) {
  if (Array.isArray(params)) return params.map((item) => (item && item.key ? { key: item.key, meta: item } : null)).filter(Boolean);
  if (params && typeof params === "object") return Object.entries(params).map(([key, meta]) => ({ key, meta }));
  return [];
}

// 把抽取到的规范【校验 + 夹紧】到 STRATEGY_REGISTRY 的边界，产出可跑的 { strategyKey, params }。
//  - key 不在注册表 → { ok:false, error:'unknown_strategy' }（绝不猜、绝不放行未知策略）
//  - 数值参数（min/max/default）：缺失/非有限 → default；越界 → 夹到 [min,max]
//  - 枚举参数（带 values）：缺失/非法 → default（绝不放行枚举外的值）
//  - overrides（运行期覆盖，如用户微调）先合并再夹，保证安全
// 返回 { ok, strategyKey, params }；params 仅含注册表声明的参数（剔除创作者乱填的杂项键）。
//
// 兼容两种参数声明：数组 [{key,default,min,max,step?}]（现行）与对象 {key:{...}}（前向兼容）；
// 每种再兼容数值（min/max）与枚举（values）两种形态。
export function buildExecutableRun(spec, overrides = {}) {
  const ex = extractExecutable(spec);
  if (!ex) return { ok: false, error: "not_executable", strategyKey: null, params: {} };
  const def = STRATEGY_REGISTRY[ex.strategyKey];
  if (!def) return { ok: false, error: "unknown_strategy", strategyKey: ex.strategyKey, params: {} };

  const merged = { ...ex.params, ...(overrides && typeof overrides === "object" ? overrides : {}) };
  const params = {};
  for (const { key, meta } of normalizeParamDefs(def.params)) {
    if (!key) continue;
    let v = merged[key];
    if (Array.isArray(meta.values)) {
      // 枚举：必须在 values 内，否则回落 default
      if (v == null || v === "" || !meta.values.includes(v)) v = meta.default;
    } else {
      // 数值：缺失/非有限 → default；再夹到 [min,max]
      v = v == null || v === "" ? meta.default : Number(v);
      if (!Number.isFinite(v)) v = meta.default;
      if (meta.min != null && v < meta.min) v = meta.min;
      if (meta.max != null && v > meta.max) v = meta.max;
    }
    params[key] = v;
  }
  return { ok: true, strategyKey: ex.strategyKey, params };
}

// 该 spec 是否可执行（已知 key + 能产出合法参数）。
export function isExecutable(spec) {
  return buildExecutableRun(spec).ok === true;
}

// 投稿 backtest jsonb 是否携带可执行规范（用于「重跑 vs 仅展示已发布指标」的分流，前向兼容旧投稿）。
export function hasExecutableSpec(backtest) {
  return extractExecutable(backtest) != null;
}