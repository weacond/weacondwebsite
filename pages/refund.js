import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import { useLanguage } from "../contexts/LanguageContext";
import { REFUND_SECTIONS, REFUND_META } from "../lib/legalContent";


export default function RefundPage() {
  const { lang } = useLanguage();
  const meta = lang === "en" ? REFUND_META.en : REFUND_META.zh;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{meta.title} — Weacond</title>
        <meta name="description" content={meta.description} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={meta.title} description={meta.description} path="/refund" />
      </Head>
      <Navbar />
      <section className="pt-28 pb-16 px-4">
        <div className="max-w-3xl mx-auto bg-white rounded-2xl p-8 shadow-sm border border-slate-100">
          <h1 className="text-3xl font-bold mb-2">{meta.title}</h1>
          <p className="text-sm text-slate-400 mb-8">{meta.intro}</p>

          <div className="space-y-6 text-sm text-slate-700 leading-relaxed">
            {REFUND_SECTIONS.map((s, i) => (
              <section key={i}>
                <h2 className="text-lg font-bold mb-2">{s[lang].h}</h2>
                <p>{s[lang].p}</p>
                {s.link && (
                  <p className="mt-1">
                    <a href={s.link.href} className="text-indigo-600 underline">
                      {s.link[lang]}
                    </a>
                  </p>
                )}
              </section>
            ))}
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}