import { useState } from "react";
import Navbar from "../components/Navbar";
import { useLanguage } from "../contexts/LanguageContext";
import CurrencyToggle from "../components/CurrencyToggle";
import { formatMoneyShort } from "../lib/currency.js";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import PlanCta from "../components/PlanCta";
import PlanFinder from "../components/PlanFinder";
import Footer from "../components/Footer";


export default function PricingPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [currency, setCurrency] = useState("usd");

  const plans = [
    { key:"free", name:"Free", price_month:0, price_year:0, badge:null, type:"free",
      features:L.plans.free, cta:L.ctaFree, ctaHref:"/login", hl:false },
    { key:"basic", name:"Basic", price_month:9.9, price_year:99, badge:null, type:"paid",
      features:L.plans.basic, cta:L.ctaStart, ctaHref:"/login", hl:false },
    { key:"putseller", name:"PutSeller", price_month:29.9, price_year:299, badge:L.rec, type:"paid",
      features:L.plans.putseller, cta:L.ctaStart, ctaHref:"/login", hl:true },
    { key:"proquant", name:"ProQuant", price_month:149, price_year:1490, badge:null, type:"paid",
      features:L.plans.proquant, cta:L.ctaStart, ctaHref:"/login", hl:false },
    { key:"enterprise", name:"Enterprise", price_month:999, price_year:null, badge:null, type:"contact",
      features:L.plans.enterprise, cta:L.ctaContact, ctaHref:"/contact", hl:false },
  ];

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head><title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/pricing" />
</Head>
      <Navbar />
      <section className="pt-28 pb-16 px-4">
        <div className="max-w-6xl mx-auto text-center">
          <h1 className="text-4xl font-bold mb-4">{L.title}</h1>
          <p className="text-lg text-slate-600 max-w-2xl mx-auto mb-6">{L.subtitle}</p>
          <div className="mb-6 flex justify-center">
            <CurrencyToggle currency={currency} onChange={setCurrency} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-6 items-start">
            {plans.map((p) => (
              <div key={p.key}
                className={`relative p-6 transition-all ${p.hl ? "rounded-2xl bg-indigo-600 text-white shadow-xl ring-4 ring-indigo-200 md:-translate-y-2" : "wc-card hover:shadow-md"}`}>
                {p.badge && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 text-xs font-bold px-3 py-1 rounded-full bg-yellow-400 text-yellow-900">
                    {p.badge}
                  </div>
                )}
                <h3 className={`text-lg font-bold mb-1 ${p.hl?"text-white":"text-slate-900"}`}>{p.name}</h3>
                <div className="mb-4">
                  {p.price_month > 0 ? (
                    <div>
                      <span className={`text-3xl font-bold ${p.hl?"text-white":"text-slate-900"}`}>{formatMoneyShort(p.price_month * 100, currency)}</span>
                      <span className={`text-sm ${p.hl?"text-indigo-200":"text-slate-500"}`}>{L.perMonth}</span>
                      {p.price_year && <p className={`text-xs mt-1 ${p.hl?"text-indigo-200":"text-slate-400"}`}>{L.annualNote(formatMoneyShort(p.price_year * 100, currency), Math.round((1-p.price_year/(p.price_month*12))*100))}</p>}
                    </div>
                  ) : (
                    <div>
                      <span className="text-3xl font-bold">{p.key==="free"?L.free:formatMoneyShort(p.price_month * 100, currency)+L.perMonthPlus}</span>
                      {p.key==="enterprise"&&<p className="text-xs text-slate-400 mt-1">{L.customQuote}</p>}
                    </div>
                  )}
                </div>
                <ul className="space-y-2 mb-6 text-sm">
                  {p.features.map((f,i)=>(
                    <li key={i} className="flex items-start gap-2">
                      <span className={p.hl?"text-indigo-200":"text-green-500"}>✓</span>
                      <span className={p.hl?"text-indigo-100":"text-slate-600"}>{f}</span>
                    </li>
                  ))}
                </ul>
                <PlanCta plan={p} lang={lang} highlight={p.hl} />
              </div>
            ))}
          </div>
          {currency === "myr" && (
            <p className="mt-6 text-xs text-slate-500">{L.settleNote}</p>
          )}
          {/* 决策辅助(人体工程学+行为心理学)：把 5 档选择过载收敛为「按目标匹配 1 档」。 */}
          <PlanFinder plans={plans} />
          {/* 支付方式 */}
          <div className="mt-16 max-w-3xl mx-auto wc-card p-8">
            <h3 className="text-xl font-bold mb-4">{L.paymentTitle}</h3>
            <div className="grid md:grid-cols-2 gap-4 text-sm text-slate-600">
              <div>💳 <strong>{L.payCredit}</strong> — Visa/MC/Amex</div>
              <div>🕓 <strong>{L.payMoreSoon}</strong></div>
            </div>
          </div>
          <div className="mt-8 max-w-3xl mx-auto text-center text-sm text-slate-500">
            <p>{L.refund}</p>
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}

