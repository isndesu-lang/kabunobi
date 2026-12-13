import { expect, it } from "vitest";
import { calculatePortfolio } from "./engine/portfolio";
import { newAsset } from "./plans";
import { buildTrend } from "./trend";

const period = {
  startMonth: "2027-01",
  years: "1",
  months: "0",
  timing: "end" as const,
};

it("売却税で1万円をまたぐ場合も、目盛の上下限と金額単位は共通にする", () => {
  const asset = { ...newAsset(1), initialYen: "8000", annualPercent: "30" };
  const result = calculatePortfolio(period, [asset]);
  if (!result.ok) throw new Error(result.message);
  const before = buildTrend(result, "", false);
  const after = buildTrend(result, "", true);
  expect(after.axis).toEqual(before.axis);
  expect(after.axis.scale).toBe(10000);
  expect(after.axis.suggestedMax).toBeGreaterThan(10400);
  expect(before.series[0]!.values.at(-1)!.toFixed(2)).toBe("10400.00");
  expect(after.series[0]!.values.at(-1)!.toFixed(2)).toBe("9912.44");
  expect(after.series[1]!.values).toEqual(before.series[1]!.values);
});

it("個別資産と全体で縦軸を分け、NISA単独なら税引後の選択は適用しない", () => {
  const small = {
    ...newAsset(1),
    account: "NISA成長投資枠" as const,
    initialYen: "1000",
  };
  const large = { ...newAsset(2), initialYen: "1000000" };
  const result = calculatePortfolio(period, [small, large]);
  if (!result.ok) throw new Error(result.message);
  const selected = buildTrend(result, small.id, true);
  expect(selected.axis.scale).toBe(1);
  expect(selected.showNet).toBe(false);
  expect(selected.series[0]!.values[0]!.toNumber()).toBe(1000);
  const total = buildTrend(result, "", true);
  expect(total.axis.scale).toBe(10000);
  expect(total.showNet).toBe(true);
  expect(total.series[0]!.values[0]!.toNumber()).toBe(1001000);
});
