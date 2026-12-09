import { useState } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import CrossLinks from "../components/CrossLinks";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import CalcLd from "../components/CalcLd";
import StructuredData from "../components/StructuredData";
import { howToLd, breadcrumbLd } from "../lib/jsonLd";
import { cspYield, wheelAsymmetry, rollTiming } from "../lib/cspWheel";
import SeoHead from "../components/SeoHead";

export default function CspWheelPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  // CSP 收益卡
  const [spot, setSpot] = useState("100");
  const [strike, setStrike] = useState("90");
  const [premium, setPremium] = useState("3");
  const [dte, setDte] = useState("30");
  const [iv, setIv] = useState("0.30");
  // Wheel 不对称卡
  const [callPremium, setCallPremium] = useState("0.8");
  const [callStrike, setCallStrike] = useState("110");
  // Roll 时机卡
  const [intrinsic, setIntrinsic] = useState("0");
  const [origPremium, setOrigPremium] = useState("3");

  const y = cspYield({ spot: Number(spot), strike: Number(strike), premium: Number(premium), dte: Number(dte), iv: Number(iv) }, lang);
  const w = wheelAsymmetry({ spot: Number(spot), putStrike: Number(strike), putPremium: Number(premium), callStrike: Number(callStrike), callPremium: Number(callPremium), putDte: Number(dte), callDte: Number(dte) }, lang);
  const r = rollTiming({ premium: Number(premium), intrinsic: Number(intrinsic), dte: Number(dte), origPremium: Number(origPremium) }, lang);
  const sevColor = { none: "text-green-700", mild: "text-slate-600", moderate: "text-amber-700", severe: "text-red-700" };
  const rollColor = { hold: "text-green-700", watch: "text-amber-700", now: "text-red-700" };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title} — Weacond</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/csp-wheel" />
      </Head>
      <CalcLd slug="csp-wheel" />
      <StructuredData data={[
        howToLd(L.howToTitle, L.howTo, "/csp-wheel"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: L.titleEn, href: "/csp-wheel" }]),
      ]} />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-3xl">🛞</span>
            <h1 className="text-3xl font-bold">{L.title}</h1>
          </div>
          <p className="text-slate-500 mb-8">{L.subtitle}</p>

          {/* 输入区：三卡共用一组基础输入 */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-4">
            <div className="font-semibold mb-3">{L.inputTitle}</div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Field label={L.spot} value={spot} onChange={setSpot} min={0.01} />
              <Field label={L.putStrike} value={strike} onChange={setStrike} min={0.01} />
              <Field label={L.putPremium} value={premium} onChange={setPremium} min={0} />
              <Field label={L.dte} value={dte} onChange={setDte} min={1} />
              <Field label={L.iv} value={iv} onChange={setIv} min={0} max={5} step="0.01" />
              <Field label={L.callStrike} value={callStrike} onChange={setCallStrike} min={0.01} />
              <Field label={L.callPremium} value={callPremium} onChange={setCallPremium} min={0} />
              <Field label={L.intrinsic} value={intrinsic} onChange={setIntrinsic} min={0} />
              <Field label={L.origPremium} value={origPremium} onChange={setOrigPremium} min={0} />
            </div>
            <p className="text-xs text-slate-400 mt-3">{L.inputNote}</p>
          </div>

          {/* ① CSP 收益 */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-4">
            <div className="font-semibold mb-3">① {L.yieldTitle}</div>
            {y.valid ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <Stat label={L.capital} value={`$${fmt(y.capital)}`} />
                  <Stat label={L.annualized} value={pct(y.annualizedReturn)} />
                  <Stat label={L.singleYield} value={pct(y.yieldOnCapital)} />
                  <Stat label={L.breakeven} value={`$${fmt(y.breakeven)}`} />
                  <Stat label={L.discount} value={pct(y.discountToSpot)} />
                  <Stat label={L.ifAssigned} value={pct(y.returnIfAssigned)} />
                  <Stat label={L.asgProb} value={y.assignmentProb != null ? pct(y.assignmentProb) : "—"} />
                  <Stat label={L.profitZone} value={y.returnIfAssigned >= 0 ? L.profitZoneYes : L.profitZoneNo} />
                </div>
                <ul className="text-xs text-slate-500 mt-3 space-y-1">
                  {y.assumptions.map((a, i) => <li key={i}>· {a}</li>)}
                </ul>
              </>
            ) : (
              <p className="text-amber-600 text-sm">⚠️ {y.reason}</p>
            )}
          </div>

          {/* ② Wheel 不对称 */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-4">
            <div className="font-semibold mb-3">② {L.wheelTitle}</div>
            {w.valid ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <Stat label={L.putAnnualized} value={pct(w.putAnnualized)} />
                  <Stat label={L.callAnnualized} value={pct(w.callAnnualized)} />
                  <Stat label={L.ratio} value={w.ratio.toFixed(2)} />
                  <Stat label={L.severity} value={L.sev[w.severity]} cls={sevColor[w.severity]} />
                </div>
                <div className={`rounded-lg px-4 py-3 mt-3 text-sm font-medium ${w.wheelBreaks ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"}`}>
                  {w.wheelBreaks ? "⚠️ " : "✅ "}{w.rationale}
                </div>
                <ul className="text-xs text-slate-500 mt-3 space-y-1">
                  {w.assumptions.map((a, i) => <li key={i}>· {a}</li>)}
                </ul>
              </>
            ) : (
              <p className="text-amber-600 text-sm">⚠️ {w.reason}</p>
            )}
          </div>

          {/* ③ Roll 时机 */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-4">
            <div className="font-semibold mb-3">③ {L.rollTitle}</div>
            {r.valid ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <Stat label={L.extrinsic} value={`$${fmt(r.extrinsic)}`} />
                  <Stat label={L.remaining} value={pct(r.remainingPct)} />
                  <Stat label={L.runway} value={`${r.decayRunwayDays.toFixed(1)}d`} />
                  <Stat label={L.rollWindow} value={L.roll[r.rollWindow]} cls={rollColor[r.rollWindow]} />
                </div>
                <div className={`rounded-lg px-4 py-3 mt-3 text-sm font-medium ${r.rollWindow === "now" ? "bg-red-50 text-red-800" : r.rollWindow === "watch" ? "bg-amber-50 text-amber-800" : "bg-green-50 text-green-800"}`}>
                  {r.rationale}
                </div>
                <ul className="text-xs text-slate-500 mt-3 space-y-1">
                  {r.assumptions.map((a, i) => <li key={i}>· {a}</li>)}
                </ul>
              </>
            ) : (
              <p className="text-amber-600 text-sm">⚠️ {r.reason}</p>
            )}
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">{L.disclaimer}</p>
        </div>
      </section>
      <CrossLinks slug="csp-wheel" />
      <Footer />
    </div>
  );
}

