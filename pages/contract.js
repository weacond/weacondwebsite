import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import FaqLd from "../components/FaqLd";
import StructuredData from "../components/StructuredData";
import Link from "next/link";
import { useLanguage } from "../contexts/LanguageContext";
import { COMPLIANCE_RULES } from "../lib/complianceRules";
import { breadcrumbLd } from "../lib/jsonLd";

// pages/contract.js — 波十三 Phase D · 诚实契约页（docs/FUTURE_DIRECTION.md §5）
//
// 把合规守卫规则【产品化】：公开列出本站文案被机器审查禁止的承诺型表述，以及我们
// 实际采用的诚实替代表述。单一事实源 = lib/complianceRules.js——页面渲染的禁则清单
// 与 tests/complianceCopy.guard.test.mjs 的全站扫描是同一份规则表、同一次实现，
// 不存在「页面说一套、守卫查另一套」的漂移空间（contractPage.guard 测试锁死）。
//
// 诚实边界（本页面向用户自陈，与守卫文件头声明同源）：机器审查是行级启发式，
// 有合法术语豁免与否定/疑问豁免，可能被措辞绕过——我们承诺的是「可机器复查的
// 红线 + 每次构建强制执行」，不是「绝对零违规」。

const zh = {
  title: "诚实契约",
  description:
    "Weacond 的文案合规契约：本站全部文案经机器审查，公开列出被禁止的绝对化承诺表述类别（不作收益担保、不称损失无可能）与我们实际使用的诚实替代表述，以及审查机制的局限。",
  intro:
    "金融平台的文案红线不是口号，而是每次构建都强制执行的可复查规则。这一页公开：禁止说什么、实际说什么、以及机器审查管不到哪里。",
  s1H: "一、机器审查：规则即代码",
  s1P:
    "本站文案由一套禁则规则表（lib/complianceRules.js）约束，覆盖页面、组件、数据层与上下文的全部源码。任何新增文案命中禁则且不属于诚实语境（否定句/问句/合法金融术语），CI 测试即失败、构建即被拦下。规则表是单一事实源：本页渲染的清单与审查器扫描的是同一份代码。",
  s2H: "二、禁则清单：禁止说 → 实际说",
  s2P:
    "以下每条都是审查器的黑名单规则。左列是被禁止的表述类型（审查对象，非本站主张），右列是本站实际采用的诚实表述：",
  bannedCol: "被禁止的表述",
  honestCol: "本站的诚实替代",
  ruleCol: "规则",
  s3H: "三、诚实边界：机器审查的局限",
  s3Items: [
    "行级文本扫描，不是语义理解：审查器逐行匹配禁则正则，可能被刻意措辞绕过。我们承诺的是红线可机器复查、每次构建强制执行，不是「绝对零违规」。",
    "合法术语豁免：保本止损（break-even）、无风险利率（risk-free rate）等金融概念按同行语境豁免——豁免绑定具体术语，不做整文件放行。",
    "否定与问句豁免：「任何系统都不能承诺回报」这类诚实 FAQ 不算违规；豁免只看匹配点附近上下文，可能被滥用，故规则表持续收紧。",
    "注释与文档不渲染给用户，不参与扫描；但对外发布渠道（营销物料、社媒）不在本审查半径内，由人工契约约束。",
  ],
  faqTitle: "关于诚实契约的常见问题",
  faqs: [
    {
      q: "这个契约对你们有约束力吗？",
      a: "有，且是机器约束：禁则规则表进版本库，每次构建强制扫描全站源码，命中即构建失败。规则变更必须走代码评审，历史可追溯。",
    },
    {
      q: "你们会承诺确定的投资回报吗？",
      a: "不会。任何承诺确定性回报的表述都在禁则清单里（见上表），机器审查会拦下它。历史表现不代表未来结果，市场有风险。",
    },
    {
      q: "机器审查能发现所有问题吗？",
      a: "不能，我们如实承认局限：它是行级启发式，存在豁免语境，也可能被措辞绕过。所以契约同时公开「审查半径之外」的部分，而不是宣称全知。",
    },
    {
      q: "如何查看规则本身？",
      a: "规则表 lib/complianceRules.js 与守卫测试 tests/complianceCopy.guard.test.mjs 都在本站源码仓库中公开，任何人可以复查、质疑并提交修订。",
    },
  ],
  relatedTitle: "相关页面",
  relatedTerms: "服务条款（法律框架）",
  relatedPrivacy: "隐私政策",
  relatedVerify: "验证方法（如何核查我们的记录）",
};

