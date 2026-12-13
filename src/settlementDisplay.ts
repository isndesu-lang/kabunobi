import type { Decimal } from "decimal.js";

const assetColors = [
  "#236c90",
  "#209679",
  "#b29a47",
  "#8b72ce",
  "#e27879",
  "#43879b",
];
export function assetColor(index: number) {
  return assetColors[index % assetColors.length]!;
}

export function formatRate(rate: Decimal) {
  return rate.isInteger() ? rate.toFixed(1) : rate.toFixed();
}

const integer = new Intl.NumberFormat("ja-JP");
export function yen(value: Decimal) {
  return integer.format(BigInt(value.toFixed(0))) + "円";
}
export function shortageYen(value: Decimal) {
  return value.gt(0) && value.lt("0.5") ? "1円未満" : yen(value);
}
