import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { THEMES, resolveEffectiveTheme, normalizeTheme } from "../lib/theme";

// 主题上下文：'light' | 'dark' | 'system'。
// 设计镜像 LanguageContext——客户端持久化到 localStorage，切换时同步把 .dark 类
// 打到 <html>，并让 colorScheme 跟随，使原生表单/滚动条也适配。
// 首帧防闪烁由 _app.js 的内联脚本负责（在 React 挂载前同步设置 .dark），
// 这里的 useEffect 只做「React 状态与 DOM 对齐」，避免 FOUC。

const ThemeContext = createContext();
const STORAGE_KEY = "weacond_theme";

function getStored() {
  if (typeof window === "undefined") return "system";
  try {
    return normalizeTheme(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return "system";
  }
}

function prefersDark() {
  return typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
    : false;
}

// 把解析后的配色应用到 <html>（客户端）。SSR 下 no-op。
function applyToDocument(resolved) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (resolved === "dark") root.classList.add("dark");
  else root.classList.remove("dark");
  try {
    root.style.colorScheme = resolved;
  } catch {}
}

export function ThemeProvider({ children }) {
  // 初始用 'system'/'light' 占位；真实值由挂载后 useEffect 同步（首帧已防闪，见 _app.js）。
  const [theme, setThemeState] = useState("system");
  const [resolved, setResolved] = useState("light");

  useEffect(() => {
    const stored = getStored();
    const eff = resolveEffectiveTheme(stored, prefersDark());
    setThemeState(stored);
    setResolved(eff);
    applyToDocument(eff);
  }, []);

  const setTheme = useCallback((next) => {
    const t = normalizeTheme(next);
    setThemeState(t);
    try {
      window.localStorage.setItem(STORAGE_KEY, t);
    } catch {}
    const eff = resolveEffectiveTheme(t, prefersDark());
    setResolved(eff);
    applyToDocument(eff);
  }, []);

  // 在明/暗之间显式切换（退出 'system'，落到当前相反侧）。
  const toggle = useCallback(() => {
    setTheme(resolved === "dark" ? "light" : "dark");
  }, [resolved, setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, resolved, setTheme, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
