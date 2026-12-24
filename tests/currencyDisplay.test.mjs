import test from "node:test";
import assert from "node:assert/strict";
import {
  formatMoney,
  formatMoneyShort,
  isDisplayCurrency,
  MYR_DISPLAY_RATE,
} from "../lib/currency.js";

test("formatMoneyShort USD keeps concise style ($7 / $9.9 / $99)", () => {
  assert.equal(formatMoneyShort(700, "usd"), "$7");
  assert.equal(formatMoneyShort(990, "usd"), "$9.9");
  assert.equal(formatMoneyShort(9900, "usd"), "$99");
  assert.equal(formatMoneyShort(0, "usd"), "$0");
});

test("formatMoneyShort MYR rounds to ringgit reference", () => {
  assert.equal(formatMoneyShort(700, "myr"), "≈RM29"); // 7 × 4.2 = 29.4 → 29
  assert.equal(formatMoneyShort(990, "myr"), "≈RM42"); // 9.9 × 4.2 = 41.58 → 42
});

test("unknown currency falls back to USD; never throws", () => {
  assert.equal(formatMoneyShort(700, "eur"), "$7");
  assert.equal(formatMoneyShort("junk", "myr"), "≈RM0");
  assert.equal(isDisplayCurrency("myr"), true);
  assert.equal(isDisplayCurrency("eur"), false);
  assert.ok(MYR_DISPLAY_RATE > 0);
});

test("formatMoney two-decimal USD variant", () => {
  assert.equal(formatMoney(700, "usd"), "$7.00");
  assert.equal(formatMoney(700, "myr"), "≈RM29");
});