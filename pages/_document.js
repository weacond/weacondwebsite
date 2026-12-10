import { Html, Head, Main, NextScript } from "next/document";

// 自定义 _document：给 <html> 设置 lang 属性——i18n / 无障碍 / SEO 基本功。
// 缺失 lang 会让屏幕阅读器用错误语言朗读、搜索引擎 locale 识别差。
//
// SSR 默认主语言 'zh'（与 contexts/LanguageContext.js 的默认一致）。
// 本项目 i18n 是【客户端】切换（localStorage key 'weacond_lang'，Navbar 切换），
// SSR 时拿不到用户所选语言，故 SSR 用主语言兜底；客户端在 LanguageContext 切换时
// 同步 document.documentElement.lang（见该文件的 effect），保证 <html lang> 始终与所选语言一致。
//
// 注意：必须保留 Next 标准骨架（Head / Main / NextScript），否则破坏渲染。
// 暗色模式的 .dark 类由 _app.js 的 FOUC 脚本运行时加在 <html> 上，故此处 <Html> 不加 className，避免冲突。
export default function Document() {
  return (
    <Html lang="zh">
      <Head>
        {/* 全局 viewport（波二十移动 QA）：移动端浏览器默认按 ~980px 虚拟视口宽渲染再整体缩放，
            导致 Tailwind 全部 sm/md/lg 响应式断点失效、汉堡菜单与网格布局不可用。
            Pages Router 不会自动注入此 meta，故在此一处配置、全站生效。 */}
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
