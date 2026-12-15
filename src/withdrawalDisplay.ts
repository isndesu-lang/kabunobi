import type { Projection } from "./engine/results";
import type { Withdrawal } from "./engine/withdrawals";
import {
  readYearMonth,
  readRate,
  readYen,
  toYearMonth,
} from "./engine/planInputs";
import { zero } from "./engine/monthly";

// 売却額と手取り額は基準が異なる。補充のための売却も生活費の不足に足さない。
export function withdrawalShortfalls(result: Projection) {
  const missing = result.records.filter((r) => !r.reserve && r.shortage.gt(0));
  return (["gross", "net"] as const)
    .flatMap((unit) => {
      const records = missing.filter((r) => r.unit === unit);
      const first = records[0];
      if (!first) return [];
      const month = records.filter((r) => r.yearMonth === first.yearMonth);
      return [
        {
          unit,
          yearMonth: first.yearMonth,
          first: month.reduce((sum, r) => sum.plus(r.shortage), zero),
          target: month.reduce((sum, r) => sum.plus(r.target), zero),
          total: records.reduce((sum, r) => sum.plus(r.shortage), zero),
        },
      ];
    })
    .sort((a, b) => a.yearMonth.localeCompare(b.yearMonth));
}

export function monthlyWithdrawals(result: Projection, assetId?: string) {
  const byMonth = new Map<
    string,
    {
      gross: typeof zero;
      tax: typeof zero;
      net: typeof zero;
      transfer: boolean;
    }
  >();
  for (const record of [
    ...result.records,
    ...(result.extension?.records ?? []),
  ]) {
    if (record.reserve) continue;
    for (const line of record.lines) {
      if (assetId && assetId !== line.assetId) continue;
      const totals = byMonth.get(record.yearMonth) ?? {
        gross: zero,
        tax: zero,
        net: zero,
        transfer: false,
      };
      totals.gross = totals.gross.plus(line.gross);
      totals.tax = totals.tax.plus(line.tax);
      totals.net = totals.net.plus(line.net);
      totals.transfer ||= !!record.destination;
      byMonth.set(record.yearMonth, totals);
    }
  }
  return [...byMonth].map(([month, row]) => ({
    ...row,
    month,
    year: month.slice(0, 4),
  }));
}

// 満額を連続して取り崩せた月だけを数える。振替、複数の支出、定率を定額に置き換えない。
export function withdrawalDuration(
  result: Projection,
  rules: readonly Withdrawal[],
) {
  const active = rules.filter((r) =>
    r.kind === "monthly"
      ? readYen(r.value)?.gt(0)
      : r.kind === "rate" && readRate(r.value)?.gt(0),
  );
  const rule = active[0];
  if (
    active.length !== 1 ||
    !rule ||
    rule.kind !== "monthly" ||
    rule.destination
  )
    return;
  const amount = readYen(rule.value);
  if (!amount?.gt(0)) return;
  const end = readYearMonth(result.yearMonth)!;
  const start = rule.afterPeriod ? end + 1 : readYearMonth(rule.startMonth)!;
  const until = rule.endMonth
    ? readYearMonth(rule.endMonth)!
    : end + (result.extension?.rows.length ?? 0);
  const label = "取り崩し" + (rules.indexOf(rule) + 1);
  const first =
    result.records.find(
      (r) => !r.reserve && r.label === label && r.shortage.gt(0),
    ) ??
    result.extension?.records.find(
      (r) => r.label === label && r.shortage.gt(0),
    );
  const short = first?.yearMonth;
  const months = short ? readYearMonth(short)! - start : until - start + 1;
  const partial = first?.target.gt(first.shortage);
  const lastFull = months > 0 ? toYearMonth(start + months - 1) : undefined;
  const empty =
    rule.endMonth && until < end
      ? undefined
      : result.extension?.stopped === "empty"
        ? result.extension.rows.at(-1)?.yearMonth
        : result.balance.isZero()
          ? result.rows.find(
              (row) =>
                row.yearMonth >= (lastFull ?? toYearMonth(start)) &&
                row.balance.isZero(),
            )?.yearMonth
          : undefined;
  return {
    amount,
    unit: rule.unit,
    months,
    short,
    partial,
    empty,
    lastFull,
    start: toYearMonth(start),
  };
}
