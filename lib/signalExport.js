// lib/signalExport.js — 信号表格 CSV 导出（纯函数、零依赖、SSR 安全）
//
// 波十九（付费权益兑现审计）兑现 PutSeller 方案的「导出表格」承诺：
// 定价页承诺了「导出表格」但 /signals 页此前没有任何导出代码——空头发票。
// 本模块把信号数组转成 CSV 文本；downloadCsv 负责浏览器端 Blob 下载。
//
// 诚实不变量：dataMode（demo/partial/live）写进 CSV 每一行——
// 导出文件自带「示例数据」标注，绝不冒充实时行情（与页面三态徽章同一语义）。
// BOM（\uFEFF）只由 downloadCsv 添加（兼容 Excel 中文列）；
// buildSignalsCsv 输出无 BOM 纯文本，可在 node 测试中直接断言。

export const SIGNAL_CSV_COLUMNS = [
  { key: "ticker", header: "ticker" },
  { key: "name", header: "name" },
  { key: "score", header: "composite_score" },
  { key: "direction", header: "direction" },
  { key: "ivRank", header: "iv_rank" },
  { key: "source", header: "source" },
  { key: "dataMode", header: "data_mode" },
];

// CSV 单元格转义：逗号/引号/换行 → 包引号，内部引号翻倍（RFC 4180）
function csvCell(value) {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * signals → CSV 文本（表头 + 每信号一行，\n 行尾，尾随换行）。
 * @param {Array<{ticker:string,name:string,score:number,direction:string,ivRank:number,source:string}>} signals
 * @param {{dataMode?: "demo"|"partial"|"live"}} opts 非法/缺省 → "demo"（fail-safe 诚实标注）
 * @returns {string} 无 BOM 的 CSV 文本
 */
export function buildSignalsCsv(signals, opts = {}) {
  if (!Array.isArray(signals)) {
    throw new TypeError("buildSignalsCsv: signals must be an array");
  }
  const dataMode =
    opts.dataMode === "live" || opts.dataMode === "partial" ? opts.dataMode : "demo";
  const header = SIGNAL_CSV_COLUMNS.map((c) => c.header).join(",");
  const rows = signals.map((s) =>
    SIGNAL_CSV_COLUMNS.map((c) =>
      csvCell(c.key === "dataMode" ? dataMode : s?.[c.key])
    ).join(",")
  );
  return [header, ...rows].join("\n") + "\n";
}

/**
 * 浏览器端下载 CSV（Blob + a.click，与 /strategies downloadReport 同模式）。
 * SSR / 非浏览器环境返回 false 不抛错（调用方无需守卫）。
 * @param {string} filename 如 "weacond-signals-2026-12-10.csv"
 * @param {string} csvText buildSignalsCsv 的输出
 * @returns {boolean} 是否真正触发了下载
 */
export function downloadCsv(filename, csvText) {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  // 前置 BOM：Excel（Windows 中文 locale）打开不乱码
  const blob = new Blob(["\uFEFF", csvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}