const en = {
  title: "Honesty Contract",
  description:
    "Weacond's copy-compliance contract: every page on this site passes machine review. We publish the categories of absolute return promises we forbid, the honest phrasing we use instead, and the limits of the review.",
  intro:
    "Copy red lines at a financial platform are not slogans — they are reviewable rules enforced on every build. This page publishes: what we are banned from saying, what we say instead, and where machine review stops.",
  s1H: "1. Machine review: rules as code",
  s1P:
    "Our copy is constrained by a ban-rule table (lib/complianceRules.js) covering all source in pages, components, data layers and contexts. Any new copy that trips a rule outside honest contexts (negations, questions, legitimate financial terms) fails CI and blocks the build. The rule table is the single source of truth: the list rendered on this page and the scanner are the same code.",
  s2H: "2. The ban list: forbidden → what we say instead",
  s2P:
    "Each row below is a blacklist rule in the scanner. The left column is the forbidden claim type (an object of review, not a position of this site); the right column is the honest phrasing we actually use:",
  bannedCol: "Forbidden claim",
  honestCol: "Our honest alternative",
  ruleCol: "Rule",
  s3H: "3. Honest limits: what machine review cannot do",
  s3Items: [
    "Line-level text scanning, not semantic understanding: the scanner matches ban regexes per line and can be evaded by deliberate wording. We promise reviewable red lines enforced on every build — not absolute perfection.",
    "Legitimate-term exemptions: break-even stops and the risk-free rate are financial concepts exempted in-line — exemptions bind to specific terms, never whole files.",
    "Negation and question exemptions: honest FAQs like \"no system can promise returns\" are not violations; exemptions read only local context and could be abused, so the rule table keeps tightening.",
    "Comments and docs are not rendered to users and are not scanned; but outbound channels (marketing material, social media) sit outside this review radius and are governed by a human contract.",
  ],
  faqTitle: "FAQ about the honesty contract",
  faqs: [
    {
      q: "Is this contract binding on you?",
      a: "Yes, and machine-binding: the ban-rule table lives in version control, every build scans the entire source tree, and a hit fails the build. Rule changes go through code review and are traceable.",
    },
    {
      q: "Do you promise deterministic investment returns?",
      a: "No. Any promise of deterministic returns is on the ban list (see above) and machine review blocks it. Past performance does not guarantee future results; markets carry risk.",
    },
    {
      q: "Can machine review catch everything?",
      a: "No, and we state the limits honestly: it is line-level heuristics with exempted contexts, and wording can evade it. That is why the contract also publishes what sits outside the review radius instead of claiming omniscience.",
    },
    {
      q: "How can I inspect the rules themselves?",
      a: "The rule table (lib/complianceRules.js) and the guard test (tests/complianceCopy.guard.test.mjs) are public in this site's source repository. Anyone can review, challenge, and propose revisions.",
    },
  ],
  relatedTitle: "Related pages",
  relatedTerms: "Terms of Service (legal framework)",
  relatedPrivacy: "Privacy Policy",
  relatedVerify: "Verification methods (how to audit our records)",
};

export default function ContractPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title} — Weacond</title>
        <meta name="description" content={L.description} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.description} path="/contract" />
      </Head>
      <FaqLd questions={L.faqs} />
      <StructuredData
        data={[breadcrumbLd([{ name: "Home", href: "/" }, { name: L.title, href: "/contract" }])]}
      />
      <Navbar />
      <section className="pt-28 pb-16 px-4">
        <div className="max-w-3xl mx-auto bg-white rounded-2xl p-8 shadow-sm border border-slate-100">
          <h1 className="text-3xl font-bold mb-2">{L.title}</h1>
          <p className="text-sm text-slate-500 mb-10">{L.intro}</p>

          <div className="space-y-10 text-sm text-slate-700 leading-relaxed">
            <section>
              <h2 className="text-lg font-bold mb-2">{L.s1H}</h2>
              <p>{L.s1P}</p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2">{L.s2H}</h2>
              <p className="mb-4">{L.s2P}</p>
              {/* 禁则清单：从单一事实源 lib/complianceRules.js 渲染（守卫测试与本页共用同一份规则） */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 font-semibold">{L.ruleCol}</th>
                      <th className="py-2 pr-4 font-semibold">{L.bannedCol}</th>
                      <th className="py-2 font-semibold">{L.honestCol}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {COMPLIANCE_RULES.map((r) => (
                      <tr key={r.id} className="border-b border-slate-100 align-top">
                        <td className="py-3 pr-4 text-slate-500 whitespace-nowrap">{r.id}</td>
                        <td className="py-3 pr-4">
                          <span className="text-rose-700 line-through decoration-rose-300">
                            {lang === "en" ? r.bannedEn : r.banned}
                          </span>
                          <span className="block text-xs text-slate-400 mt-1">
                            {lang === "en" ? r.whyEn : r.why}
                          </span>
                        </td>
                        <td className="py-3 text-emerald-800">
                          {lang === "en" ? r.honestEn : r.honest}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2">{L.s3H}</h2>
              <ul className="list-disc pl-5 space-y-2">
                {L.s3Items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-3">{L.faqTitle}</h2>
              <div className="space-y-4">
                {L.faqs.map((f, i) => (
                  <div key={i}>
                    <h3 className="font-semibold text-slate-900 mb-1">{f.q}</h3>
                    <p className="text-slate-600">{f.a}</p>
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2">{L.relatedTitle}</h2>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <Link href="/terms" className="text-indigo-600 underline">{L.relatedTerms}</Link>
                </li>
                <li>
                  <Link href="/privacy" className="text-indigo-600 underline">{L.relatedPrivacy}</Link>
                </li>
                <li>
                  <Link href="/verify" className="text-indigo-600 underline">{L.relatedVerify}</Link>
                </li>
              </ul>
            </section>
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}