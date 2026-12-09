import Navbar from "../components/Navbar";
import Link from "next/link";
import Footer from "../components/Footer";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import { useLanguage } from "../contexts/LanguageContext";
import { PRIVACY_SECTIONS, PRIVACY_META } from "../lib/legalContent";
import { dsrText } from "../lib/privacyRequest";
import DataSubjectRequestForm from "../components/DataSubjectRequestForm";


export default function PrivacyPage() {
  const { lang } = useLanguage();
  const meta = lang === "en" ? PRIVACY_META.en : PRIVACY_META.zh;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{meta.title} — Weacond</title>
        <meta name="description" content={meta.description} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={meta.title} description={meta.description} path="/privacy" />
      </Head>
      <Navbar />
      <section className="pt-28 pb-16 px-4">
        <div className="max-w-3xl mx-auto bg-white rounded-2xl p-8 shadow-sm border border-slate-100">
          <h1 className="text-3xl font-bold mb-2">{meta.title}</h1>
          <p className="text-sm text-slate-400 mb-8">{meta.intro}</p>

          <div className="space-y-6 text-sm text-slate-700 leading-relaxed">
            {PRIVACY_SECTIONS.map((s, i) => (
              <section key={i}>
                <h2 className="text-lg font-bold mb-2">{s[lang].h}</h2>
                <p>{s[lang].p}</p>
              </section>
            ))}

            {/* 数据主体请求（DSR）自助入口：让 GDPR/CCPA「用户权利」承诺可执行 */}
            <section>
              <h2 className="text-lg font-bold mb-2">{dsrText(lang).title}</h2>
              <p className="mb-4">{dsrText(lang).intro}</p>
              <DataSubjectRequestForm lang={lang} />
            </section>

            {/* 相关页面：与条款 / 诚实契约互链，法律信任页闭环（波十三加固） */}
            <div className="pt-2 text-sm text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
              <span>{lang === "en" ? "Related:" : "相关页面："}</span>
              <Link href="/terms" className="text-indigo-600 underline">{lang === "en" ? "Terms of Service" : "服务条款"}</Link>
              <Link href="/contract" className="text-indigo-600 underline">{lang === "en" ? "Honesty Contract" : "诚实契约"}</Link>
            </div>
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}
