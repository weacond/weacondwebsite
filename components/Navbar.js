"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useLanguage } from "../contexts/LanguageContext";
import { useTheme } from "../contexts/ThemeContext";
import { getToolBySlug, CATEGORIES } from "../lib/toolsIndex";

const navItems = [
  { href: "/", key: "home" },
  { href: "/search", key: "search" },
  { href: "/signals", key: "signals" },
  { href: "/track-record", key: "trackRecord" },
  { href: "/verify", key: "verify" },
  { href: "/edge", key: "edge" },
  { href: "/winrate", key: "winrate" },
  { href: "/digest", key: "digest" },
  { href: "/watchlist", key: "watchlist" },
  { href: "/ebooks", key: "ebooks" },
  { href: "/backtest", key: "backtest" },
  { href: "/paper", key: "paper" },
  { href: "/compare", key: "compare" },
  { href: "/macro", key: "macro" },
  { href: "/options", key: "options" },
  { href: "/putseller", key: "putseller" },
  { href: "/position-size", key: "positionSize" },
  { href: "/pivots", key: "pivots" },
  { href: "/fibonacci", key: "fibonacci" },
  { href: "/portfolio", key: "portfolio" },
  { href: "/risk", key: "risk" },
  { href: "/correlation", key: "correlation" },
  { href: "/montecarlo", key: "montecarlo" },
  { href: "/calculators", key: "calculators" },
  { href: "/performance", key: "performance" },
  { href: "/glossary", key: "glossary" },
  { href: "/regime", key: "regime" },
  { href: "/fear", key: "fear" },
  { href: "/stresstest", key: "stresstest" },
  { href: "/learning", key: "learning" },
  { href: "/resources", key: "resources" },
  { href: "/drawdown", key: "drawdown" },
  { href: "/system", key: "system" },
  { href: "/compound", key: "compound" },
  { href: "/hedge", key: "hedge" },
  { href: "/xirr", key: "xirr" },
  { href: "/voltarget", key: "voltarget" },
  { href: "/leverage", key: "leverage" },
  { href: "/r-multiple", key: "rMultiple" },
  { href: "/average-entry", key: "averageEntry" },
  { href: "/z-score", key: "zScore" },
  { href: "/vol-drag", key: "volDrag" },
  { href: "/atr-stop", key: "atrStop" },
  { href: "/excursion", key: "excursion" },
  { href: "/breakeven", key: "breakeven" },
  { href: "/risk-ruin", key: "riskRuin" },
  { href: "/two-barrier", key: "twoBarrier" },
  { href: "/real-return", key: "realReturn" },
  { href: "/fair-value", key: "fairValue" },
  { href: "/levered-etf", key: "leveredEtf" },
  { href: "/rebalance", key: "rebalance" },
  { href: "/tax-loss", key: "taxLoss" },
  { href: "/fx-pip", key: "fxPip" },
  { href: "/bond", key: "bond" },
  { href: "/tax-drag", key: "taxDrag" },
  { href: "/margin", key: "margin" },
  { href: "/expectancy", key: "expectancy" },
  { href: "/options-payoff", key: "optionsPayoff" },
  { href: "/ytm", key: "ytm" },
  { href: "/loan", key: "loan" },
  { href: "/fx-cross", key: "fxCross" },
  { href: "/drip", key: "drip" },
  { href: "/staking", key: "staking" },
  { href: "/portfolio-beta", key: "portfolioBeta" },
  { href: "/annuity", key: "annuity" },
  { href: "/goal-solver", key: "goalSolver" },
  { href: "/drawdown-sizing", key: "ddSizing" },
  { href: "/r-position", key: "rPosition" },
  { href: "/real-after-tax", key: "realAfterTax" },
  { href: "/prob-return", key: "probReturn" },
  { href: "/fib-time", key: "fibTime" },
  { href: "/kelly", key: "kelly" },
  { href: "/npv", key: "npv" },
  { href: "/risk-budget", key: "riskBudget" },
  { href: "/trailing-stop", key: "trailingStop" },
  { href: "/take-profit", key: "takeProfit" },
  { href: "/lot-size", key: "lotSize" },
  { href: "/slippage", key: "slippage" },
  { href: "/inflation-goal", key: "inflationGoal" },
  { href: "/ear", key: "ear" },
  { href: "/continuous", key: "continuous" },
  { href: "/fire", key: "fire" },
  { href: "/funding", key: "funding" },
  { href: "/interest-parity", key: "interestParity" },
  { href: "/twrr", key: "twrr" },
  { href: "/dcf", key: "dcf" },
  { href: "/dca", key: "dca" },
  { href: "/purchasing-power", key: "purchasingPower" },
  { href: "/real-estate", key: "realEstate" },
  { href: "/ai", key: "ai" },
  { href: "/copilot", key: "copilot" },
  { href: "/strategies", key: "strategies" },
  { href: "/pricing", key: "pricing" },
  { href: "/about", key: "about" },
];

