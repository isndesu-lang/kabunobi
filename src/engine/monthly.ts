import { Decimal } from "decimal.js";

export const Amount = Decimal.clone({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});
export const zero = new Amount(0);

export type ContributionTiming = "start" | "end";

/** 12か月の倍率が入力した実効年率に一致するよう、1か月分の倍率を求める。 */
export function monthlyGrowthFactor(annualPercent: string): Decimal {
  return holdingFactors(new Amount(annualPercent))[1]!;
}

export function monthEndBalance(
  openingYen: Decimal.Value,
  contributionYen: Decimal.Value,
  factor: Decimal,
  timing: ContributionTiming,
): Decimal {
  const opening = new Amount(openingYen);
  const contribution = new Amount(contributionYen);
  if (
    !opening.isFinite() ||
    !contribution.isFinite() ||
    opening.lt(0) ||
    contribution.lt(0)
  ) {
    throw new RangeError(
      "残高と積立額には0円以上の有限の数値を指定してください。",
    );
  }
  if (!factor.isFinite() || factor.lte(0)) {
    throw new RangeError("運用倍率には正の有限の数値を指定してください。");
  }
  return timing === "start"
    ? opening.plus(contribution).times(factor)
    : opening.times(factor).plus(contribution);
}

/** 年倍率の「保有月数 / 12」乗。半年なら平方根を直接使い、月利の近似を繰り返さない。 */
export function holdingFactors(rate: Decimal) {
  if (!rate.isFinite() || rate.lte(-100)) {
    throw new RangeError(
      "想定年利は−100%より大きい有限の数値で入力してください。",
    );
  }
  const annual = rate.div(100).plus(1);
  const halfYear = annual.sqrt();
  const fourMonths = annual.cbrt();
  const twoMonths = fourMonths.sqrt();
  const units = [
    [12, annual],
    [6, halfYear],
    [4, fourMonths],
    [3, halfYear.sqrt()],
    [2, twoMonths],
    [1, twoMonths.sqrt()],
  ] as const;
  const factors = [new Amount(1)];
  for (let months = 1; months <= 12; months++) {
    const [unitMonths, unitFactor] = units.find(
      ([size]) => months % size === 0,
    )!;
    factors.push(unitFactor.pow(months / unitMonths));
  }
  return factors;
}

/** 年利が一定の1〜12か月について、期首残高と各入金を保有期間に応じて運用する。 */
export function balanceAfterDeposits(
  opening: Decimal,
  deposits: readonly Decimal[],
  factors: readonly Decimal[],
  timing: ContributionTiming,
) {
  const months = deposits.length;
  if (months === 1)
    return monthEndBalance(opening, deposits[0]!, factors[1]!, timing);
  const firstHoldingMonths = timing === "start" ? months : months - 1;
  let balance = opening.times(factors[months]!);
  for (const [index, deposit] of deposits.entries()) {
    const heldMonths = firstHoldingMonths - index;
    balance = balance.plus(deposit.times(factors[heldMonths]!));
  }
  return balance;
}
