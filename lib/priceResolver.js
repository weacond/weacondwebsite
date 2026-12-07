// lib/priceResolver.js — 把「告警涉及的 ticker 集合」解析为「ticker → 现价」映射
//
// 价格告警主线的一环：cron 周期调本函数取最新价，再喂给 lib/alertDispatch.runAlertEvaluation。
// 价格源复用 lib/marketdata_real.js 的 fetchRealCandlesStrict（§0{gggg}：失败一律抛错 →
// 计入 missing/errors，绝不拿 mock 价当真实价）；本层只做编排，零上游耦合。
//
// 设计（镜像项目招牌范式）：
//  - 纯编排 + 注入：fetchCandles(ticker) => Promise<Array<candle>> 可注入（测试用假实现，无网络）；
//    生产默认走 fetchRealCandles。
//  - 现价 = 该 ticker 最近一根 candle 的 close（升序 candle 数组的最后一根）。
//  - 逐 ticker 失败不阻断其余（graceful）；取不到的计入 missing / errors，绝不中断整体。
//  - 去重 + 归一化大写；并发上限（默认 3）避免打满上游配额。
//  - live 标记：任一 ticker 取到真实价即 live=true（供消费方区分真/降级）。

/**
 * 从 candle 数组取现价（最后一根 close）。
 * @param {Array<{close:number}>} candles
 * @returns {number|null}
 */
export function lastClose(candles) {
  const arr = Array.isArray(candles) ? candles : [];
  if (arr.length === 0) return null;
  const c = arr[arr.length - 1];
  const p = Number(c && c.close);
  // 有效现价必须 > 0：0 / 负 / NaN / null 一律视为「无有效价」（Number(null)===0 是陷阱，须显式排除）
  return Number.isFinite(p) && p > 0 ? p : null;
}

/**
 * 解析 ticker 集合 → { [TICKER]: price }。
 * @param {string|string[]} tickers
 * @param {object} [opts]
 * @param {(t:string)=>Promise<any>|any} [opts.fetchCandles] 注入取数函数（缺省走 marketdata_real）
 * @param {number} [opts.concurrency=3] 并发上限
 * @param {string} [opts.source] 透传给默认 fetchCandles
 * @param {string} [opts.apiKey]  透传给默认 fetchCandles
 * @returns {Promise<{ prices: Record<string, number>, live: boolean, requested: string[], missing: string[], errors: number }>}
 */
export async function resolvePrices(tickers, opts = {}) {
  const fetchCandles =
    typeof opts.fetchCandles === "function"
      ? opts.fetchCandles
      : async (sym) => {
          // 惰性 import，避免把 marketdata_real 拉进纯测试；生产默认取数。
          // 用严格版（§0{gggg}）：上游失败/限流/无 key 一律抛错 → 走下方 catch 计 missing/errors，
          // 绝不静默降级 mock——否则告警管线会基于随机游走假价推送 live:true 的告警。
          const mod = await import("./marketdata_real.js");
          return mod.fetchRealCandlesStrict({ symbol: sym, source: opts.source, apiKey: opts.apiKey });
        };

  // 归一化大写 + 去重，保持稳定顺序
  const uniq = [];
  const seen = new Set();
  for (const t of Array.isArray(tickers) ? tickers : [tickers]) {
    const key = String(t || "").toUpperCase().trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    uniq.push(key);
  }

  const prices = {};
  const missing = [];
  let errors = 0;
  let live = false;

  // 无取数器 / 空集合 → 直接空结果（graceful，绝不抛）
  if (!fetchCandles || uniq.length === 0) {
    return { prices, live: false, requested: uniq, missing: uniq.slice(), errors };
  }

  // 简单并发池：固定 worker 数，逐个领取任务
  let cursor = 0;
  async function worker() {
    while (cursor < uniq.length) {
      const sym = uniq[cursor++];
      try {
        const candles = await fetchCandles(sym);
        const p = lastClose(candles);
        if (p == null) {
          missing.push(sym);
        } else {
          prices[sym] = p;
          live = true;
        }
      } catch (_e) {
        errors += 1;
        missing.push(sym);
      }
    }
  }
  const pool = Math.min(Math.max(1, Number(opts.concurrency) || 3), uniq.length);
  await Promise.all(Array.from({ length: pool }, worker));

  return { prices, live, requested: uniq, missing, errors };
}
