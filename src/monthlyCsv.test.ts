import { expect, it } from "vitest";
import { newPlan, newAsset } from "./plans";
import { calculatePortfolio } from "./engine/portfolio";
import { monthlyCsv } from "./monthlyCsv";

function simulate(transfer: boolean) {
  const plan = newPlan();
  plan.period = {
    startMonth: "2027-01",
    timing: "end",
    years: "0",
    months: "2",
  };
  const asset = plan.assets[0]!;
  Object.assign(asset, {
    name: '=1+2,"危険"\\n',
    initialYen: "1500000",
    initialCostYen: "1000000",
    monthlyYen: "0",
    annualPercent: "0",
  });
  const cash = { ...newAsset(2), account: "現金" as const, annualPercent: "0" };
  plan.assets.push(cash);
  plan.withdrawals.push({
    id: "r1",
    startMonth: "2027-01",
    endMonth: "",
    kind: "once",
    sources: [{ assetId: asset.id, weight: "100" }],
    unit: "gross",
    destination: transfer ? cash.id : "",
    allocation: "priority",
    value: "300000",
  });
  const result = calculatePortfolio(plan.period, plan.assets, plan);
  if (!result.ok) throw new Error(result.message);
  return monthlyCsv(result);
}
it("CSVはBOM付きで各月1行、利用者の入力文字列や数式は出力しない", () => {
  const csv = simulate(false);
  expect(csv.startsWith("\uFEFF年月,")).toBe(true);
  expect(csv).not.toContain("=1+2");
  const lines = csv.trimEnd().split("\r\n");
  expect(lines).toHaveLength(3);
  expect(lines.every((line) => line.split(",").length === 15)).toBe(true);
  expect(lines[1]).toBe(
    "2027-01,0,0,1000000,1200000,1118740,500000,300000,279685,20315,800000,100000,300000,20315,279685",
  );
  expect(lines[2]).toContain("2027-02,0,0,1000000,1200000");
});
it("現金への移動を支出や外部元本に二重計上しない", () => {
  expect(simulate(true)).toContain(
    "2027-01,0,0,1000000,1479685,1398425,500000,300000,0,20315,1079685,100000",
  );
});
