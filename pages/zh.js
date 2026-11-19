import Head from "next/head";
import LocaleAlias from "../components/LocaleAlias";

// /zh — 中文语言别名：落地后设置中文并重定向到首页（不索引，避免重复内容）
export const metadata = {
  title: "中文版 — Weacond",
  robots: { index: false, follow: true },
};

export default function ZhAlias() {
  return (
    <>
      <Head>
        <title>中文版 — Weacond</title>
      </Head>
      <LocaleAlias locale="zh" />
    </>
  );
}
