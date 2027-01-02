import { Fragment } from "react";
import { parseInline } from "../lib/r2";

/**
 * 行内 Markdown 渲染：**bold** / *italic* / `code` → <strong>/<em>/<code>。
 * 分段解析在 lib/r2.js 的 parseInline（纯函数、可单测）；本组件只把段映射到 JSX。
 * 背景：2027-01-02 书页事故——markdownToBlocks 只产纯文本，行内星号被原样渲染，
 * 页面观感如垃圾站。块级解析仍走 markdownToBlocks，行内富文本走本组件。
 */
export default function InlineMarkdown({ text }) {
  const segs = parseInline(text);
  return (
    <>
      {segs.map((s, i) => {
        if (s.kind === "bold") return <strong key={i}>{s.value}</strong>;
        if (s.kind === "italic") return <em key={i}>{s.value}</em>;
        if (s.kind === "code")
          return (
            <code key={i} className="px-1.5 py-0.5 rounded bg-gray-100 text-[0.9em] text-pink-700">
              {s.value}
            </code>
          );
        return <Fragment key={i}>{s.value}</Fragment>;
      })}
    </>
  );
}