"use client";
import { useState, useMemo } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import CrossLinks from "../components/CrossLinks";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import CalcLd from "../components/CalcLd";
import StructuredData from "../components/StructuredData";
import { howToLd, breadcrumbLd } from "../lib/jsonLd";
import { maxPain, MAXPAIN_PRESETS } from "../lib/maxPain";
const zh = {
  title: "Max Pain 最大痛点计算器",
  subtitle:
    "期权 Max Pain：使所有未平仓期权买方总内在价值最小的结算价，常被视为到期日股价磁心。支持钟形/均匀 OI 与偏斜。教育性参考，非投资建议。",
  howToTitle: "如何使用 Max Pain 计算器",
  howTo: [
    "输入现价、合约规模，选择 OI 模型（钟形/均匀）。",
    "用偏斜滑块调节看多/看跌 OI 的相对权重。",
    "读取最大痛点价、相对现价偏移与卖方在痛点处的赔付节省。",
  ],
  spotLabel: "现价 Spot",
  contractLabel: "合约规模",
  pctLabel: "行权价范围 ±%",
  oiModelLabel: "OI 模型",
  oiSpreadLabel: "钟形宽度",
  oiSkewLabel: "OI 偏斜(看多偏重)",
  modelText: { bell: "钟形", uniform: "均匀" },
  presetLabels: {
    equity: "股票(对称 OI)",
    callHeavy: "看多 OI 偏重(痛点下移)",
    putHeavy: "看跌 OI 偏重(痛点上移)",
    crypto: "加密(宽 IV / 均匀 OI)",
  },
  resultTitle: "结果",
  maxPainLabel: "最大痛点价",
  driftLabel: "相对现价偏移",
  savedLabel: "卖方赔付节省",
  strikesLabel: "行权价数",
  painLabel: "痛点总赔付",
  learnTitle: "学习",
  learn:
    "Max Pain（最大痛点）是到期结算价上使「所有未平仓期权的买方总内在价值」最小、即卖方总赔付最少的价格，常被视为到期日股价被「吸」向的磁心——因卖方在痛点处利润最大、买方总痛点最大。本工具用合成未平仓量(OI)剖面：对称 OI 时痛点≈现价（钟形剖面关于现价对称，加权中心即现价）；看多 OI 偏重时痛点下移（大量看多把价格「压」向更低结算），看跌 OI 偏重时痛点上移。注意：Max Pain 是启发式磁心而非预测，OI 为合成假设（非真实行情），强趋势中价格可长期偏离痛点，应结合其它指标。",
};
const en = {
  title: "Max Pain Calculator",
  subtitle:
    "Options Max Pain: the settlement price minimizing total intrinsic value of all outstanding options to holders — often seen as the expiry magnet. Supports bell/uniform OI and skew. Educational, not investment advice.",
  howToTitle: "How to use the Max Pain calculator",
  howTo: [
    "Enter spot and contract size; pick the OI model (bell/uniform).",
    "Use the skew slider to weight call vs. put OI.",
    "Read the max-pain price, its drift vs. spot, and the writers' payout saved at pain.",
  ],
  spotLabel: "Spot",
  contractLabel: "Contract size",
  pctLabel: "Strike range ±%",
  oiModelLabel: "OI model",
  oiSpreadLabel: "Bell width",
  oiSkewLabel: "OI skew (call-heavy)",
  modelText: { bell: "Bell", uniform: "Uniform" },
  presetLabels: {
    equity: "Equity (symmetric OI)",
    callHeavy: "Call-heavy OI (pain ↓)",
    putHeavy: "Put-heavy OI (pain ↑)",
    crypto: "Crypto (wide IV, uniform OI)",
  },
  resultTitle: "Results",
  maxPainLabel: "Max pain",
  driftLabel: "Drift vs. spot",
  savedLabel: "Writers' payout saved",
  strikesLabel: "Strikes",
  painLabel: "Total payout at pain",
  learnTitle: "Learn",
  learn:
    "Max Pain is the settlement price at which the total intrinsic value of all outstanding options to holders is minimized — equivalently, the price where option writers' total payout is smallest and profit is largest — and is often seen as the expiry 'magnet' for the underlying. This tool uses a synthetic open-interest (OI) profile: with symmetric OI the pain ≈ spot (a bell profile is symmetric about spot, so its weighted center is spot); call-heavy OI pulls the pain down (many calls 'push' the settlement lower) and put-heavy OI pulls it up. Note: Max Pain is a heuristic magnet, not a forecast; OI here is a synthetic assumption (not live data), and in strong trends price can stay far from pain — read it with other indicators.",
};
function fmtMoney(x) {
  if (!Number.isFinite(x)) return "—";
  return "$" + x.toLocaleString("en-US", { maximumFractionDigits: 0 });
}
function fmtX(x) {
  if (!Number.isFinite(x)) return "—";
  return x.toFixed(2);
}

