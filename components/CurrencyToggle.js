import { useLanguage } from "../contexts/LanguageContext";

/**
 * 显示货币切换（USD / MYR 参考价）。仅影响页面显示串；Stripe 结算恒 USD。
 * 受控组件：currency / onChange 由页面持有（默认 usd，国际访客零干扰）。
 */
export default function CurrencyToggle({ currency, onChange }) {
  const { lang } = useLanguage();
  const cls = (active) =>
    `px-3 py-1 text-xs font-bold rounded-lg transition-colors ${
      active
        ? "bg-indigo-600 text-white"
        : "bg-white text-slate-600 border border-slate-200 hover:border-indigo-300"
    }`;
  return (
    <div
      className="inline-flex gap-2"
      role="group"
      aria-label={lang === "en" ? "Display currency" : "显示货币"}
    >
      <button type="button" className={cls(currency === "usd")} onClick={() => onChange("usd")}>
        US$
      </button>
      <button type="button" className={cls(currency === "myr")} onClick={() => onChange("myr")}>
        RM
      </button>
    </div>
  );
}