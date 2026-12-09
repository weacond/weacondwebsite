import { useState } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import CrossLinks from "../components/CrossLinks";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import CalcLd from "../components/CalcLd";
import StructuredData from "../components/StructuredData";
import { howToLd, breadcrumbLd } from "../lib/jsonLd";
import { analyzeSupportResistance } from "../lib/supportResistance";
import { generateMockCandles, PRESET_MARKETS } from "../lib/marketdata";
import SeoHead from "../components/SeoHead";

const MARKET_KEYS = ["SPY_2023", "BTC_2022", "NDX_2021", "VIX_2020"]; // 演示行情（排除 CUSTOM——无预置 config）

export default function SupportResistancePage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [market, setMarket] = useState("SPY_2023");
  const [swingWindow, setSwingWindow] = useState("2");
  const [tolerancePct, setTolerancePct] = useState("0.75");
  const [bufferPct, setBufferPct] = useState("0.25");
  const [confirmBars, setConfirmBars] = useState("3");

  // 确定性模拟行情（seeded）→ 纯函数分析，SSR/CSR 输出一致，无 hydration 失配
  const preset = PRESET_MARKETS[market] || PRESET_MARKETS.SPY_2023;
  const candles = generateMockCandles(preset.config);
  const r = analyzeSupportResistance(candles, {
    swingWindow: Number(swingWindow),
    tolerancePct: Number(tolerancePct),
    bufferPct: Number(bufferPct),
    confirmBars: Number(confirmBars),
    lang, // lib 读 o.lang：EN 模式输出英文 assumptions（缺省 zh，向后兼容）
  });

  const stateMeta = {
    breakout_up: { label: L.stateUp, cls: "bg-green-50 text-green-800 border-green-200", icon: "🚀" },
    breakdown_down: { label: L.stateDown, cls: "bg-red-50 text-red-800 border-red-200", icon: "🔻" },
    inside: { label: L.stateInside, cls: "bg-slate-50 text-slate-600 border-slate-200", icon: "⏸" },
  };
  const kindMeta = {
    support: { label: L.kindSupport, cls: "text-blue-700 bg-blue-50" },
    resistance: { label: L.kindResistance, cls: "text-red-700 bg-red-50" },
    at: { label: L.kindAt, cls: "text-slate-600 bg-slate-100" },
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title} — Weacond</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/support-resistance" />
      </Head>
      <CalcLd slug="support-resistance" />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/support-resistance"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: L.titleEn, href: "/support-resistance" }]),
      ]} />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-3xl">🧱</span>
            <h1 className="text-3xl font-bold">{L.title}</h1>
          </div>
          <p className="text-slate-500 mb-8">{L.subtitle}</p>

          {/* 输入区 */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-4">
            <div className="font-semibold mb-3">{L.inputTitle}</div>
            <label className="block text-sm mb-3">
              <span className="text-slate-600">{L.market}</span>
              <select
                value={market}
                onChange={(e) => setMarket(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
              >
                {MARKET_KEYS.map((k) => <option key={k} value={k}>{lang === "en" ? (PRESET_MARKETS[k].labelEn || PRESET_MARKETS[k].label) : PRESET_MARKETS[k].label}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Field label={L.swingWindow} value={swingWindow} onChange={setSwingWindow} min={1} max={10} />
              <Field label={L.tolerance} value={tolerancePct} onChange={setTolerancePct} min={0.05} max={5} step="0.05" />
              <Field label={L.buffer} value={bufferPct} onChange={setBufferPct} min={0} max={3} step="0.05" />
              <Field label={L.confirmBars} value={confirmBars} onChange={setConfirmBars} min={1} max={20} />
            </div>
            <p className="text-xs text-slate-400 mt-3">{L.inputNote}</p>
          </div>

          {/* ① 突破状态 */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-4">
            <div className="font-semibold mb-3">① {L.breakoutTitle}</div>
            {r.valid ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
                  <Stat label={L.lastClose} value={fmt(r.lastClose)} />
                  <Stat label={L.swingCount} value={String(r.swingCount)} />
                  <Stat label={L.levelCount} value={String(r.levelCount)} />
                  <Stat label={L.topStrength} value={r.levels[0] ? String(r.levels[0].strength) : "—"} />
                </div>
                {(() => {
                  const m = stateMeta[r.breakout.state] || stateMeta.inside;
                  const extra = r.breakout.state !== "inside" ? ` @ ${fmt(r.breakout.levelPrice)} · ${r.breakout.touches}${L.touchesSuffix}` : "";
                  return (
                    <div className={`rounded-lg border px-4 py-3 text-sm font-medium ${m.cls}`}>
                      {m.icon} {m.label}{extra}
                    </div>
                  );
                })()}
              </>
            ) : (
              <p className="text-amber-600 text-sm">⚠️ {r.reason}</p>
            )}
          </div>

          {/* ② 水平位表 */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-4">
            <div className="font-semibold mb-3">② {L.levelsTitle}</div>
            {r.valid && r.levels.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-400 border-b border-slate-100">
                      <th className="py-2 pr-3">{L.price}</th>
                      <th className="py-2 pr-3">{L.kind}</th>
                      <th className="py-2 pr-3">{L.distance}</th>
                      <th className="py-2 pr-3">{L.touches}</th>
                      <th className="py-2">{L.strength}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.levels.map((l, i) => {
                      const km = kindMeta[l.kind] || kindMeta.at;
                      return (
                        <tr key={i} className="border-b border-slate-50">
                          <td className="py-2 pr-3 font-semibold">{fmt(l.price)}</td>
                          <td className="py-2 pr-3"><span className={`text-xs px-2 py-0.5 rounded-full ${km.cls}`}>{km.label}</span></td>
                          <td className="py-2 pr-3 text-slate-500">{l.distancePct > 0 ? "+" : ""}{l.distancePct}%</td>
                          <td className="py-2 pr-3 text-slate-500">{l.touches}</td>
                          <td className="py-2">
                            <div className="flex items-center gap-2">
                              <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${l.strength}%` }} />
                              </div>
                              <span className="text-xs text-slate-500">{l.strength}</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : r.valid ? (
              <p className="text-slate-400 text-sm">{L.noLevels}</p>
            ) : null}
            {r.valid && (
              <ul className="text-xs text-slate-500 mt-3 space-y-1">
                {r.assumptions.map((a, i) => <li key={i}>· {a}</li>)}
              </ul>
            )}
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">{L.disclaimer}</p>
        </div>
      </section>
      <CrossLinks slug="support-resistance" />
      <Footer />
    </div>
  );
}

function fmt(n) {
  return Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—";
}
function Field({ label, value, onChange, min, max, step }) {
  return (
    <label className="block text-sm">
      <span className="text-slate-600">{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step || "any"}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
      />
    </label>
  );
}
function Stat({ label, value, cls }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`font-semibold ${cls || ""}`}>{value}</div>
    </div>
  );
}

const zh = {
  title: "支撑/阻力位与突破检测",
  titleEn: "Support & Resistance Levels",
  subtitle: "分形摆动点 → 聚类水平位 → 强度评分 → 收盘突破确认——技术面引擎，纯浏览器计算，数据不出端。",
  inputTitle: "输入",
  market: "演示行情（本地确定性模拟）",
  swingWindow: "摆动窗口 ±N 根",
  tolerance: "聚类容差 %",
  buffer: "突破缓冲 %",
  confirmBars: "确认回看 N 根",
  inputNote: "水平位是统计参考而非预测保证。参数越激进（小窗口/大容差）摆动点与聚类数量差异越大，可对比观察稳健性。",
  breakoutTitle: "突破状态（收盘价确认）",
  lastClose: "最新收盘",
  swingCount: "摆动点",
  levelCount: "水平位",
  topStrength: "最强强度",
  stateUp: "向上突破",
  stateDown: "向下跌破",
  stateInside: "区间之内（无确认突破）",
  touchesSuffix: " 次触碰",
  levelsTitle: "水平位（强度降序）",
  price: "价格",
  kind: "类型",
  kindSupport: "支撑",
  kindResistance: "阻力",
  kindAt: "当前价位",
  distance: "距离",
  touches: "触碰",
  strength: "强度",
  noLevels: "当前参数下未聚类出水平位（试试减小容差或减小摆动窗口）",
  howToTitle: "如何用支撑/阻力位与突破检测工具",
  howTo: [
    "选择演示行情（SPY/BTC/NDX/VIX 本地确定性模拟）",
    "调整摆动窗口、聚类容差、突破缓冲与确认回看参数",
    "卡① 看突破状态：收盘越过水平位缓冲带即确认（🚀/🔻/⏸）",
    "卡② 按强度降序看水平位：触碰次数 + 新近度合成 0–100 分",
    "对比不同参数下水平位是否稳定——稳定才可信（稳健性检验）",
  ],
  disclaimer: "演示数据为本地生成的确定性模拟，非真实行情；水平位与突破状态是统计参考而非预测保证，不构成投资建议。接入真实数据源属产品门禁（数据商合同）。",
};

const en = {
  title: "Support & Resistance Levels",
  titleEn: "Support & Resistance Levels",
  subtitle: "Fractal swing points → clustered levels → strength scoring → close-confirmed breakout detection — the technical engine, computed locally in your browser.",
  inputTitle: "Inputs",
  market: "Demo market (local deterministic simulation)",
  swingWindow: "Swing window ±N bars",
  tolerance: "Cluster tolerance %",
  buffer: "Breakout buffer %",
  confirmBars: "Confirm lookback N bars",
  inputNote: "Levels are statistical references, not predictive guarantees. More aggressive params (small window / wide tolerance) shift swing and cluster counts — compare to test robustness.",
  breakoutTitle: "Breakout state (close-confirmed)",
  lastClose: "Last close",
  swingCount: "Swings",
  levelCount: "Levels",
  topStrength: "Top strength",
  stateUp: "Breakout up",
  stateDown: "Breakdown down",
  stateInside: "Inside range (no confirmed breakout)",
  touchesSuffix: " touches",
  levelsTitle: "Levels (by strength)",
  price: "Price",
  kind: "Type",
  kindSupport: "Support",
  kindResistance: "Resistance",
  kindAt: "At price",
  distance: "Distance",
  touches: "Touches",
  strength: "Strength",
  noLevels: "No levels clustered under current params (try a smaller tolerance or swing window)",
  howToTitle: "How to use the Support & Resistance tool",
  howTo: [
    "Pick a demo market (SPY/BTC/NDX/VIX, local deterministic simulation)",
    "Tune swing window, cluster tolerance, breakout buffer and confirm lookback",
    "Card ① shows the breakout state: a close beyond the level's buffer confirms it (🚀/🔻/⏸)",
    "Card ② ranks levels by strength: touch count + recency composite into 0–100",
    "Compare whether levels stay stable across params — stability is the credibility test",
  ],
  disclaimer: "Demo data is locally generated deterministic simulation, not real quotes; levels and breakout states are statistical references, not predictive guarantees — not investment advice. Live data feeds are a product gate (data-vendor contracts).",
};