// i18n 修复：此前 /月、年付/省%、免费、按需报价、支付方式、退款政策均为硬编码中文——
// 英文用户在付费决策页看到中文价格条款。全部收进字典（与 plans/features 同源）。
const zh = {
  title:"定价方案", subtitle:"所有方案均支持7天无条件退款。随时取消。",
  rec:"🔥 最推荐", ctaFree:"免费开始", ctaStart:"立即订阅", ctaContact:"联系我们",
  plans:{
    free:["每日信号速报","3天高级体验","基础电子书","全量工具库"],
    basic:["每日技术信号","月度电子书","关注与收藏","基础任务体系","Web Push"],
    putseller:["5-10条卖Put","IV Rank/Fair Value","Greeks摘要","风控建议","导出表格","Push+邮件","黑天鹅模块"],
    proquant:["回测引擎","模拟交易","实时信号","高配API","策略市场","绩效面板"],
    enterprise:["高配API+行情","白标","专属经理","SLA","私有化部署"],
  },
  paymentTitle:"支付方式",
  perMonth:"/月", perMonthPlus:"+/月", free:"免费", customQuote:"按需报价",
  annualNote: (priceStr, savePct) => `年付${priceStr}（省${savePct}%）`,
  payCredit:"信用卡", payMoreSoon:"更多支付方式即将推出（FPX / 电子钱包）",
  settleNote:"显示为令吉参考价（≈4.2）；结算以 USD 计，您的发卡行负责换算。",
  refund:"7天无条件退款（年付除外）。随时取消。",
};
const en = {
  title:"Pricing", subtitle:"7-day refund. Cancel anytime.",
  rec:"🔥 Most Popular", ctaFree:"Start Free", ctaStart:"Subscribe", ctaContact:"Contact",
  plans:{
    free:["Daily signals","3-day trial","Ebooks","Full tool suite"],
    basic:["Daily signals","Ebooks","Watchlist","Tasks","Push"],
    putseller:["5-10 puts","IV Rank","Greeks","Risk","Export","Push+Email","Black Swan"],
    proquant:["Backtest","Paper","Real-time","API","Market","Perf"],
    enterprise:["API+live","White-label","Manager","SLA","Self-host"],
  },
  paymentTitle:"Payment Methods",
  perMonth:"/mo", perMonthPlus:"+/mo", free:"Free", customQuote:"Custom quote",
  annualNote: (priceStr, savePct) => `Annual ${priceStr} (save ${savePct}%)`,
  payCredit:"Credit Card", payMoreSoon:"More payment methods coming soon (FPX / e-wallets)",
  settleNote:"Shown in ringgit for reference (≈4.2); charged in USD — your card issuer converts.",
  refund:"7-day unconditional refund (annual plans excepted). Cancel anytime.",
};