export default function MaxPainPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [spot, setSpot] = useState(100);
  const [contract, setContract] = useState(100);
  const [pct, setPct] = useState(0.1);
  const [oiModel, setOiModel] = useState("bell");
  const [oiSpread, setOiSpread] = useState(0.1);
  const [oiSkew, setOiSkew] = useState(0);

  const res = useMemo(
    () =>
      maxPain({
        spot,
        contractSize: contract,
        pct,
        oiModel,
        oiSpread,
        oiSkew,
      }),
    [spot, contract, pct, oiModel, oiSpread, oiSkew],
  );
  const applyPreset = (p) => {
    setSpot(p.spot);
    setPct(p.pct);
    setOiModel(p.oiModel);
    setOiSpread(p.oiSpread);
    setOiSkew(p.oiSkew);
  };
  const driftColor =
    res.valid && res.driftPct < 0 ? "text-emerald-600" : res.valid && res.driftPct > 0 ? "text-rose-600" : "text-slate-400";

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head><title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/max-pain" />
      </Head>
      <CalcLd slug="max-pain" />
      <StructuredData items={[
        howToLd(L.howToTitle, L.howTo, "/max-pain"),
        breadcrumbLd([{ name: "Home", href: "/" }, { name: "Max Pain", href: "/max-pain" }]),
      ]} />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-6">{L.subtitle}</p>
          <div className="flex flex-wrap gap-2 mb-6">
            {Object.values(MAXPAIN_PRESETS).map((p) => (
              <button key={p.id} onClick={() => applyPreset(p)}
                className="px-3 py-1.5 rounded-full text-xs bg-white border border-slate-200 hover:border-indigo-300 transition">
                {L.presetLabels[p.id] || p.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 mb-6">
            <label className="block">
              <span className="text-xs text-slate-500">{L.spotLabel}</span>
              <input type="number" value={spot} min={0} step={1}
                onChange={(e) => setSpot(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.contractLabel}</span>
              <input type="number" value={contract} min={1} step={1}
                onChange={(e) => setContract(Math.max(1, parseInt(e.target.value) || 1))}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.pctLabel}</span>
              <input type="number" value={pct * 100} min={1} step={1}
                onChange={(e) => setPct(Math.max(0.01, (parseFloat(e.target.value) || 1) / 100))}
                className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono" />
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">{L.oiModelLabel}</span>
              <div className="flex gap-2 mt-1">
                {["bell", "uniform"].map((m) => (
                  <button key={m} onClick={() => setOiModel(m)}
                    className={"flex-1 px-3 py-2 rounded-lg text-sm border transition " +
                      (oiModel === m ? "bg-indigo-600 text-white border-indigo-600" : "bg-white border-slate-200 hover:border-indigo-300")}>
                    {L.modelText[m]}
                  </button>
                ))}
              </div>
            </label>
            {oiModel === "bell" && (
              <label className="block col-span-2">
                <span className="text-xs text-slate-500">{L.oiSpreadLabel}（{(oiSpread * 100).toFixed(0)}%）</span>
                <input type="range" min={3} max={30} value={oiSpread * 100}
                  onChange={(e) => setOiSpread(parseInt(e.target.value) / 100)}
                  className="w-full mt-2" />
              </label>
            )}
            <label className="block col-span-2">
              <span className="text-xs text-slate-500">{L.oiSkewLabel}（{oiSkew > 0 ? "+" : ""}{(oiSkew * 100).toFixed(0)}%）</span>
              <input type="range" min={-100} max={100} value={oiSkew * 100}
                onChange={(e) => setOiSkew(parseInt(e.target.value) / 100)}
                className="w-full mt-2" />
            </label>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
            <h2 className="text-sm font-semibold text-slate-700 mb-3">{L.resultTitle}</h2>
            {res.valid ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-xs text-slate-400">{L.maxPainLabel}</div>
                  <div className="font-mono text-2xl text-indigo-600">{fmtX(res.maxPain)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.driftLabel}</div>
                  <div className={"font-mono text-lg " + driftColor}>
                    {res.driftPct > 0 ? "+" : ""}{res.driftPct.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.savedLabel}</div>
                  <div className="font-mono text-lg text-emerald-600">
                    {(res.savedPct * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">{L.strikesLabel}</div>
                  <div className="font-mono text-lg">{res.strikes.length}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-xs text-slate-400">{L.painLabel}</div>
                  <div className="font-mono text-base text-slate-700">{fmtMoney(res.totalAtPain)}</div>
                </div>
              </div>
            ) : (
              <p className="text-slate-400 text-sm">
                {lang === "en" ? "Enter a positive spot price." : "请输入正的现价。"}
              </p>
            )}
          </div>
          <div className="bg-indigo-50 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-indigo-900 mb-2">{L.learnTitle}</h2>
            <p className="text-sm text-indigo-800 leading-relaxed">{L.learn}</p>
          </div>
        </div>
      </section>
      <CrossLinks slug="max-pain" />
      <Footer />
    </div>
  );
}

