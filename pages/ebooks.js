import { useState, useEffect } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useLanguage } from "../contexts/LanguageContext";
import Head from "next/head";
import { fetchEbookIndex, normalizeBook } from "../lib/r2";
import StructuredData from "../components/StructuredData";
import { itemLd } from "../lib/jsonLd";
import CurrencyToggle from "../components/CurrencyToggle";
import { formatMoneyShort } from "../lib/currency.js";
import { getAuthFetchHeaders } from "../lib/supabase.js";

// 元数据已迁移到下方 <Head>：Pages Router 忽略 App Router 的 `export const metadata`，
// 若只写该导出则 title/meta/OG 不会渲染（SEO 缺陷，曾出现于本阅读页）。

export async function getStaticProps() {
  let books = [];
  // 1. 优先 R2 公开桶（线上数据源）
  try {
    books = await fetchEbookIndex();
  } catch (error) {
    console.error("R2 index fetch failed:", error.message);
  }
  // 2. R2 不可用 → 回退本地打包目录（构建期 Node 上下文，fs 安全，不进 Edge 包）
  if (!Array.isArray(books) || books.length === 0) {
    try {
      const fs = await import("fs");
      const path = await import("path");
      const p = path.join(process.cwd(), "public", "ebooks", "index.json");
      const raw = JSON.parse(fs.readFileSync(p, "utf-8"));
      books = Array.isArray(raw) ? raw.map(normalizeBook) : [];
      console.warn(`ebooks: using local index.json fallback (${books.length} books)`);
    } catch (e) {
      console.error("ebooks local fallback failed:", e.message);
    }
  }
  return { props: { books }, revalidate: 300 };
}