function fmt(n) {
  return Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—";
}
function pct(n) {
  return Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "—";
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
  title: "卖Put 收益与 Wheel 分析",
  titleEn: "CSP Yield & Wheel Analysis",
  subtitle: "押金、年化、被行权口径、Wheel 断裂检测与 Roll 时机——卖权三合一，纯浏览器计算，数据不出端。",
  inputTitle: "输入（三卡共用）",
  inputNote: "权利金/内在价值均为每股口径（美元）。IV 用小数（0.30 = 30%）。缺 IV 则不算被行权概率。",
  spot: "现价 Spot",
  putStrike: "Put 行权价",
  putPremium: "Put 权利金",
  dte: "距到期天数 DTE",
  iv: "IV（可选）",
  callStrike: "Call 行权价",
  callPremium: "Call 权利金",
  intrinsic: "内在价值（已虚值多少）",
  origPremium: "初始权利金",
  yieldTitle: "CSP 收益（现金担保卖 Put）",
  capital: "押金",
  annualized: "年化收益",
  singleYield: "单期收益",
  breakeven: "盈亏平衡价",
  discount: "折价幅度",
  ifAssigned: "被行权口径",
  asgProb: "被行权概率",
  profitZone: "被行权仍不亏？",
  profitZoneYes: "是（权利金覆盖）",
  profitZoneNo: "否（有浮亏）",
  wheelTitle: "Wheel 不对称（被行权后接得上吗）",
  putAnnualized: "Put 侧年化",
  callAnnualized: "Call 侧年化",
  ratio: "Call/Put 比",
  severity: "断裂等级",
  sev: { none: "均衡", mild: "轻微", moderate: "中度", severe: "严重" },
  rollTitle: "Roll 时机（ARI 家族）",
  extrinsic: "外在价值",
  remaining: "剩余外在价值",
  runway: "衰减跑道",
  rollWindow: "Roll 窗口",
  roll: { hold: "持有", watch: "盯盘", now: "立即 roll/平仓" },
  howToTitle: "如何用卖Put收益与 Wheel 分析工具",
  howTo: [
    "填入现价、Put 行权价、权利金与距到期天数",
    "可选填 IV（小数）以计算被行权概率 N(−d2)",
    "卡① 看押金、年化、盈亏平衡与被行权口径收益",
    "填 Call 侧权利金与行权价，卡② 检测被行权后 wheel 是否断裂",
    "卡③ 用外在价值与初始权利金判断 roll/平仓时机",
  ],
  disclaimer: "所有概率为模型口径（风险中性），非真实世界预测；年化是简单年化非复利；本工具仅供教育参考，不构成投资建议。",
};