const labels = {
  zh: {
    home: "主页",
    search: "搜索",
    signals: "信号",
    trackRecord: "公开账本",
    verify: "公开验证",
    edge: "方法论",
    winrate: "胜率显著",
    digest: "每日简报",
    watchlist: "收藏",
    ebooks: "书房",
    backtest: "回测",
    paper: "模拟交易",
    compare: "对比",
    macro: "宏观",
    options: "期权",
    putseller: "卖Put",
    positionSize: "头寸",
    pivots: "支点",
    fibonacci: "斐波那契",
    portfolio: "组合",
    risk: "风险",
    correlation: "相关性",
    montecarlo: "蒙特卡洛",
    calculators: "工具集",
    performance: "业绩",
    glossary: "词典",
    regime: "状态",
    fear: "恐惧",
    stresstest: "压测",
    learning: "路径",
    drawdown: "回本",
    system: "模拟",
    compound: "复利",
    hedge: "对冲",
    xirr: "IRR",
    voltarget: "波动目标",
    leverage: "杠杆",
    rMultiple: "R倍数",
    averageEntry: "加仓均价",
    zScore: "Z分数",
    volDrag: "波动拖累",
    atrStop: "ATR止损",
    excursion: "最大偏移",
    breakeven: "盈亏平衡",
    riskRuin: "破产概率",
    twoBarrier: "双屏障",
    realReturn: "实际回报",
    fairValue: "公允价值",
    leveredEtf: "杠杆 ETF",
    dcf: "DCF",
    dca: "定投",
    purchasingPower: "购买力",
    realEstate: "房地产",
    rebalance: "再平衡",
    taxLoss: "税务亏损",
    fxPip: "FX 点值",
    bond: "债券",
    taxDrag: "税后复利",
    margin: "保证金",
    expectancy: "交易期望",
    optionsPayoff: "期权盈亏",
    ytm: "到期收益率",
    loan: "贷款摊销",
    fxCross: "FX 交叉汇率",
    drip: "红利再投资",
    staking: "加密质押",
    portfolioBeta: "组合 Beta",
    annuity: "年金给付",
    goalSolver: "目标储蓄",
    ddSizing: "回撤缩放",
    rPosition: "R头寸",
    realAfterTax: "税后实际",
    probReturn: "概率回报",
    fibTime: "时间周期",
    kelly: "凯利公式",
    npv: "净现值",
    riskBudget: "风险预算",
    trailingStop: "移动止损",
    takeProfit: "止盈目标",
    lotSize: "手数",
    slippage: "滑点",
    inflationGoal: "含通胀目标",
    ear: "有效利率",
    continuous: "连续复利",
    fire: "财务自由",
    funding: "资金费率",
    interestParity: "利率平价",
    twrr: "时间加权",
    ai: "AI助手",
    copilot: "副驾驶",
    strategies: "策略市场",
    pricing: "定价",
    about: "关于",
    resources: "资源中心",
    login: "登录",
    myStrategies: "我的策略",
    dashboard: "仪表盘",
    switchLang: "切换语言",
    openMenu: "打开菜单",
    closeMenu: "关闭菜单",
    language: "语言",
    more: "更多",
    allTools: "全部工具",
  },
  en: {
    home: "Home",
    search: "Search",
    signals: "Signals",
    trackRecord: "Public Ledger",
    verify: "Verify",
    edge: "Edge",
    winrate: "Win Rate",
    digest: "Daily Brief",
    watchlist: "Watchlist",
    ebooks: "Ebooks",
    backtest: "Backtest",
    paper: "Paper",
    compare: "Compare",
    macro: "Macro",
    options: "Options",
    putseller: "Put Selling",
    positionSize: "Position",
    pivots: "Pivots",
    fibonacci: "Fibonacci",
    portfolio: "Portfolio",
    risk: "Risk",
    correlation: "Correlation",
    montecarlo: "Monte Carlo",
    calculators: "Tools",
    performance: "Performance",
    glossary: "Glossary",
    regime: "Regime",
    fear: "Fear",
    stresstest: "Stress",
    learning: "Path",
    drawdown: "Recover",
    system: "Simulate",
    compound: "Compound",
    hedge: "Hedge",
    xirr: "IRR",
    voltarget: "Vol Target",
    leverage: "Leverage",
    rMultiple: "R-Multiple",
    averageEntry: "Avg Entry",
    zScore: "Z-Score",
    volDrag: "Vol Drag",
    atrStop: "ATR Stop",
    excursion: "Excursion",
    breakeven: "Breakeven",
    riskRuin: "Risk of Ruin",
    twoBarrier: "Two-barrier",
    realReturn: "Real Return",
    fairValue: "Fair Value",
    leveredEtf: "Levered ETF",
    dcf: "DCF",
    dca: "DCA",
    purchasingPower: "Purch. Power",
    realEstate: "Real Estate",
    rebalance: "Rebalance",
    taxLoss: "Tax-Loss",
    fxPip: "FX Pip",
    bond: "Bond",
    taxDrag: "Tax Drag",
    margin: "Margin",
    expectancy: "Expectancy",
    optionsPayoff: "Options P/L",
    ytm: "YTM",
    loan: "Loan",
    fxCross: "FX Cross",
    drip: "DRIP",
    staking: "Staking",
    portfolioBeta: "Port Beta",
    annuity: "Annuity",
    goalSolver: "Goal",
    ddSizing: "DD Size",
    rPosition: "R Size",
    realAfterTax: "Real Tax",
    probReturn: "Prob Ret",
    fibTime: "Fib Time",
    kelly: "Kelly",
    npv: "NPV",
    riskBudget: "Risk Budget",
    trailingStop: "Trailing Stop",
    takeProfit: "Take-Profit",
    lotSize: "Lot Size",
    slippage: "Slippage",
    inflationGoal: "Inflation Goal",
    ear: "EAR",
    continuous: "Continuous",
    fire: "FIRE",
    funding: "Funding",
    interestParity: "Int. Parity",
    twrr: "TWRR",
    ai: "AI",
    copilot: "Co-pilot",
    strategies: "Strategies",
    pricing: "Pricing",
    about: "About",
    resources: "Resources",
    login: "Sign In",
    myStrategies: "My Strategies",
    dashboard: "Dashboard",
    switchLang: "Switch language",
    openMenu: "Open menu",
    closeMenu: "Close menu",
    language: "Language",
    more: "More",
    allTools: "All tools",
  },
};

