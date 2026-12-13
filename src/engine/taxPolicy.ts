import type { Decimal } from "decimal.js";
import { Amount, zero } from "./monthly";

// 確認日 2026-12-12。出典と計算の対象は docs/calculation-spec.md 第6・11節。
export const policyVersion = "JP-2026-12-12";
export const policyStartYear = 2024;
export const taxSources = {
  income: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1476.htm",
  surtax: "https://www.mof.go.jp/tax_policy/summary/income/b02.htm",
  nisa: "https://www.fsa.go.jp/policy/nisa2/know/index.html",
};
// 復興・防衛の付加税はいずれも、利益ではなく基準所得税の額に掛かる。
const periods = [
  { from: 2048, reconstruction: "0", defense: "0.01" },
  { from: 2027, reconstruction: "0.011", defense: "0.01" },
  { from: policyStartYear, reconstruction: "0.021", defense: "0" },
].map(({ from, reconstruction, defense }) => ({
  from,
  rate: new Amount(1)
    .plus(reconstruction)
    .plus(defense)
    .times("0.15")
    .plus("0.05"),
}));

export function saleTaxRate(year: number) {
  const period = periods.find((p) => year >= p.from);
  if (!period) throw new RangeError("制度の適用は2024年以降です。");
  return period.rate;
}

export const nisaLimits = {
  annual: { regular: new Amount(1200000), growth: new Amount(2400000) },
  total: new Amount(18000000),
  growth: new Amount(12000000),
};
export type NisaBucket = keyof typeof nisaLimits.annual;

export function liquidationTax(value: Decimal, basis: Decimal, rate: Decimal) {
  return Amount.max(value.minus(basis), zero).times(rate);
}

export type TargetUnit = "gross" | "net";

/** 売却直前の単一資産。手取り指定は同じ税率・取得額で売却額に逆算する。 */
export function quoteSale(
  value: Decimal,
  basis: Decimal,
  rate: Decimal,
  target: Decimal,
  unit: TargetUnit,
) {
  const fullTax = liquidationTax(value, basis, rate);
  const fullNet = value.minus(fullTax);
  if (value.isZero() || target.isZero())
    return {
      gross: zero,
      soldBasis: zero,
      realized: zero,
      tax: zero,
      net: zero,
    };
  if (target.gte(unit === "gross" ? value : fullNet))
    return {
      gross: value,
      soldBasis: basis,
      realized: value.minus(basis),
      tax: fullTax,
      net: fullNet,
    };
  const gross =
    unit === "gross" || fullTax.isZero()
      ? target
      : target.times(value).div(fullNet);
  const soldBasis = basis.eq(value) ? gross : gross.times(basis).div(value);
  const realized = gross.minus(soldBasis);
  // 手取り指定は目標から逆算した売却額との差を使い、割り算の丸めを不足額に持ち込まない。
  const tax =
    unit === "net"
      ? gross.minus(target)
      : Amount.max(realized, zero).times(rate);
  return {
    gross,
    soldBasis,
    realized,
    tax,
    net: unit === "net" ? target : gross.minus(tax),
  };
}