const en = {
  title: "CSP Yield & Wheel Analysis",
  titleEn: "CSP Yield & Wheel Analysis",
  subtitle: "Capital, annualized yield, assignment view, wheel-break detection & roll timing — all three in one, computed locally in your browser.",
  inputTitle: "Inputs (shared by all cards)",
  inputNote: "Premium/intrinsic are per-share (USD). IV as decimal (0.30 = 30%). Assignment probability requires IV.",
  spot: "Spot",
  putStrike: "Put strike",
  putPremium: "Put premium",
  dte: "Days to expiry (DTE)",
  iv: "IV (optional)",
  callStrike: "Call strike",
  callPremium: "Call premium",
  intrinsic: "Intrinsic value (how ITM)",
  origPremium: "Original premium",
  yieldTitle: "CSP yield (cash-secured put)",
  capital: "Capital",
  annualized: "Annualized",
  singleYield: "Single-period",
  breakeven: "Breakeven",
  discount: "Discount to spot",
  ifAssigned: "If assigned",
  asgProb: "Assignment prob.",
  profitZone: "Still profitable if assigned?",
  profitZoneYes: "Yes (premium covers)",
  profitZoneNo: "No (unrealized loss)",
  wheelTitle: "Wheel asymmetry (can the call side carry on?)",
  putAnnualized: "Put-side annualized",
  callAnnualized: "Call-side annualized",
  ratio: "Call/Put ratio",
  severity: "Break severity",
  sev: { none: "Balanced", mild: "Mild", moderate: "Moderate", severe: "Severe" },
  rollTitle: "Roll timing (ARI family)",
  extrinsic: "Extrinsic value",
  remaining: "Remaining extrinsic",
  runway: "Decay runway",
  rollWindow: "Roll window",
  roll: { hold: "Hold", watch: "Watch", now: "Roll/close now" },
  howToTitle: "How to use the CSP Yield & Wheel Analysis tool",
  howTo: [
    "Enter spot, put strike, premium and days to expiry",
    "Optionally enter IV (decimal) to get the N(−d2) assignment probability",
    "Card ① shows capital, annualized yield, breakeven and the if-assigned view",
    "Enter call premium/strike; card ② detects whether the wheel breaks after assignment",
    "Card ③ uses extrinsic value vs original premium to time your roll/close",
  ],
  disclaimer: "All probabilities are model-based (risk-neutral), not real-world forecasts; annualization is simple, not compounded; for education only — not investment advice.",
};
