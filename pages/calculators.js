"use client";

import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import { useState } from "react";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import Link from "next/link";
import { groupedTools, TOOLS } from "../lib/toolsIndex";
import StructuredData from "../components/StructuredData";
import { itemLd } from "../lib/jsonLd";
import ToolRouter from "../components/ToolRouter.js";


export default function CalculatorsPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const groups = groupedTools();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shownGroups = q
    ? groups
        .map((g) => ({
          ...g,
          tools: g.tools.filter((t) =>
            [t.title, t.titleEn, t.desc, t.descEn, t.category, t.id, t.href].some((f) =>
              String(f).toLowerCase().includes(q)
            )
          ),
        }))
        .filter((g) => g.tools.length > 0)
    : groups;
  const shownCount = shownGroups.reduce((n, g) => n + g.tools.length, 0);

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title}</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/calculators" />

      </Head>
      <StructuredData data={[itemLd(TOOLS)]} />
      <Navbar />
      <section className="pt-24 pb-16 px-4">
        <div className="max-w-5xl mx-auto">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-slate-500 mb-4">
            {L.subtitle} <span className="text-xs text-slate-400">{TOOLS.length} {L.tools}</span>
          </p>

          {/* 决策辅助(人体工程学+行为心理学):把 95 工具的选择过载收敛为「按意图直达」;搜索框紧随其后。 */}
          <ToolRouter />

          <div className="flex flex-wrap items-center gap-2 mb-3">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={L.searchPlaceholder}
              aria-label={L.searchPlaceholder}
              className="flex-1 min-w-[12rem] text-sm border border-slate-200 rounded-lg px-3 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="text-xs text-indigo-600 hover:text-indigo-800"
              >
                {L.clear}
              </button>
            )}
          </div>
          {q && (
            <p className="text-[10px] text-slate-400 mb-3">
              {L.resultsHint
                .replace("{n}", String(shownCount))
                .replace("{total}", String(TOOLS.length))}
            </p>
          )}

          {query && shownCount === 0 && (
            <p className="text-sm text-slate-400 py-8 text-center">{L.noResults}</p>
          )}

          {shownGroups.map((g) => (
            <div key={g.category} className="mb-8">
              <h2 className="text-lg font-bold mb-3 flex items-center gap-2">
                <span className="w-1.5 h-4 bg-indigo-500 rounded-full inline-block" />
                {lang === "en" ? g.labelEn : g.label}
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {g.tools.map((t) => (
                  <Link
                    key={t.id}
                    href={t.href}
                    className="group bg-white rounded-xl p-5 shadow-sm border border-slate-100 hover:shadow-md hover:border-indigo-200 transition-all"
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-2xl">{t.icon}</span>
                      <span className="font-semibold text-slate-800 group-hover:text-indigo-600 transition-colors">
                        {lang === "en" ? t.titleEn : t.title}
                      </span>
                    </div>
                    <p className="text-sm text-slate-500 leading-snug">{lang === "en" ? t.descEn : t.desc}</p>
                    <span className="inline-block text-xs text-indigo-500 mt-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      {t.href} →
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ))}

          <p className="mt-8 text-center text-xs text-slate-400">{L.disclaimer}</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}

const zh = {
  title: "计算工具集",
  subtitle: "Weacond 的量化计算与分析工具，按类别组织。每个工具可交互、双语，用于教学演示。",
  tools: "个工具",
  searchPlaceholder: "搜索工具（名称 / 类别 / 关键词）…",
  clear: "清除",
  noResults: "无匹配工具",
  resultsHint: "显示 {n} / {total} 个工具",
  disclaimer: "所有工具均为教育演示，参数为示意性估计，不构成投资建议。",
};
const en = {
  title: "Calculators & Tools",
  subtitle: "Weacond's quantitative calculators & analysis tools, organized by category. Each is interactive, bilingual, and for education only.",
  tools: "tools",
  searchPlaceholder: "Search tools (name / category / keyword)…",
  clear: "Clear",
  noResults: "No matching tools",
  resultsHint: "Showing {n} of {total} tools",
  disclaimer: "All tools are educational demonstrations with illustrative parameters, not investment advice.",
};
