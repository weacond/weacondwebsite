// lib/theme.js — 主题解析（纯函数，SSR/Edge 安全，无 DOM、无网络）
// 把「持久化的主题偏好」+「系统 prefers-color-scheme」映射成最终配色 light/dark。
// 设计：显式 'light'/'dark' 直接采用；'system' 或非法/缺失值一律回退到系统偏好，
// 绝不抛异常、绝不臆造——保证在 SSR 首帧、旧浏览器、脏 localStorage 下都安全。

export const THEMES = ["light", "dark", "system"];

// 决定最终配色：
//   - 'light'/'dark' → 直接采用（用户显式选择优先）
//   - 'system'（或缺失/非法）→ 跟随 prefers-color-scheme（prefersDark）
export function resolveEffectiveTheme(persisted, prefersDark) {
  if (persisted === "light" || persisted === "dark") return persisted;
  return prefersDark ? "dark" : "light";
}

// 把任意用户输入归一到合法主题（用于写回 localStorage / 切换）。
// 非法值（含 null/undefined/大小写/空格）一律回退 'system'，绝不落脏值。
export function normalizeTheme(input) {
  return THEMES.includes(input) ? input : "system";
}
