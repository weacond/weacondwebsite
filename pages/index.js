import Navbar from "../components/Navbar";
import { useLanguage } from "../contexts/LanguageContext";
import Link from "next/link";
import StructuredData from "../components/StructuredData";
import { organizationLd, webApplicationLd, faqLd } from "../lib/jsonLd";
import { TOOLS } from "../lib/toolsIndex";
import FirstRunWelcome from "../components/FirstRunWelcome";
import Head from "next/head";
import { trackEvent } from "../lib/analytics.client";

// 元数据已迁移到下方 <Head>：Pages Router 忽略 App Router 的 `export const metadata`，
// 若只写该导出则 title/meta/OG 不会渲染（SEO 缺陷，曾出现于本首页）。

// 首页 FAQ（诚实、教育性，供 JSON-LD；反幻觉：不编造收益/评分）
// 工具数从注册表派生，避免与 lib/toolsIndex.js 脱节
const TOOL_COUNT = TOOLS.length;
const HOME_FAQ = [
  {
    q: "Weacond 是什么？",
    a: `Weacond 是可验证的期权收入平台：每条荐势都带公开、防篡改、包含亏损的绩效记录——我们不承诺收益，我们出示记录。平台提供三引擎信号（基本面公允价值 + 技术面突破 + 波动率）、回测、本地 AI 与 ${TOOL_COUNT} 个金融计算工具。`,
  },
  {
    q: "Weacond 的信号是投资建议吗？",
    a: "不是。平台提供教育与分析参考，不构成投资建议；据此操作，风险自担。",
  },
  {
    q: "本地 AI 会泄露我的数据吗？",
    a: "本地 AI 在你的浏览器（WebGPU）上运行，策略与数据不出设备；隐私优先。",
  },
  {
    q: "免费版包含哪些功能？",
    a: `免费层含每日信号示例、公允价值与 ${TOOL_COUNT} 个金融计算工具；进阶功能见定价页。`,
  },
  {
    q: "为什么 Weacond 与众不同？",
    a: "单点功能（信号、回测、计算器）人人能做；Weacond 的差异在「可验证」：每条信号发行即入公开账本，防篡改哈希链、亏损如实结算——任何人可独立重算指纹复核。信任靠复核，不靠承诺。",
  },
];

