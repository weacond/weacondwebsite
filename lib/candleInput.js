// lib/candleInput.js — 蜡烛序列解析（OHLC 计算器共用），纯函数
//
// 输入：每根蜡烛一行 "high,low,close"（可含第 4 列 open，忽略）；蜡烛间用换行或分号分隔。
// 输出：[{ high, low, close }]，剔除非正/缺字段行；确定性、零外部依赖。
// 供 stochastic / adx 等需要 OHLC 的指标计算器使用（bollinger/macd 仅需收盘价，用 parsePrices）。
export function parseCandles(input) {
  const raw = String(input == null ? "" : input).split(/[\n;]+/);
  const out = [];
  for (const line of raw) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed
      .split(/[,\s]+/)
      .map((x) => Number(x))
      .filter((x) => Number.isFinite(x));
    // 取前 3 个数字为 high/low/close（第 4 列起忽略）
    if (parts.length >= 3) {
      const high = parts[0],
        low = parts[1],
        close = parts[2];
      if (high > 0 && low > 0 && close > 0) {
        out.push({ high, low, close });
      }
    }
  }
  return out;
}

// 取序列最后一个非 null 值
export function lastValid(arr) {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (Number.isFinite(arr[i])) return arr[i];
  }
  return null;
}
