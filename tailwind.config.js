/** @type {import('tailwindcss').Config} */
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
        accent: '#7C3AED'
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