export default function Home() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>
          {lang === "en"
            ? "Weacond — The Verifiable Options-Income Platform"
            : "Weacond — 可验证的期权收入平台"}
        </title>
        <meta
          name="description"
          content={
            lang === "en"
              ? "Weacond is a verifiable options-income platform: tools, backtests and signal records are public — losses included. We don't promise returns; we publish records. Privacy-first local AI keeps data on your device. Educational reference, not investment advice."
              : "Weacond 是可验证的期权收入平台：工具、回测与信号记录公开可查，含亏损。我们不承诺收益，我们出示记录。本地 AI 数据全程不出设备。教育性参考，非投资建议。"
          }
        />
        <meta
          name="keywords"
          content="Weacond,投资教育,理性投资,金融AI,期权,卖Put,公允价值,技术信号,回测,公开账本,可验证记录,financial education,options trading,verifiable options income,privacy first,public ledger"
        />
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href="https://weacond.com/" />
        <meta
          property="og:title"
          content={
            lang === "en"
              ? "Weacond — The Verifiable Options-Income Platform"
              : "Weacond — 可验证的期权收入平台"}
        />
        <meta
          property="og:description"
          content={
            lang === "en"
              ? "Verifiable options-income platform: public, tamper-proof signal records — losses included. We don't promise returns; we publish records."
              : "可验证的期权收入平台：公开、防篡改的信号记录，含亏损。我们不承诺收益，我们出示记录。"}
        />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Weacond" />
        <meta property="og:locale" content={lang === "zh" ? "zh_CN" : "en_US"} />
        <meta property="og:url" content="https://weacond.com/" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta
          name="twitter:title"
          content={
            lang === "en"
              ? "Weacond — The Verifiable Options-Income Platform"
              : "Weacond — 可验证的期权收入平台"}
        />
        <meta
          name="twitter:description"
          content={
            lang === "en"
              ? "Verifiable options-income platform: local AI keeps data on your device; public records, losses included."
              : "可验证的期权收入平台：本地 AI 数据不出设备；记录公开、含亏损。"}
        />
      </Head>
      <Navbar />
      <StructuredData data={[organizationLd(), webApplicationLd(), faqLd(HOME_FAQ)]} />
      {/* Hero */}
      <section className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white py-28 px-4">
        <div className="max-w-5xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 bg-white/10 rounded-full px-4 py-1.5 text-sm mb-8 backdrop-blur">
            <span className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
            {L.heroBadge}
          </div>
          <h1 className="text-4xl md:text-6xl font-bold mb-6 tracking-tight leading-tight">
            {L.heroTitle}
          </h1>
          <p className="text-lg md:text-xl text-slate-300 mb-10 max-w-3xl mx-auto leading-relaxed">
            {L.heroSubtitle}
          </p>
          <div className="flex flex-wrap justify-center gap-4">
            <Link href="/copilot"
              className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold py-4 px-8 rounded-xl transition-all shadow-lg hover:shadow-emerald-500/30">
              {L.ctaCopilot}
            </Link>
            <Link href="/signals"
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-4 px-8 rounded-xl transition-all shadow-lg hover:shadow-indigo-700/30">
              {L.ctaSignals}
            </Link>
            <Link href="/pricing"
              className="bg-white/10 hover:bg-white/20 text-white font-semibold py-4 px-8 rounded-xl transition-all border border-white/20 backdrop-blur">
              {L.ctaPricing}
            </Link>
          </div>
          {/* 信任脊柱（Phase E）：首页直达三块可验证证据——账本 / 验证 / 契约 */}
          <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-slate-300">
            <Link href="/track-record" className="hover:text-white transition-colors">📒 {L.trustLedger}</Link>
            <Link href="/verify" className="hover:text-white transition-colors">🔍 {L.trustVerify}</Link>
            <Link href="/contract" className="hover:text-white transition-colors">📜 {L.trustContract}</Link>
          </div>
          <Link href="/copilot"
            className="mt-8 inline-flex items-center gap-3 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/30 rounded-2xl px-6 py-4 transition-all max-w-2xl mx-auto">
            <span className="text-2xl">🤖</span>
            <span className="text-left">
              <span className="block font-semibold text-emerald-300">{L.copilotHighlightTitle}</span>
              <span className="block text-sm text-slate-300">{L.copilotHighlightDesc}</span>
            </span>
            <span className="ml-1 text-emerald-300">→</span>
          </Link>
          <div className="mt-16 grid grid-cols-1 md:grid-cols-3 gap-6 max-w-3xl mx-auto">
            {[L.engine1, L.engine2, L.engine3].map((e, i) => (
              <div key={i} className="bg-white/5 rounded-xl p-5 border border-white/10 backdrop-blur text-left">
                <div className="text-2xl mb-2">{["📊","📈","⚡"][i]}</div>
                {/* h2：Hero 深色区是 h1 之后的直接子级区块标题（原 h3 造成 heading-order 跳级；
                    视觉不变——样式类保留，仅换语义层级） */}
                <h2 className="font-semibold text-white mb-1">{e.title}</h2>
                <p className="text-sm text-slate-400">{e.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 新手引导：首访 3 步定向（手册 §7「完美的引导新手的系统」，可跳过、localStorage 门控首访一次） */}
      <FirstRunWelcome />

      {/* 信任条：真实数字，不编造（反幻觉） */}
      <section className="bg-white border-y border-slate-100">
        <div className="max-w-5xl mx-auto px-4 py-10 grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
          {[
            { v: `${TOOL_COUNT}`, l: L.trustTools },
            { v: "3", l: L.trustEngines },
            { v: "100%", l: L.trustLocal },
            { v: L.trustFreeV, l: L.trustFreeL },
          ].map((s, i) => (
            <div key={i} className="flex flex-col">
              <div className="text-3xl font-bold text-indigo-600">{s.v}</div>
              <div className="text-sm text-slate-500 mt-1">{s.l}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 为什么不同：差异化护城河（隐私 × 双语 × 从学到用）——单点功能是红海，「同时成立」才是护城河 */}
      <section className="max-w-5xl mx-auto px-4 py-20">
        <h2 className="text-3xl font-bold text-center mb-3 text-slate-900">{L.diffTitle}</h2>
        <p className="text-center text-slate-500 mb-12 max-w-2xl mx-auto">{L.diffSubtitle}</p>
        <div className="grid md:grid-cols-3 gap-6">
          {L.diffPillars.map((p, i) => (
            <div key={i} className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 hover:shadow-md transition-shadow text-center">
              <div className="text-3xl mb-3">{p.icon}</div>
              <h3 className="font-semibold text-slate-900 mb-2">{p.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{p.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 核心功能 */}
      <section className="max-w-5xl mx-auto px-4 py-20">
        <h2 className="text-3xl font-bold text-center mb-12 text-slate-900">{L.featuresTitle}</h2>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {L.features.map((f, i) => (
            <div key={i} className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 hover:shadow-md transition-shadow">
              <div className="text-3xl mb-3 w-12 h-12 flex items-center justify-center rounded-lg bg-indigo-50">{f.icon}</div>
              <h3 className="font-semibold text-slate-900 mb-2">{f.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 计算工具：渐进披露——首屏只放 9 张精选入口，其余收进 /calculators（按 7 类分组） */}
      <section className="max-w-5xl mx-auto px-4 py-20">
        <h2 className="text-3xl font-bold text-center mb-3 text-slate-900">{L.toolsTitle}</h2>
        <p className="text-center text-slate-500 mb-12 max-w-2xl mx-auto">{L.toolsSubtitle}</p>
        <div className="grid md:grid-cols-3 gap-6">
          {L.tools.slice(0, 9).map((f, i) => (
            <Link key={i} href={f.href} className="wc-card p-6 hover:shadow-md transition-shadow block">
              <div className="text-3xl mb-3">{f.icon}</div>
              <h3 className="font-semibold text-slate-900 mb-2">{f.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{f.desc}</p>
            </Link>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap justify-center gap-4">
          <Link href="/calculators"
            className="wc-btn wc-btn-primary">
            {L.toolsAll} · {TOOL_COUNT}
          </Link>
          <Link href="/search"
            className="wc-btn wc-btn-secondary">
            {L.toolsSearch}
          </Link>
        </div>
      </section>

      {/* 定价预览 */}
      <section className="bg-white py-20">
        <div className="max-w-5xl mx-auto px-4 text-center">
          <h2 className="text-3xl font-bold mb-4 text-slate-900">{L.pricingTitle}</h2>
          <p className="text-slate-600 mb-10">{L.pricingSubtitle}</p>
          <Link href="/pricing"
            className="wc-btn wc-btn-primary">
            {L.viewPlans}
          </Link>
        </div>
      </section>

      {/* 理念 + 关于 */}
      <section className="max-w-4xl mx-auto px-4 py-20 text-center">
        <h2 className="text-3xl font-bold mb-6 text-slate-900">{L.philosophyTitle}</h2>
        <p className="text-lg text-slate-600 leading-relaxed mb-12">{L.philosophy}</p>
        <div className="bg-white rounded-2xl p-8 shadow-sm border border-slate-100 text-left max-w-3xl mx-auto">
          <h3 className="text-xl font-bold mb-4">{L.aboutTitle}</h3>
          <p className="text-slate-600 leading-relaxed mb-6">{L.about}</p>
          <Link href="/about" className="text-indigo-600 hover:underline text-sm font-medium">{L.moreAbout}</Link>
        </div>
      </section>

      {/* 本地 AI */}
      <section className="bg-gradient-to-r from-indigo-50 to-violet-50 py-16">
        <div className="max-w-4xl mx-auto px-4 text-center">
          <h2 className="text-2xl font-bold mb-6 text-slate-900">{L.localAITitle}</h2>
          <p className="text-slate-600 leading-relaxed mb-8">{L.localAIDesc}</p>
          <div className="flex justify-center gap-4 flex-wrap">
            {L.aiTags.map((tag, i) => (
              <span key={i} className="bg-white text-sm px-4 py-2 rounded-full shadow-sm border border-slate-200">{tag}</span>
            ))}
          </div>
        </div>
      </section>

      {/* 收尾 CTA */}
      <section className="bg-gradient-to-r from-indigo-600 to-violet-600 text-white py-20">
        <div className="max-w-3xl mx-auto px-4 text-center">
          <h2 className="text-3xl font-bold mb-4">{L.ctaBandTitle}</h2>
          <p className="text-indigo-100 mb-8 text-lg">{L.ctaBandSubtitle}</p>
          <div className="flex flex-wrap justify-center gap-4">
            <Link href="/signals" onClick={() => trackEvent("cta_click", { cta: "home_signals" })} className="bg-white text-indigo-700 hover:bg-indigo-50 font-semibold py-3 px-6 rounded-lg transition-colors">
              {L.ctaSignals}
            </Link>
            <Link href="/pricing" onClick={() => trackEvent("cta_click", { cta: "home_pricing" })} className="bg-white/10 hover:bg-white/20 text-white font-semibold py-3 px-6 rounded-lg transition-colors border border-white/30 backdrop-blur">
              {L.ctaPricing}
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-slate-900 text-slate-400 py-12">
        <div className="max-w-6xl mx-auto px-4">
          {/* 标题层级 h2→h4→h4（原 h3→h4 造成 heading-order 跳级；视觉不变） */}
          <div className="grid md:grid-cols-3 gap-8 mb-8">
            <div>
              <h2 className="text-white font-bold text-lg mb-4">Weacond</h2>
              <p className="text-sm">{L.footerAbout}</p>
            </div>
            <div>
              <h3 className="text-white font-semibold mb-4">{L.navLinks}</h3>
              <div className="flex flex-col gap-2 text-sm">
                {L.footerNav.map((n) => (
                  <Link key={n.href} href={n.href} className="hover:text-white">{n.label}</Link>
                ))}
              </div>
            </div>
            <div>
              <h3 className="text-white font-semibold mb-4">{L.legalLinks}</h3>
              <div className="flex flex-col gap-2 text-sm">
                {L.footerLegal.map((n) => (
                  <Link key={n.href} href={n.href} className="hover:text-white">{n.label}</Link>
                ))}
              </div>
            </div>
          </div>
          <div className="border-t border-slate-700 pt-6 text-center">
            <p className="text-xs mb-2">{L.disclaimer}</p>
            <p className="text-xs">&copy; {new Date().getFullYear()} Weacond</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

const zh = {
  heroBadge: "可验证的期权收入平台",
  heroTitle: "我们不承诺收益，我们出示记录",
  heroSubtitle: "每条荐势都带公开、防篡改、包含亏损的绩效记录。隐私优先：本地 AI 数据全程不出设备，中英双语。",
  trustLedger: "公开账本（含亏损）", trustVerify: "公开验证", trustContract: "诚实契约",
  ctaPricing: "查看方案", ctaSignals: "今日信号",
  ctaCopilot: "本地隐私 AI 副驾驶 →", copilotHighlightTitle: "本地隐私 AI 副驾驶 · 持仓诊断 · 反幻觉", copilotHighlightDesc: "你的持仓永不离开设备：确定性风险诊断 + 本地大模型解释，只讲算好的事实、绝不编造数字。",
  trustTools: "金融工具", trustEngines: "引擎信号", trustLocal: "本地 AI · 数据不出设备",
  trustFreeV: "免费", trustFreeL: "永久起步",
  ctaBandTitle: "准备好开始理性投资了吗？",
  ctaBandSubtitle: "免费体验三引擎信号与全部金融计算工具，本地 AI 全程守护隐私。",
  aiTags: ["🔒 数据不出本地", "⚡ 零推理成本", "📱 浏览器/桌面运行", "🧠 Qwen 7B/14B"],
  diffTitle: "为什么是 Weacond？",
  diffSubtitle: "单点功能人人能做，难的是这三点同时成立——这正是我们的护城河。",
  diffPillars: [
    { icon: "🔒", title: "隐私优先", desc: "本地 AI（WebGPU+Qwen）在你的设备运行，持仓与数据全程不出设备。" },
    { icon: "🌐", title: "中英双语", desc: "同一套工具、信号与教育无缝切换语言，服务华人 + 全球英语投资者。" },
    { icon: "🧾", title: "可验证记录", desc: "每条信号发行即入账：公开、防篡改哈希链、亏损如实结算——任何人可独立重算指纹验证。" },
  ],
  engine1: { title: "基础面", desc: "公允价值模型，识别被低估资产" },
  engine2: { title: "技术面", desc: "突破位/支撑位/趋势评分" },
  engine3: { title: "波动面", desc: "IV Rank / Theta / 黑天鹅对冲" },
  featuresTitle: "核心功能",
  features: [
    { icon: "📊", title: "三引擎信号", desc: "基本面+技术面+波动面合成可解释评分，附数据来源" },
    { icon: "🧠", title: "本地AI", desc: "WebGPU运行Qwen模型，数据永不出本地" },
    { icon: "📚", title: "投资书房", desc: "中英双语电子书，构建理性思维系统" },
    { icon: "📈", title: "回测引擎", desc: "参数化回测，含滑点/佣金/分红假设" },
    { icon: "🌐", title: "宏观情绪", desc: "市场regime识别 + 风险评分 + 资产配置建议" },
    { icon: "⚖️", title: "多策略对比", desc: "多策略并排回测，逐指标高亮最优" },
    { icon: "💼", title: "模拟交易", desc: "虚拟资金模拟盘，信号→下单→平仓全链路" },
    { icon: "⭐", title: "关注列表", desc: "跨标签同步收藏，一键加入模拟盘" },
    { icon: "🎯", title: "任务系统", desc: "3天体验任务引导，完成即解锁高级功能" },
    { icon: "🛡️", title: "黑天鹅模块", desc: "尾部风险检测+对冲建议+教育" },
  ],
  toolsTitle: "计算工具",
  toolsSubtitle: "先用最常用的高频工具；全部工具与 7 大分类在「计算工具集」里",
  toolsAll: "查看全部工具",
  toolsSearch: "搜索工具",
  tools: [
    { icon: "🧭", title: "学习路径", desc: "入门→进阶→高级，串联全部工具的循序渐进课程", href: "/learning" },
    { icon: "🎯", title: "支点计算器", desc: "经典/伍迪/卡马拉拉/斐波那契日内支撑阻力位", href: "/pivots" },
    { icon: "📐", title: "斐波那契", desc: "回撤/扩展关键位，趋势反转与目标", href: "/fibonacci" },
    { icon: "📏", title: "头寸 & Kelly", desc: "风险预算、R:R 盈亏比与最优仓位比例", href: "/position-size" },
    { icon: "📊", title: "组合优化器", desc: "5 种配权对比：夏普、波动、风险平价与有效前沿", href: "/portfolio" },
    { icon: "🛡️", title: "风险仪表盘", desc: "最大回撤/持续/恢复、VaR/CVaR 与六大绩效比率", href: "/risk" },
    { icon: "🔗", title: "相关性 & 分散化", desc: "相关矩阵热力图、分散化比率 DR 与 HHI", href: "/correlation" },
    { icon: "🎲", title: "蒙特卡洛模拟器", desc: "模拟财富路径、终端分布、腰斩/归零概率与扇形图", href: "/montecarlo" },
    { icon: "📝", title: "交易日志 / 业绩", desc: "输入每笔收益，读胜率/盈利因子/期望/连亏与破产概率", href: "/performance" },
    { icon: "🌊", title: "压力测试", desc: "把组合放进 2008 / 2020 / 2022 情景看总损失与资产贡献", href: "/stresstest" },
    { icon: "↩️", title: "回撤恢复", desc: "跌 X% 要涨多少回本？给定 CAGR 算恢复时间", href: "/drawdown" },
    { icon: "🎲", title: "系统模拟", desc: "胜率×盈亏比×下注，模拟净值曲线、回撤与破产概率", href: "/system" },
    { icon: "📈", title: "复利规划", desc: "本金+每月定投按月复利，对比 DCA 与一次性，附 72 法则", href: "/compound" },
    { icon: "⚖️", title: "对冲比率", desc: "给定相关 ρ 与波动，算最小方差对冲比率与残余风险", href: "/hedge" },
    { icon: "🧮", title: "IRR / XIRR", desc: "输入现金流序列，反解内部收益率与年化回报", href: "/xirr" },
    { icon: "🎯", title: "波动目标", desc: "给定目标波动与资产波动，算所需杠杆与头寸规模", href: "/voltarget" },
    { icon: "⚡", title: "杠杆强平", desc: "输入杠杆与价格变动，算放大盈亏、强平价与最大亏损", href: "/leverage" },
    { icon: "🎯", title: "R 倍数", desc: "把盈亏表达为 R，算实际 R、分级与 R 口径期望", href: "/r-multiple" },
    { icon: "📊", title: "加仓均价", desc: "合并原持仓与加仓，算新均价、现价盈亏与到目标距离", href: "/average-entry" },
    { icon: "🔔", title: "Z 分数", desc: "算 Z 分数、正态百分位与分级，用于均值回归与异常检测", href: "/z-score" },
    { icon: "⚖️", title: "波动拖累", desc: "对比算术与几何收益，量化波动对复合终值的拖累", href: "/vol-drag" },
    { icon: "🛡️", title: "ATR 止损", desc: "用 ATR 定止损距离与风险头寸：止损=入场±N·ATR，头寸=风险/距离", href: "/atr-stop" },
    { icon: "🎯", title: "最大偏移", desc: "评估入场/出场质量：MFE 最大浮盈、MAE 最大浮亏、捕获率=盈亏/MFE", href: "/excursion" },
    { icon: "🧮", title: "盈亏平衡", desc: "扣手续费后多少价打平：平衡价=入场·(1±fee)/(∓fee)，并给出扣费后有效 R:R", href: "/breakeven" },
    { icon: "⚠️", title: "破产概率", desc: "由胜率/盈亏比/本金估算破产概率：P=(（q/w)·(1/rr))^B", href: "/risk-ruin" },
    { icon: "🎲", title: "双屏障", desc: "先触目标还是先触止损？P(先触目标)=b/(a+b)，可加漂移", href: "/two-barrier" },
    { icon: "💵", title: "实际回报", desc: "Fisher 方程：实际年化=(1+名义)/(1+通胀)−1，含 Bogle 魔数与购买力", href: "/real-return" },
    { icon: "📈", title: "公允价值", desc: "P/E 回归 + 戈登增长(DDM) + 格雷厄姆安全边际，含上涨空间", href: "/fair-value" },
    { icon: "🪄", title: "杠杆 ETF", desc: "杠杆后年化=L·μ−½·L·(L−1)·σ²，展示波动衰减/损耗", href: "/levered-etf" },
    { icon: "🔀", title: "再平衡", desc: "再平衡溢价≈w₁w₂(σ₁²+σ₂²−2ρσ₁σ₂)，相对买入持有的额外收益", href: "/rebalance" },
    { icon: "🧾", title: "税务亏损", desc: "当年节省=min(亏损,抵免上限)×税率，超限结转，税后净成本", href: "/tax-loss" },
    { icon: "💱", title: "FX 点值", desc: "每点价值=pipSize×头寸/汇率，名义头寸=头寸×汇率，价格变动%", href: "/fx-pip" },
    { icon: "🎯", title: "债券久期", desc: "平价/溢价/折价、当前收益率、麦凯与修正久期（年付息）", href: "/bond" },
    { icon: "💸", title: "税后复利", desc: "税后年化=r·(1−t)，税收拖累=(名义−税后)/名义，税如何侵蚀复利", href: "/tax-drag" },
    { icon: "🪙", title: "保证金融资", desc: "融资成本=借入·利率·(天/365)，占本金比=成本/本金", href: "/margin" },
    { icon: "⚖️", title: "交易期望", desc: "每笔期望=p·赢−(1−p)·输，盈亏因子=总盈/总亏，平衡胜率", href: "/expectancy" },
    { icon: "📈", title: "期权盈亏", desc: "到期盈亏=内在价值∓权利金，盈亏平衡点，最大盈亏（单腿）", href: "/options-payoff" },
    { icon: "💵", title: "到期收益率", desc: "YTM=使债券价格=面值的折现率（二分法求解，年付息）", href: "/ytm" },
    { icon: "🏦", title: "贷款摊销", desc: "等额本息月供=P·r·(1+r)^n/((1+r)^n−1)，总利息，偿还月数", href: "/loan" },
    { icon: "🔄", title: "FX 交叉汇率", desc: "A/C=(A/B)/(B/C)，货币换算，交叉对点值", href: "/fx-cross" },
    { icon: "💰", title: "红利再投资", desc: "第t年红利=P·y·(1+g)^(t−1)，累计红利，收入倍数", href: "/drip" },
    { icon: "⛓️", title: "加密质押", desc: "总奖励=P·((1+apy)^n−1)，净收益率=apy−通胀，通胀侵蚀后终值", href: "/staking" },
    { icon: "📊", title: "组合 Beta", desc: "组合beta=Σwᵢβᵢ，系统回报=β×市场回报，非系统波动分解", href: "/portfolio-beta" },
    { icon: "📅", title: "年金给付", desc: "年金给付PMT=PV·r/(1−(1+r)^−n)，所需储蓄，给付年数", href: "/annuity" },
    { icon: "🎯", title: "目标储蓄", desc: "所需利率=(FV/PV)^(1/n)−1，所需年数，所需定投额，缺口", href: "/goal-solver" },
    { icon: "📐", title: "回撤缩放", desc: "头寸=targetDD/stratDD，缩放收益，每笔最大亏损，风险调整夏普", href: "/drawdown-sizing" },
    { icon: "⚖️", title: "R头寸", desc: "风险金额=账户×risk%，预期盈利=风险×R，最大亏损=风险，期望值", href: "/r-position" },
    { icon: "💰", title: "税后实际", desc: "FV_real=PV×(1+r)^n×(1−tax)/(1+infl)^n，税后实际年化，总损耗", href: "/real-after-tax" },
    { icon: "🎲", title: "概率回报", desc: "E[X]=Σ(p_i×x_i)，方差，标准差，变异系数", href: "/prob-return" },
    { icon: "⏱", title: "时间周期", desc: "t₂+T×φ，斐波那契时间轴预测，下一转折点", href: "/fib-time" },
    { icon: "🎯", title: "凯利公式", desc: "f*=p−q/b，几何增长率，分数凯利", href: "/kelly" },
    { icon: "💵", title: "净现值", desc: "NPV=Σ CF/(1+r)^t，折现因子，投资回收率", href: "/npv" },
    { icon: "⚖️", title: "风险预算", desc: "风险金额=账户×风险%，最大仓位=风险金额/VaR", href: "/risk-budget" },
    { icon: "🛡️", title: "移动止损", desc: "已实现R=盈亏/风险，移动止损滚动，锁定≥1R收益", href: "/trailing-stop" },
    { icon: "🚩", title: "止盈目标", desc: "止盈价=入场±目标R×风险，R:R比，止盈回报%", href: "/take-profit" },
    { icon: "🎯", title: "手数计算", desc: "手数=风险金额/(每手风险×乘数)，名义价值、保证金、暴露%", href: "/lot-size" },
    { icon: "💧", title: "滑点成本", desc: "往返成本=价差+2×滑点，占名义比，净回报", href: "/slippage" },
    { icon: "🔥", title: "含通胀目标", desc: "名义终值→实际终值(除通胀)，达成目标需月投", href: "/inflation-goal" },
    { icon: "📈", title: "有效利率", desc: "EAR=(1+r/m)^m−1；连续 e^r−1；复利频率差", href: "/ear" },
    { icon: "♾️", title: "连续复利", desc: "FV=P·e^(rt)；倍增倍数 e^(rt)；连续有效利率", href: "/continuous" },
    { icon: "🎯", title: "财务自由", desc: "FIRE 目标=年支出/提取率；由储蓄率求达标年数", href: "/fire" },
    { icon: "💵", title: "资金费率", desc: "总资金=本金×费率×期数；年化；空头可收", href: "/funding" },
    { icon: "🌐", title: "利率平价", desc: "远期 F=S×(1+r_d)^t/(1+r_f)^t；升贴水≈利差；套利基差", href: "/interest-parity" },
    { icon: "📊", title: "时间加权", desc: "TWRR=Π(1+r)−1 现金流中性；年化几何；波动拖累", href: "/twrr" },
    { icon: "💹", title: "DCF 估值", desc: "折现现金流(FCFF)+WACC+戈登终值，三情景敏感性，每股内在价值", href: "/dcf" },
    { icon: "📈", title: "定投 vs 一次性", desc: "同本金按月定投 vs 一次性：终值、一次性优势与确定性蒙特卡洛胜率", href: "/dca" },
    { icon: "🛒", title: "购买力/通胀", desc: "维持购买力所需名义金额、今日购买力、半衰期与 72 法则", href: "/purchasing-power" },
    { icon: "🏠", title: "房地产投资", desc: "NOI、资本化率、现金回报、DSCR 与 LTV，评估住宅/商业地产", href: "/real-estate" },
    { icon: "🔎", title: "全站搜索", desc: "搜索全部工具与量化概念，实时匹配", href: "/search" },
    { icon: "🌡️", title: "恐惧指数", desc: "VIX 风格恐惧仪表，确定性示例 + 情绪标签", href: "/fear" },
    { icon: "🧭", title: "市场状态", desc: "VIX · 趋势 · 利差 · 信用 → 判定 Risk-On / Risk-Off", href: "/regime" },
    { icon: "📖", title: "概念词典", desc: "夏普/回撤/VaR/凯利等核心概念中英定义 + 工具链接", href: "/glossary" },
    { icon: "🧰", title: "全部工具", desc: "支点·头寸·组合·风险·期权 — 计算工具总入口", href: "/calculators" },
  ],
  pricingTitle: "灵活定价，按需选择",
  pricingSubtitle: "从免费体验到机构级服务",
  viewPlans: "查看完整方案",
  philosophyTitle: "我们的理念",
  philosophy: "投资应基于数据与逻辑，而非情绪。金融教育是每个人必备的技能。",
  aboutTitle: "关于 Weacond",
  about: "以市场理性为核心，提供AI驱动的信号系统、教育资源和策略工具。",
  moreAbout: "了解更多 →",
  localAITitle: "本地优先，隐私至上",
  localAIDesc: "WebGPU+Qwen模型在你的设备本地运行。交易数据永不上传服务器。",
  footerAbout: "可验证的期权收入平台：记录公开，含亏损。",
  navLinks: "导航", legalLinks: "法律",
  footerNav: [
    { label: "信号仪表盘", href: "/signals" },
    { label: "公开账本", href: "/track-record" },
    { label: "公开验证", href: "/verify" },
    { label: "资源中心", href: "/resources" },
    { label: "投资书房", href: "/ebooks" },
    { label: "定价方案", href: "/pricing" },
    { label: "联系我们", href: "/contact" },
  ],
  footerLegal: [
    { label: "服务条款", href: "/terms" },
    { label: "隐私政策", href: "/privacy" },
    { label: "诚实契约", href: "/contract" },
    { label: "关于我们", href: "/about" },
  ],
  disclaimer: "免责声明：仅供教育与研究用途，不构成投资建议。",
};

const en = {
  heroBadge: "The Verifiable Options-Income Platform",
  heroTitle: "We Don't Promise Returns. We Publish Records.",
  heroSubtitle: "Every signal ships with a public, tamper-proof, loss-inclusive track record. Privacy-first: local AI keeps data on your device. Bilingual.",
  trustLedger: "Public Ledger (losses included)", trustVerify: "Verify", trustContract: "Honesty Contract",
  ctaPricing: "View Plans", ctaSignals: "Today's Signals",
  ctaCopilot: "Local Privacy AI Co-pilot →", copilotHighlightTitle: "Local Privacy AI Co-pilot · Portfolio Diagnosis · Anti-hallucination", copilotHighlightDesc: "Your holdings never leave your device: deterministic risk diagnosis + a local LLM that only explains computed facts and never fabricates numbers.",
  trustTools: "Financial Tools", trustEngines: "Engine Signals", trustLocal: "Local AI · data on device",
  trustFreeV: "Free", trustFreeL: "to start",
  ctaBandTitle: "Ready to invest rationally?",
  ctaBandSubtitle: "Start free with three-engine signals and every calculator. Local AI keeps your data private.",
  aiTags: ["🔒 Data on device", "⚡ Zero cost", "📱 Browser/desktop", "🧠 Qwen 7B/14B"],
  diffTitle: "Why Weacond?",
  diffSubtitle: "Any single feature is easy to copy. Hard is having all three at once — that's our moat.",
  diffPillars: [
    { icon: "🔒", title: "Privacy-first", desc: "Local AI (WebGPU+Qwen) runs on your device; holdings and data never leave it." },
    { icon: "🌐", title: "Bilingual", desc: "One set of tools, signals, and education, switching seamlessly between Chinese and English." },
    { icon: "🧾", title: "Verifiable Records", desc: "Every signal is ledgered at issuance: public, hash-chained, losses settled in the open — anyone can recompute and verify." },
  ],
  engine1: { title: "Fundamental", desc: "Fair value model" },
  engine2: { title: "Technical", desc: "Breakout/support scoring" },
  engine3: { title: "Volatility", desc: "IV Rank / Theta / Black Swan" },
  featuresTitle: "Core Features",
  features: [
    { icon: "📊", title: "3-Engine Signals", desc: "Explainable scoring with data sources" },
    { icon: "🧠", title: "Local AI", desc: "WebGPU + Qwen, data stays local" },
    { icon: "📚", title: "Library", desc: "Bilingual ebooks" },
    { icon: "📈", title: "Backtesting", desc: "Slippage, commission, dividends" },
    { icon: "🌐", title: "Macro Sentiment", desc: "Regime detection + risk score + allocation" },
    { icon: "⚖️", title: "Strategy Compare", desc: "Side-by-side backtests, best metric highlighted" },
    { icon: "💼", title: "Paper Trading", desc: "Virtual funds: signal → order → close, end to end" },
    { icon: "⭐", title: "Watchlist", desc: "Cross-tab synced watchlist, one-tap to paper" },
    { icon: "🎯", title: "Task System", desc: "3-day trial, unlock premium" },
    { icon: "🛡️", title: "Black Swan", desc: "Tail risk detection & hedging" },
  ],
  toolsTitle: "Calculators",
  toolsSubtitle: "Start with the ones you use most; the full set and 7 categories live in the Calculators hub",
  toolsAll: "See all tools",
  toolsSearch: "Search tools",
  tools: [
    { icon: "🧭", title: "Learning Path", desc: "Beginner→advanced: a guided course chaining every tool", href: "/learning" },
    { icon: "🎯", title: "Pivot Points", desc: "Classic / Woodie / Camarilla / Fibonacci intraday levels", href: "/pivots" },
    { icon: "📐", title: "Fibonacci", desc: "Retracement & extension — reversal zones & trend targets", href: "/fibonacci" },
    { icon: "📏", title: "Position & Kelly", desc: "Risk budget, R:R ratio, and optimal bet sizing", href: "/position-size" },
    { icon: "📊", title: "Portfolio Optimizer", desc: "Compare 5 weightings: Sharpe, vol, risk parity & efficient frontier", href: "/portfolio" },
    { icon: "🛡️", title: "Risk Dashboard", desc: "Max drawdown / duration / recovery, VaR/CVaR & six performance ratios", href: "/risk" },
    { icon: "🔗", title: "Correlation & Diversification", desc: "Correlation heatmap, diversification ratio DR & HHI", href: "/correlation" },
    { icon: "🎲", title: "Monte Carlo Simulator", desc: "Simulate wealth paths, terminal distribution, halving/ruin odds & fan chart", href: "/montecarlo" },
    { icon: "📝", title: "Trade Journal", desc: "Enter per-trade returns for win rate, profit factor, expectancy, ruin odds", href: "/performance" },
    { icon: "🌊", title: "Stress Test", desc: "Run your portfolio through 2008 / 2020 / 2022 shocks — loss & per-asset contribution", href: "/stresstest" },
    { icon: "↩️", title: "Recovery", desc: "What gain breaks even after a -X% drawdown, and time at a given CAGR", href: "/drawdown" },
    { icon: "🎲", title: "Simulator", desc: "Win rate × R:R × bet size → equity curve, drawdown & probability of ruin", href: "/system" },
    { icon: "📈", title: "Compound", desc: "Principal + monthly DCA compounded monthly; DCA vs lump sum & rule of 72", href: "/compound" },
    { icon: "⚖️", title: "Hedge Ratio", desc: "Min-variance hedge ratio, residual risk & optimal weights from ρ and vol", href: "/hedge" },
    { icon: "🧮", title: "IRR / XIRR", desc: "Enter a cashflow series, solve the internal rate of return & annualized return", href: "/xirr" },
    { icon: "🎯", title: "Vol Target", desc: "Given target & asset volatility, compute the leverage and position size", href: "/voltarget" },
    { icon: "⚡", title: "Leverage", desc: "Amplified P&L, liquidation price & max loss from leverage and a price move", href: "/leverage" },
    { icon: "🎯", title: "R-Multiple", desc: "Express P&L in R; compute realized R, grade & expectancy-in-R", href: "/r-multiple" },
    { icon: "📊", title: "Avg Entry", desc: "Blend existing + add-on positions; new average, P&L at spot & distance to target", href: "/average-entry" },
    { icon: "🔔", title: "Z-Score", desc: "Z-score, normal percentile & band for mean-reversion signals and outlier detection", href: "/z-score" },
    { icon: "⚖️", title: "Vol Drag", desc: "Compare arithmetic vs geometric (compounded) returns; quantify volatility drag on terminal value", href: "/vol-drag" },
    { icon: "🛡️", title: "ATR Stop", desc: "Size positions from ATR: stop = entry ± N·ATR, shares = risk$ / stop distance", href: "/atr-stop" },
    { icon: "🎯", title: "Max Excursion", desc: "Grade entry/exit quality: MFE max favorable, MAE max adverse, capture = P&L / MFE", href: "/excursion" },
    { icon: "🧮", title: "Breakeven", desc: "Post-fee breakeven price = entry·(1±fee)/(∓fee), plus the net (post-fee) R:R", href: "/breakeven" },
    { icon: "⚠️", title: "Risk of Ruin", desc: "Pruin = ((q/w)·(1/rr))^B from win rate, R:R, and bankroll in R units", href: "/risk-ruin" },
    { icon: "🎲", title: "Two-barrier", desc: "Target-first vs stop-first: P(target) = b/(a+b), with optional drift", href: "/two-barrier" },
    { icon: "💵", title: "Real Return", desc: "Fisher real rate = (1+nominal)/(1+inflation)−1; Bogle #, purchasing power", href: "/real-return" },
    { icon: "📈", title: "Fair Value", desc: "P/E reversion + Gordon growth (DDM) + Graham margin of safety", href: "/fair-value" },
    { icon: "🪄", title: "Levered ETF", desc: "Levered annual = L·μ − ½·L·(L−1)·σ²; shows vol decay/drag", href: "/levered-etf" },
    { icon: "🔀", title: "Rebalance", desc: "Rebalancing premium ≈ w₁w₂(σ₁²+σ₂²−2ρσ₁σ₂) over buy-and-hold", href: "/rebalance" },
    { icon: "🧾", title: "Tax-Loss", desc: "Year-1 saving = min(loss, cap)×rate; excess carried forward, after-tax cost", href: "/tax-loss" },
    { icon: "💱", title: "FX Pip", desc: "Pip value = pipSize×size/rate; notional = size×rate; price-move %", href: "/fx-pip" },
    { icon: "🎯", title: "Bond", desc: "Premium/discount/par, current yield, Macaulay & modified duration", href: "/bond" },
    { icon: "💸", title: "Tax Drag", desc: "After-tax rate = r·(1−t); tax drag = (nominal − after-tax)/nominal", href: "/tax-drag" },
    { icon: "🪙", title: "Margin Financing", desc: "Financing cost = borrowed·rate·(days/365); cost ratio = cost/principal", href: "/margin" },
    { icon: "⚖️", title: "Trade Expectancy", desc: "EV = p·avgWin − (1−p)·avgLoss; profit factor & break-even win rate", href: "/expectancy" },
    { icon: "📈", title: "Options Payoff", desc: "Expiry P/L = intrinsic ∓ premium; break-even & max P/L (single leg)", href: "/options-payoff" },
    { icon: "💵", title: "YTM", desc: "Discount rate making bond price = face value (bisection, annual coupons)", href: "/ytm" },
    { icon: "🏦", title: "Loan / Debt", desc: "Equal-payment monthly = P·r·(1+r)^n/((1+r)^n−1); total interest & payoff time", href: "/loan" },
    { icon: "🔄", title: "FX Cross", desc: "Cross rate A/C = (A/B)/(B/C); currency conversion & pip value", href: "/fx-cross" },
    { icon: "💰", title: "DRIP", desc: "Year-t dividend = P·y·(1+g)^(t−1); cumulative dividends & income multiplier", href: "/drip" },
    { icon: "⛓️", title: "Staking", desc: "Total reward = P·((1+apy)^n−1); net yield = apy−inflation; inflation-eroded value", href: "/staking" },
    { icon: "📊", title: "Portfolio Beta", desc: "Portfolio β = Σwᵢβᵢ; systematic return = β×market; residual vol decomposition", href: "/portfolio-beta" },
    { icon: "📅", title: "Annuity", desc: "PMT = PV·r/(1−(1+r)^−n); savings required; payout years", href: "/annuity" },
    { icon: "🎯", title: "Goal Solver", desc: "Required rate=(FV/PV)^(1/n)−1; required years; contribution; gap", href: "/goal-solver" },
    { icon: "📐", title: "DD Sizing", desc: "Position=targetDD/stratDD; scaled return; max loss/trade; risk-adj Sharpe", href: "/drawdown-sizing" },
    { icon: "⚖️", title: "R Sizing", desc: "Risk=account×risk%; profit=risk×R; max loss=risk; expectancy", href: "/r-position" },
    { icon: "💰", title: "Real After-Tax", desc: "FV_real=PV×(1+r)^n×(1−tax)/(1+infl)^n; after-tax real rate; total drag", href: "/real-after-tax" },
    { icon: "🎲", title: "Prob Return", desc: "E[X]=Σ(p_i×x_i); variance; std dev; CV", href: "/prob-return" },
    { icon: "⏱", title: "Fib Time", desc: "t₂+T×φ; Fibonacci time zones; next turning point", href: "/fib-time" },
    { icon: "🎯", title: "Kelly", desc: "f*=p−q/b; growth rate; fractional Kelly", href: "/kelly" },
    { icon: "💵", title: "NPV", desc: "NPV=Σ CF/(1+r)^t; discount factor; PIR", href: "/npv" },
    { icon: "⚖️", title: "Risk Budget", desc: "Risk = account×risk%; max position = risk/VaR", href: "/risk-budget" },
    { icon: "🛡️", title: "Trailing Stop", desc: "R achieved = profit/risk; rolling stop; 1R break-even", href: "/trailing-stop" },
    { icon: "🚩", title: "Take-Profit", desc: "TP = entry±target R×risk; R:R ratio; TP return %", href: "/take-profit" },
    { icon: "🎯", title: "Lot Size", desc: "Units = risk/(stop×mult); notional, margin, exposure %", href: "/lot-size" },
    { icon: "💧", title: "Slippage", desc: "Round-trip = spread+2×slip; % notional; net return", href: "/slippage" },
    { icon: "🔥", title: "Inflation Goal", desc: "Nominal FV→real FV (÷inflation); monthly to hit goal", href: "/inflation-goal" },
    { icon: "📈", title: "EAR", desc: "EAR=(1+r/m)^m−1; continuous e^r−1; compounding-frequency gap", href: "/ear" },
    { icon: "♾️", title: "Continuous", desc: "FV=P·e^(rt); multiplier e^(rt); continuous EAR e^r−1", href: "/continuous" },
    { icon: "🎯", title: "FIRE", desc: "FIRE target = expense/SWR; years from savings rate + growth", href: "/fire" },
    { icon: "💵", title: "Funding", desc: "Total=notional×rate×periods; annualized; shorts can receive", href: "/funding" },
    { icon: "🌐", title: "Int. Parity", desc: "Forward F=S×(1+r_d)^t/(1+r_f)^t; premium≈spread; arb basis", href: "/interest-parity" },
    { icon: "📊", title: "TWRR", desc: "TWRR=Π(1+r)−1 cash-flow neutral; annualized geometric; vol drag", href: "/twrr" },
    { icon: "💹", title: "DCF", desc: "Discounted cash flow: FCFF + WACC + Gordon terminal value, 3-scenario sensitivity", href: "/dcf" },
    { icon: "📈", title: "DCA vs Lump Sum", desc: "Same capital: monthly DCA vs one-time, terminal FV, lump edge & Monte-Carlo win rate", href: "/dca" },
    { icon: "🛒", title: "Purchasing Power", desc: "Nominal to hold purchasing power, today's value, halving time & rule of 72", href: "/purchasing-power" },
    { icon: "🏠", title: "Real Estate", desc: "NOI, cap rate, cash yield, DSCR & LTV for residential / commercial real estate", href: "/real-estate" },
    { icon: "🔎", title: "Search", desc: "Search all tools and quant concepts with live matching", href: "/search" },
    { icon: "🌡️", title: "Fear Index", desc: "VIX-style fear gauge, deterministic sample + mood label", href: "/fear" },
    { icon: "🧭", title: "Market Regime", desc: "VIX · trend · yield curve · credit → Risk-On / Risk-Off", href: "/regime" },
    { icon: "📖", title: "Glossary", desc: "Bilingual definitions of Sharpe, drawdown, VaR, Kelly + tool links", href: "/glossary" },
    { icon: "🧰", title: "All Tools", desc: "Pivots · position · portfolio · risk · options — the calculators hub", href: "/calculators" },
  ],
  pricingTitle: "Flexible Pricing",
  pricingSubtitle: "From free trial to enterprise",
  viewPlans: "View Full Plans",
  philosophyTitle: "Our Philosophy",
  philosophy: "Investing should be based on data and logic, not emotion.",
  aboutTitle: "About Weacond",
  about: "AI-driven signals, education, and strategy tools for rational investing.",
  moreAbout: "Learn More →",
  localAITitle: "Local-First, Privacy Above All",
  localAIDesc: "WebGPU + Qwen runs on your device. Data never touches a server.",
  footerAbout: "A verifiable options-income platform: public records, losses included.",
  navLinks: "Navigate", legalLinks: "Legal",
  footerNav: [
    { label: "Signals", href: "/signals" },
    { label: "Public Ledger", href: "/track-record" },
    { label: "Verify", href: "/verify" },
    { label: "Resource Hub", href: "/resources" },
    { label: "Reading Room", href: "/ebooks" },
    { label: "Pricing", href: "/pricing" },
    { label: "Contact", href: "/contact" },
  ],
  footerLegal: [
    { label: "Terms", href: "/terms" },
    { label: "Privacy", href: "/privacy" },
    { label: "Honesty Contract", href: "/contract" },
    { label: "About", href: "/about" },
  ],
  disclaimer: "For educational purposes only. Not financial advice.",
};
