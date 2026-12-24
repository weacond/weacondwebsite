/**
 * 货币【显示层】（波二十七）：Stripe 结算货币恒为 USD（lib/stripe.js 会话 currency=usd），
 * 本模块只做显示换算——让马来西亚访客在决策点看到令吉参考价，不触碰收款链路。
 * 参考汇率为披露常量（2026-12-24，非结算汇率）；调整只改本文件。
 * 真正按 MYR 结算（含 FPX）= 未来批次：需双币种价格表 + 业主定 MYR 价位。
 */
export const DISPLAY_CURRENCIES = ["usd", "myr"];
export const MYR_DISPLAY_RATE = 4.2; // 2026-12-24 参考汇率：1 USD ≈ 4.2 MYR（仅显示）

/** 是否受支持的显示货币（非法值 → false，调用方应回落 usd） */
export function isDisplayCurrency(c) {
  return DISPLAY_CURRENCIES.includes(c);
}

/** cents(USD 分) → 简洁显示串。usd: "$7" / "$9.9" / "$99"；myr: "≈RM29"（取整令吉参考） */
export function formatMoneyShort(cents, currency = "usd") {
  const c = Math.max(0, Math.trunc(Number(cents) || 0));
  if (currency === "myr") return `≈RM${Math.round((c / 100) * MYR_DISPLAY_RATE)}`;
  const usd = c / 100;
  return `$${Number.isInteger(usd) ? usd : usd.toFixed(2).replace(/0$/, "")}`;
}

/** cents(USD 分) → 两位小数 USD（"$7.00"）；myr 同简洁版 */
export function formatMoney(cents, currency = "usd") {
  const c = Math.max(0, Math.trunc(Number(cents) || 0));
  if (currency === "myr") return `≈RM${Math.round((c / 100) * MYR_DISPLAY_RATE)}`;
  return `$${(c / 100).toFixed(2)}`;
}