export default function EbooksList({ books = [] }) {
  const { lang } = useLanguage();
  const [currency, setCurrency] = useState("usd");
  const safeBooks = Array.isArray(books) ? books : [];

  // 已购集合：先读本地缓存，再向 /api/purchases 核对服务端真实记录（绕开 RLS 的隐私风险）
  const [owned, setOwned] = useState(new Set());
  useEffect(() => {
    try {
      const cached = JSON.parse(localStorage.getItem("weacond_purchases") || "[]");
      if (Array.isArray(cached) && cached.length) setOwned(new Set(cached));
    } catch {}
    getAuthFetchHeaders()
      .then((headers) => fetch("/api/purchases", { credentials: "include", headers }))
      .then((r) => (r.ok ? r.json() : { slugs: [] }))
      .then((d) => {
        const slugs = Array.isArray(d.slugs) ? d.slugs : [];
        if (slugs.length) {
          localStorage.setItem("weacond_purchases", JSON.stringify(slugs));
          setOwned(new Set(slugs));
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <Head>
        <title>
          {lang === "en"
            ? "Investment Library · Ebooks — Weacond"
            : "投资书房 · 电子书 — Weacond"}
        </title>
        <meta
          name="description"
          content={
            lang === "en"
              ? "Weacond Investment Library: curated classic investing books to build a rational thinking system. Bilingual e-books."
              : "Weacond 投资书房：精选经典投资著作，构建你的理性思维系统。中英双语电子书。"}
        />
        <meta name="keywords" content="电子书,投资,书房,Weacond,ebooks,investing,investment library" />
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href="https://weacond.com/ebooks" />
        <meta
          property="og:title"
          content={
            lang === "en"
              ? "Investment Library · Ebooks — Weacond"
              : "投资书房 · 电子书 — Weacond"}
        />
        <meta
          property="og:description"
          content={
            lang === "en"
              ? "Curated classic investing books to build a rational thinking system."
              : "Weacond 投资书房：精选经典投资著作，构建你的理性思维系统。"}
        />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Weacond" />
        <meta property="og:locale" content={lang === "zh" ? "zh_CN" : "en_US"} />
        <meta property="og:url" content="https://weacond.com/ebooks" />
      </Head>
      {/* ItemList 结构化数据：把书目投喂搜索引擎（复用通用 StructuredData + itemLd）；空目录不渲染 */}
      {safeBooks.length > 0 && (
        <StructuredData
          data={itemLd(
            safeBooks.map((b) => ({
              titleEn: b.title_en,
              title: b.title_cn,
              href: `/ebooks/${b.slug}`,
            })),
            "https://weacond.com"
          )}
        />
      )}
      <Navbar />
      <div className="bg-white border-b border-slate-200 pt-20 pb-16">
        <div className="max-w-5xl mx-auto px-4 text-center">
          <h1 className="text-4xl font-bold text-slate-900 mb-4 pt-2">
            {lang === "zh" ? "投资书房" : "Investment Library"}
          </h1>
          <p className="text-lg text-slate-600 max-w-2xl mx-auto">
            {lang === "zh" ? "精选经典著作，构建你的理性思维系统。" : "Curated classics to build your rational thinking system."}
          </p>
          <div className="mt-6 flex justify-center">
            <CurrencyToggle currency={currency} onChange={setCurrency} />
          </div>
          {currency === "myr" && (
            <p className="mt-3 text-xs text-slate-500">
              {lang === "zh" ? "显示为令吉参考价；结算以 USD 计。" : "Shown in ringgit for reference; charged in USD."}
            </p>
          )}
        </div>
      </div>
      <main className="max-w-5xl mx-auto px-4 py-12">
        {safeBooks.length === 0 ? (
          <div className="text-center py-20">
            <p className="text-slate-500 text-lg">
              {lang === "zh" ? "暂无书籍" : "No books available."}
            </p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {safeBooks.map((book) => (
              <Link
                key={book.id}
                href={`/ebooks/${book.slug}`}
                className="group block bg-white rounded-xl border border-slate-200 shadow-sm hover:shadow-lg hover:border-indigo-200 transition-all duration-300 overflow-hidden"
              >
                <div className="bg-slate-50 px-6 py-3 border-b border-slate-100 flex justify-between items-center">
                  <span className="text-xs font-bold text-indigo-600 tracking-wider">#{book.number}</span>
                  <span className="text-xs text-slate-400 group-hover:text-indigo-500 transition-colors">
                    {lang === "zh" ? "阅读" : "Read"} →
                  </span>
                </div>
                <div className="p-6">
                  <h2 className="text-xl font-bold mb-3 text-slate-800 group-hover:text-indigo-700 transition-colors line-clamp-2">
                    {lang === "en" ? (book.title_en || book.title) : (book.title_cn || book.title)}
                  </h2>
                  <p className="text-slate-600 text-sm leading-relaxed line-clamp-3">
                    {lang === "en" ? (book.desc_en || book.desc) : (book.desc_cn || book.desc)}
                  </p>
                  <div className="flex items-center justify-between mt-4 pt-4 border-t border-slate-100">
                    {book.price > 0 ? (
                      <span className="text-lg font-bold text-indigo-600">{formatMoneyShort(book.price * 100, currency)}</span>
                    ) : (
                      <span className="text-sm font-medium text-green-600">
                        {lang === "zh" ? "免费" : "Free"}
                      </span>
                    )}
                    {owned.has(book.slug) || owned.has("bundle-all") ? (
                      <span className="text-xs bg-green-100 text-green-700 px-3 py-1.5 rounded-lg font-medium">
                        {lang === "zh" ? "已购 ✓" : "Owned ✓"}
                      </span>
                    ) : book.price > 0 ? (
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          // 延迟加载：仅点击"购买"时才拉取 checkoutClient(含 supabase-js) 分包，
                          // 减小 /ebooks 首屏体积。buyBook 本就 fire-and-forget，行为不变。
                          const { buyBook } = await import("../lib/checkoutClient.js");
                          buyBook(book.slug, {
                            titleCn: book.title_cn,
                            titleEn: book.title_en,
                          });
                        }}
                        className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-500 transition-colors">
                        {lang === "zh" ? "购买" : "Buy"}
                      </button>
                    ) : (
                      <a
                        href={`/api/download?slug=${book.slug}&format=pdf&lang=${lang}`}
                        onClick={(e) => e.stopPropagation()}
                        className="text-xs bg-green-600 text-white px-3 py-1.5 rounded-lg hover:bg-green-500 transition-colors">
                        {lang === "zh" ? "下载 PDF" : "Download PDF"}
                      </a>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}