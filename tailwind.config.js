/** @type {import('tailwindcss').Config} */
// 波十一 · 设计系统：brand/signal/slate 色阶以 lib/contrast.js（PALETTES）为单一事实源，
// 本文件不手抄色值。contrast.js 是 ESM 而 tailwind.config.js 是 CJS（不能 require），
// 故构建期直接读源码并求值 PALETTES 字面量——designCompliance 守卫会断言求值结果
// 与源码声明一致，防止此处解析逻辑与事实源脱节。
const fs = require("fs");
const path = require("path");

function loadPalettes() {
  const src = fs.readFileSync(path.join(__dirname, "lib", "contrast.js"), "utf8");
  const m = /export const PALETTES = (\{[\s\S]*?\n\});/.exec(src);
  if (!m) throw new Error("tailwind.config.js: 无法从 lib/contrast.js 解析 PALETTES（设计令牌事实源被改动？）");
  // 仅求值纯数据对象字面量（hex 色值），无函数调用，安全。
  return new Function(`return ${m[1]};`)();
}

const PALETTES = loadPalettes();

module.exports = {
  // 深色模式：以 <html class="dark"> 为开关（由 contexts/ThemeContext.js 管理，
  // 默认跟随 prefers-color-scheme，可手动切换并持久化到 localStorage）。
  darkMode: "class",
  content: [
    "./pages/**/*.{js,jsx}",
    "./components/**/*.{js,jsx}",
    "./contexts/**/*.{js,jsx}"
  ],
  theme: {
    extend: {
      colors: {
        primary: '#4F46E5',
        accent: '#7C3AED',
        // ── 波十一 · 设计系统语义色阶（事实源 = lib/contrast.js PALETTES，上方已求值）──
        // brand = indigo 系（primary 600 对齐既有主题）；signal 四态对齐 /api/signals
        // dataMode（live/partial/demo）+ 风险 danger。浅底文本一律用 700 档（AA 4.5:1），
        // 深底一律用 300/400 档；实底徽章用 700 档配白字。改色阶只改 contrast.js。
        brand: PALETTES.brand,
        signal: PALETTES.signal,
        slate: PALETTES.slate,
      },
      fontFamily: {
        sans: ['var(--font-inter, system-ui)', 'system-ui', 'sans-serif']
      },
      animation: {
        fadeIn: 'fadeIn 600ms ease-out forwards'
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: 0, transform: 'translateY(12px)' },
          '100%': { opacity: 1, transform: 'translateY(0)' }
        }
      }
    },
  },
  plugins: [],
}