export default function Navbar() {
  const { lang, setLang } = useLanguage();
  const { resolved, toggle } = useTheme();
  const t = labels[lang] || labels.zh;
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // 桌面端：核心页内联展示，其余深度链接收进「更多 ▾」下拉，避免导航随工具增长溢出。
  // 桌面主导航保留 ≤ 7±2 项（Hick/Miller 定律：选项越少选择越快、认知负荷越低）；
  // 波十八信任脊柱：trackRecord（公开账本）进主导航，verify 收进「更多」下拉。
  const MENU_PRIMARY = ["home", "signals", "trackRecord", "watchlist", "calculators", "backtest", "copilot", "search", "about"];
  const primaryItems = navItems.filter((i) => MENU_PRIMARY.includes(i.key));
  // 其余 ~70 项不直接铺在导航上，收进「全部工具」并按 toolsIndex 类别分块（chunking / progressive disclosure）
  const moreItems = navItems.filter((i) => !MENU_PRIMARY.includes(i.key));

  // 把「更多」项按类别分组：属于 TOOLS 的按其 category 归组，其余归「功能」组。
  // 用 7±2 个分组头把 70+ 条扁平列表压成 ~8 组，符合认知分块原则。
  const CATEGORY_ORDER = Object.keys(CATEGORIES).sort((a, b) => CATEGORIES[a].order - CATEGORIES[b].order);
  const CORE_LABEL = { zh: "功能与页面", en: "Features & Pages" };
  function groupMoreItems(items, lng) {
    const buckets = {};
    for (const it of items) {
      const slug = it.href.split("?")[0].replace(/^\//, "");
      const tool = getToolBySlug(slug);
      const cat = tool ? tool.category : "core";
      if (!buckets[cat]) buckets[cat] = [];
      buckets[cat].push(it);
    }
    return ["core", ...CATEGORY_ORDER]
      .filter((k) => buckets[k] && buckets[k].length)
      .map((k) => {
        const label =
          k === "core"
            ? (lng === "en" ? CORE_LABEL.en : CORE_LABEL.zh)
            : (lng === "en" ? CATEGORIES[k].labelEn : CATEGORIES[k].label);
        return { key: k, label, items: buckets[k] };
      });
  }
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-40 transition-all duration-300 ${
        scrolled ? "bg-white/95 backdrop-blur-md shadow-md" : "bg-white/80 backdrop-blur"
      }`}
    >
      <div className="max-w-6xl mx-auto px-6 py-3 flex items-center justify-between">
        <Link href="/" aria-label="Weacond home"
          className="text-2xl font-extrabold bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent hover:opacity-90 transition-opacity">
          Weacond
        </Link>
        <nav aria-label="Primary" className="hidden lg:flex items-center gap-3 text-sm">
          {primaryItems.map((item) => (
            <Link key={item.href} href={item.href}
              className="hover:text-indigo-600 transition-colors font-medium text-slate-700">
              {t[item.key]}
            </Link>
          ))}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-controls="more-menu"
              className="inline-flex items-center gap-1 hover:text-indigo-600 transition-colors font-medium text-slate-700">
              {t.allTools}
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d={moreOpen ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
              </svg>
            </button>
            {moreOpen && (
              <div id="more-menu"
                className="absolute right-0 mt-2 w-[min(80vw,52rem)] bg-white border border-slate-100 shadow-lg rounded-xl p-4 grid grid-cols-3 gap-x-6 gap-y-3 max-h-[70vh] overflow-y-auto z-50">
                {groupMoreItems(moreItems, lang).map((g) => (
                  <div key={g.key}>
                    <div className="text-[11px] font-semibold text-indigo-500 mb-1.5 uppercase tracking-wide whitespace-nowrap">
                      {g.label}
                    </div>
                    <div className="grid grid-cols-1 gap-0.5">
                      {g.items.map((item) => (
                        <Link key={item.href} href={item.href}
                          onClick={() => setMoreOpen(false)}
                          className="px-2 py-1.5 rounded-lg hover:bg-slate-50 hover:text-indigo-600 transition-colors text-slate-700 text-[13px]">
                          {t[item.key]}
                        </Link>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </nav>
        <div className="flex items-center gap-3">
          <Link href="/strategies/owned"
            className="hidden lg:inline-flex items-center text-sm font-medium text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 px-3 py-1.5 rounded-lg transition-colors">
            {t.myStrategies}
          </Link>
          <Link href="/login"
            className="hidden lg:inline-flex items-center text-sm font-medium text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 px-3 py-1.5 rounded-lg transition-colors">
            {t.login}
          </Link>
          <label className="sr-only" htmlFor="lang-select">{t.language}</label>
          <select id="lang-select" data-lang-switcher="true" aria-label={t.switchLang} value={lang}
            onChange={(e) => setLang(e.target.value)}
            className="border border-slate-200 rounded-lg px-2 py-1 text-sm text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500">
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
          <button type="button"
            onClick={() => toggle()}
            aria-pressed={resolved === "dark"}
            aria-label={resolved === "dark"
              ? (lang === "en" ? "Switch to light mode" : "切换到浅色模式")
              : (lang === "en" ? "Switch to dark mode" : "切换到深色模式")}
            title={resolved === "dark"
              ? (lang === "en" ? "Light mode" : "浅色模式")
              : (lang === "en" ? "Dark mode" : "深色模式")}
            className="inline-flex items-center justify-center p-2 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors"
          >
            {resolved === "dark" ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36l-.7-.7M6.34 6.34l-.7-.7M17.66 6.34l.7-.7M6.34 17.66l-.7.7M12 8a4 4 0 100 8 4 4 0 000-8z" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
              </svg>
            )}
          </button>
          <button type="button"
            className="lg:hidden inline-flex items-center justify-center p-2 rounded-lg hover:bg-slate-100"
            aria-label={menuOpen ? t.closeMenu : t.openMenu}
            aria-expanded={menuOpen} aria-controls="mobile-menu"
            onClick={() => setMenuOpen((v) => !v)}>
            <svg className="w-6 h-6 text-slate-700" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              {menuOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav id="mobile-menu" aria-label="Mobile" className="lg:hidden border-t border-slate-100 bg-white">
          <div className="max-w-6xl mx-auto px-6 py-3 flex flex-col gap-2 text-sm">
            {primaryItems.map((item) => (
              <Link key={item.href} href={item.href}
                onClick={() => setMenuOpen(false)}
                className="py-2 px-3 rounded-lg hover:bg-slate-50 hover:text-indigo-600 transition-colors font-medium">
                {t[item.key]}
              </Link>
            ))}
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-controls="mobile-more"
              className="flex items-center justify-between py-2 px-3 rounded-lg hover:bg-slate-50 transition-colors font-medium">
              <span>{t.allTools}</span>
              <svg className={`w-4 h-4 transition-transform ${moreOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {moreOpen && (
              <div id="mobile-more" className="flex flex-col gap-2 pl-1">
                {groupMoreItems(moreItems, lang).map((g) => (
                  <div key={g.key} className="mt-1">
                    <div className="text-[11px] font-semibold text-indigo-500 mb-1">{g.label}</div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
                      {g.items.map((item) => (
                        <Link key={item.href} href={item.href}
                          onClick={() => setMenuOpen(false)}
                          className="py-1.5 px-2 rounded-lg hover:bg-slate-50 hover:text-indigo-600 transition-colors text-[13px] text-slate-700">
                          {t[item.key]}
                        </Link>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="border-t border-slate-100 mt-1 pt-2">
              <Link href="/strategies/owned" onClick={() => setMenuOpen(false)}
                className="block py-2 px-3 rounded-lg hover:bg-slate-50 text-slate-700 font-medium">
                {t.myStrategies}
              </Link>
              <Link href="/login" onClick={() => setMenuOpen(false)}
                className="block py-2 px-3 rounded-lg hover:bg-indigo-50 text-indigo-600 font-medium">
                {t.login}
              </Link>
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}
