// components/FaqLd.js — 在 <Head> 注入 FAQPage JSON-LD（纯函数，SSR/Edge 安全，可单测）
// 反幻觉原则：仅渲染页面真实展示的问答，不编造；空数组时产空 mainEntity 不报错。
// 用法：在页面中放 <FaqLd questions={L.faqs} />，与可见的 FAQ 区内容保持一致。
import Head from "next/head";
import { faqLd, toLdString } from "../lib/jsonLd";

export default function FaqLd({ questions = [] }) {
  // 波十三加固修复：旧实现把 dangerouslySetInnerHTML 直接传给 <Head> 组件——
  // React 组件不消费该 prop，脚本被静默丢弃，导致全站预渲染 HTML 中
  // FAQPage JSON-LD 为零（contract/verify/terms 页实测确认）。
  // 现改为与 StructuredData 相同的正确模式：Head 内真实 <script> 子节点，
  // SSR 时序列化进初始 HTML（Google 静态抓取也可见，不再依赖客户端注水）。
  const s = toLdString(faqLd(questions)).replace(/</g, "\\u003c");
  return (
    <Head>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: s }} />
    </Head>
  );
}
