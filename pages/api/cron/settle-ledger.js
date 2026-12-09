// pages/api/cron/settle-ledger.js — 信号账本结算 cron（Phase B：发行 → 结算管道的结算端）
//
// 守护顺序（对齐 cron/news-alerts.js 范式；恒不 500）：
//   非 GET/POST      → 405
//   cronGuard 未过   → 401（LEDGER_SETTLE_CRON_SECRET || ALERTS_CRON_SECRET；未配则放行 + note）
//   未配 service key → 200 { inert:true, reason:"not_configured" }（优雅降级，页面/调用方不崩）
//   无 open 条目     → 200 { settled:0, note }
//   取价             → fetchRealCandlesStrict（AV key → yfinance 兜底；全败 → no_price 桶）
//   回写             → writeOutcome（uuid/outcome 形状校验在 lib 内；失败逐条计数显式返回）
//
// 诚实不变量：
//   · 绝不用 mock 价结算——fetchRealCandlesStrict 任何失败都抛错（不静默回退 mock），
//     取不到价的条目进 no_price 桶等下一轮，绝不猜价。
//   · settle_meta 按符号记录真实来源（alphaVantage/yfinance）+ priceMode:"strict"，可溯源。
//   · 已结算条目由 loadOpenEntries（outcome is null）天然排除；lib 层另有 already_settled 双保险。
//   · 结算回写只动 outcome/settled_at/settle_meta/updated_at —— 与 DB 不可变 trigger 白名单一致，
//     发行快照永不被 cron 触碰（哈希链 stability 的数据层闭环）。
//
// 配额注意：AV 免费层 25 req/day（5/min）——账本标的数超过配额时部分标的顺延下一轮
// （no_price 桶可见），或升级数据源（见 docs/PHASEB_PLAN.md §1 选型）。

export const config = { runtime: "edge" };
import { toEdge } from "../../../lib/edge-res.js";
import { getSupabaseServiceClient } from "../../../lib/supabase.js";
import { passesCronGuard } from "../../../lib/cronGuard.js";
import { loadOpenEntries, planSettlement, writeOutcome } from "../../../lib/ledgerStore.js";
import { fetchRealCandlesStrict } from "../../../lib/marketdata_real.js";

// 单标的最新收盘价：AV（需 key）→ yfinance 兜底；全部失败/非法 → null（绝不猜价）。
async function fetchLatestClose(symbol, apiKey) {
  const attempts = apiKey
    ? [{ source: "alphaVantage" }, { source: "yfinance" }]
    : [{ source: "yfinance" }];
  for (const a of attempts) {
    try {
      const candles = await fetchRealCandlesStrict({
        symbol,
        source: a.source,
        apiKey,
        outputsize: "compact",
        interval: "daily",
      });
      const last = Array.isArray(candles) && candles.length > 0 ? candles[candles.length - 1] : null;
      if (last && typeof last.close === "number" && Number.isFinite(last.close) && last.close > 0) {
        return { price: last.close, source: a.source };
      }
    } catch (_e) {
      // 该源失败 → 试下一源；全败 → null（条目进 no_price 桶）
    }
  }
  return null;
}

async function handler(req, res) {
  try {
    if (req.method !== "GET" && req.method !== "POST") {
      return res.status(405).json({ ok: false, error: "method_not_allowed" });
    }
    const cronSecret = process.env.LEDGER_SETTLE_CRON_SECRET || process.env.ALERTS_CRON_SECRET || "";
    if (!passesCronGuard(req, cronSecret)) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const client = getSupabaseServiceClient();
    if (!client) {
      return res.status(200).json({
        ok: true, inert: true, reason: "not_configured",
        note: "未配置 NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY —— 结算跳过（优雅降级）",
      });
    }
    const loaded = await loadOpenEntries(client);
    if (!loaded.ok) {
      return res.status(200).json({ ok: false, reason: loaded.reason }); // 恒 200，不 500
    }
    if (loaded.entries.length === 0) {
      return res.status(200).json({ ok: true, settled: 0, open: 0, note: "无未结算条目", invalidRows: loaded.invalid });
    }

    // 取价（逐标的；顺序执行避开 AV 5/min 限流；失败标 no_price 不阻塞他标）
    const apiKey = process.env.ALPHA_VANTAGE_API_KEY || "";
    const asOf = new Date().toISOString();
    const priceMap = {};
    const priceSources = {};
    const symbols = [...new Set(loaded.entries.map((e) => e.symbol).filter(Boolean))];
    for (const symbol of symbols) {
      const got = await fetchLatestClose(symbol, apiKey);
      if (got) {
        priceMap[symbol] = got.price;
        priceSources[symbol] = got.source;
      }
    }

    // 结算规划（source 占位 "unknown"；真实来源按符号在回写时用 priceSources 覆盖——诚实标注）
    const plan = planSettlement(loaded.entries, priceMap, asOf, "unknown");
    let wrote = 0;
    const failedWrites = [];
    for (const r of plan.results) {
      if (!r.settled) continue;
      const entry = loaded.entries[r.index];
      if (!entry || typeof entry.id !== "string" || entry.id === "") {
        failedWrites.push({ index: r.index, reason: "no_id" }); // DB 行必有 uuid；走到这 = 数据异常，显式上报
        continue;
      }
      const w = await writeOutcome(client, {
        id: entry.id,
        outcome: r.outcome,
        settledAt: asOf,
        meta: { source: priceSources[entry.symbol] || "unknown", priceMode: "strict" },
      });
      if (w.ok) wrote++;
      else failedWrites.push({ index: r.index, reason: w.reason });
    }

    return res.status(200).json({
      ok: true,
      asOf,
      openTotal: loaded.entries.length,
      invalidRows: loaded.invalid,
      settled: plan.settled,
      open: plan.open,
      noPrice: plan.noPrice,
      invalid: plan.invalid,
      error: plan.error,
      wrote,
      failedWrites,
      note: !cronSecret ? "未配置 LEDGER_SETTLE_CRON_SECRET（或 ALERTS_CRON_SECRET）—— 本地/灰度放行" : undefined,
    });
  } catch (err) {
    // 兜底：恒 200 + 显式错误（cron 绝不 500；错误可见但不打断调度）
    return res.status(200).json({ ok: false, reason: `internal:${(err && err.message) || "unknown"}` });
  }
}

export default toEdge(handler);