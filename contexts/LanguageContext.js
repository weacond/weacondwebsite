import { createContext, useContext, useState, useEffect } from "react";

const LanguageContext = createContext();

/**
 * lang:
 *  - UI language: 'zh' or 'en' (controls labels)
 *  - Book language keys from Notion are expected to be: 'cn', 'bilingual', 'en'
 */

export function LanguageProvider({ children }) {
  const [lang, setLang] = useState("zh");

  // optional: persist UI language in localStorage so navigation doesn't reset it
  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("weacond_lang") : null;
    if (saved === "zh" || saved === "en") setLang(saved);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      // 同步 <html lang>，让 lang 属性与所选 UI 语言一致（i18n / 无障碍 / SEO）。
      // SSR 默认 'zh'（见 pages/_document.js）；此处客户端按实际语言纠正。
      document.documentElement.lang = lang;
      localStorage.setItem("weacond_lang", lang);
    }
  }, [lang]);

  return (
    <LanguageContext.Provider value={{ lang, setLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
