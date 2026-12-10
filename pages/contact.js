import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import Head from "next/head";
import SeoHead from "../components/SeoHead.js";
import { useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import Link from "next/link";


const zh = {
  title: "联系我们",
  subtitle: "联系 Weacond：产品反馈、合作洽谈、隐私与法律事务。客服 SLA：ProQuant ≤5 分钟，普通 ≤2 小时，退款 ≤24 小时。",
  lead: "客服目标：ProQuant 首次响应 ≤5 分钟，普通用户 ≤2 小时，退款 ≤24 小时。",
  sent: "已打开你的邮件客户端，消息已预填——请在客户端中点击发送。若没有弹出，请直接访问 weacond@gmail.com。",
  sentRetry: "邮件客户端没有打开？点此重试",
  sentBack: "返回修改",
  formHint: "提交将打开你的邮件客户端，消息预填发送至 weacond@gmail.com。",
  name: "姓名", email: "邮箱", topic: "问题类型", message: "消息", submit: "发送消息",
  topics: ["产品问题", "支付/账单", "数据错误", "Bug 报告", "合作/企业", "其他"],
  emailHint: "邮件：weacond@gmail.com",
  urgentHint: "紧急问题或企业咨询请直接邮件联系。",
  linkTicket: "已有账号？提交客服工单，随时追踪处理进度 →",
};
const en = {
  title: "Contact Us",
  subtitle: "Contact Weacond: product feedback, partnerships, privacy & legal. SLA: ProQuant first response ≤5 min, standard ≤2 h, refunds ≤24 h.",
  lead: "SLA: ProQuant first response ≤5 min, standard users ≤2 h, refunds ≤24 h.",
  sent: "Your email client opened with the message pre-filled — please hit send there. If nothing popped up, email weacond@gmail.com directly.",
  sentRetry: "Email client didn't open? Try again",
  sentBack: "Edit message",
  formHint: "Submitting opens your email client with the message pre-filled for weacond@gmail.com.",
  name: "Name", email: "Email", topic: "Topic", message: "Message", submit: "Send message",
  topics: ["Product issue", "Payment / Billing", "Data error", "Bug report", "Partnership / Enterprise", "Other"],
  emailHint: "Email: weacond@gmail.com",
  urgentHint: "For urgent or enterprise inquiries, please email us directly.",
  linkTicket: "Already have an account? Open a support ticket and track progress anytime →",
};

export default function ContactPage() {
  const { lang } = useLanguage();
  const L = lang === "en" ? en : zh;
  const [sent, setSent] = useState(false);
  const [mailtoHref, setMailtoHref] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    // 诚实发送通道：站内没有面向访客的邮件后端（send-digest 的 EMAIL_SEND_URL 管道属订阅者简报），
    // 表单把内容预填进用户自己的邮件客户端发往公示邮箱——绝不假装「已发送」。
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name") || "").trim();
    const email = String(data.get("email") || "").trim();
    const topic = String(data.get("topic") || "");
    const message = String(data.get("message") || "").trim();
    const subject = `[Weacond] ${topic}`;
    const body = `Name: ${name}\nEmail: ${email}\nTopic: ${topic}\n\n${message}`;
    const href = `mailto:weacond@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setMailtoHref(href);
    window.location.href = href;
    setSent(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <Head>
        <title>{L.title} — Weacond</title>
        <meta name="description" content={L.subtitle} />
        <meta name="robots" content="index, follow" />
        <SeoHead title={L.title} description={L.subtitle} path="/contact" />
      </Head>
      <Navbar />
      <section className="pt-28 pb-16 px-4">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-3xl font-bold mb-4">{L.title}</h1>
          <p className="text-slate-600 mb-8">
            {L.lead}
          </p>

          {sent ? (
            <div className="bg-indigo-50 text-indigo-700 p-6 rounded-xl border border-indigo-200 text-center space-y-3">
              <p>{L.sent}</p>
              <p className="text-sm">
                <a href={mailtoHref} className="underline hover:no-underline">{L.sentRetry}</a>
                {" · "}
                <button type="button" onClick={() => setSent(false)} className="underline hover:no-underline">
                  {L.sentBack}
                </button>
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="bg-white rounded-2xl p-8 shadow-sm border border-slate-100 space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="contact-name" className="block text-sm font-medium mb-1">{L.name}</label>
                  <input id="contact-name" name="name" required className="w-full px-4 py-2.5 border rounded-lg focus:ring-2 focus:ring-indigo-500 text-sm" />
                </div>
                <div>
                  <label htmlFor="contact-email" className="block text-sm font-medium mb-1">{L.email}</label>
                  <input id="contact-email" name="email" type="email" required className="w-full px-4 py-2.5 border rounded-lg focus:ring-2 focus:ring-indigo-500 text-sm" />
                </div>
              </div>
              <div>
                <label htmlFor="contact-topic" className="block text-sm font-medium mb-1">{L.topic}</label>
                <select id="contact-topic" name="topic" className="w-full px-4 py-2.5 border rounded-lg text-sm">
                  {L.topics.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="contact-message" className="block text-sm font-medium mb-1">{L.message}</label>
                <textarea id="contact-message" name="message" required rows={4} maxLength={1500} className="w-full px-4 py-2.5 border rounded-lg focus:ring-2 focus:ring-indigo-500 text-sm resize-none" />
              </div>
              <button type="submit"
                className="w-full bg-indigo-600 text-white font-semibold py-2.5 rounded-lg hover:bg-indigo-500 transition-colors">
                {L.submit}
              </button>
              <p className="text-xs text-slate-400 text-center">{L.formHint}</p>
            </form>
          )}

          <div className="mt-8 text-center text-sm text-slate-500">
            <p className="mb-3">
              <Link href="/support" className="underline hover:no-underline text-indigo-600">{L.linkTicket}</Link>
            </p>
            <p>{L.emailHint}</p>
            <p className="mt-2">
              {L.urgentHint}
            </p>
          </div>
        </div>
      </section>
      <Footer />
    </div>
  );
}