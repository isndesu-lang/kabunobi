import { expect, test } from "vitest";
import { Amount } from "./engine/monthly";
import { calculatePortfolio } from "./engine/portfolio";
import {
  newPlan,
  newLibrary,
  decodeLibrary,
  newAsset,
  type Plan,
} from "./plans";
import { purchasingPower, requiredMonthly, timeline } from "./insights";
import { monthlyCsv } from "./monthlyCsv";
import { buildTrend } from "./trend";

function setup() {
  const p = newPlan();
  p.period.startMonth = "2039-01";
  const a = p.assets[0]!;
  return { p, a };
}
function run(p: Plan) {
  const result = calculatePortfolio(p.period, p.assets, p);
  if (!result.ok) throw Error(JSON.stringify(result));
  return result;
}

test("成長枠を優先する積立は両枠と課税に分けて年明けに成長枠へ戻る", () => {
  const { p, a } = setup();
  p.period.months = "1";
  a.account = "NISA成長投資枠";
  a.monthlyYen = "350000";
  p.regularOverflow = p.taxableOverflow = true;
  const r = run(p);
  expect(r.assets.map((a) => a.balance.toNumber())).toEqual([
    2750000, 1200000, 600000,
  ]);
  expect(r.nisa[11]?.regularAnnual.toNumber()).toBe(0);
  expect(r.nisa[12]?.regularAnnual.toNumber()).toBe(1200000);
  expect(
    r.nisaAdjustments
      .find((x) => x.yearMonth === "2039-11")
      ?.regular.toNumber(),
  ).toBe(100000);
  expect(r.principal.toNumber()).toBe(4550000);
});
// 期待値は55桁の固定小数点で年倍率の12乗根を二分探索し、等額積立の終価式で算出。
// 増額例では月3万円を20年、月2万円を10年の2つに分けて計算。
test.each([
  [
    "0",
    "30000",
    "5",
    "20",
    "end",
    false,
    "12174134.55953409676723676036044527540896696",
  ],
  [
    "0",
    "30000",
    "5",
    "20",
    "end",
    true,
    "15261397.78556341508635870326325797036343680",
  ],
  [
    "1000000",
    "50000",
    "7",
    "30",
    "start",
    false,
    "66415497.95912518787097791337125068933864788",
  ],
  [
    "500000",
    "20000",
    "-3",
    "10",
    "end",
    false,
    "2440276.85847260665720265062458017947937141",
  ],
] as const)(
  "長期の複利式と照合 初期%s円・月%s円・年%s%%・%s年・%s・増額%s",
  (initialYen, monthlyYen, annualPercent, years, timing, change, expected) => {
    const { p, a } = setup();
    p.period = { ...p.period, startMonth: "2027-01", years, timing };
    Object.assign(a, { initialYen, monthlyYen, annualPercent });
    if (change)
      a.events = [
        {
          id: "increase",
          kind: "contribution",
          month: "2037-01",
          value: "50000",
        },
      ];
    const actual = run(p).balance;
    expect(actual.minus(expected).abs().lt("1e-15")).toBe(true);
    expect(actual.toFixed(0)).toBe(new Amount(expected).toFixed(0));
  },
);

test("同じNISA枠を共有しても、超過分は資産ごとの購入先にだけ回す", () => {
  const { p, a } = setup();
  const b = newAsset(2);
  p.assets.push(b);
  a.account = b.account = "NISAつみたて投資枠";
  a.monthlyYen = b.monthlyYen = "100000";
  a.overflow = "growth";
  b.overflow = "taxable";
  const saved = decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!;
  const r = run(saved);
  expect(r.assets.map((x) => [x.account, x.balance.toNumber()])).toEqual([
    ["NISAつみたて投資枠", 600000],
    ["NISAつみたて投資枠", 600000],
    ["NISA成長投資枠", 600000],
    ["課税口座", 600000],
  ]);
  expect(r.nisa[11]?.growthAnnual.toNumber()).toBe(1800000);
  b.overflow = "strict";
  expect(calculatePortfolio(p.period, p.assets, p)).toMatchObject({
    ok: false,
    nisaAssetId: b.id,
  });
  delete b.overflow;
  expect(run(p).balance.toNumber()).toBe(1800000);
  const bad = JSON.stringify(newLibrary(p)).replace(
    '"overflow":"growth"',
    '"overflow":"other"',
  );
  expect(() => decodeLibrary(bad)).toThrow();
});

test("成長枠の一括投資はつみたて枠に回さない", () => {
  const { p, a } = setup();
  a.account = "NISA成長投資枠";
  a.events = [
    { id: "once", kind: "lumpSum", month: "2039-06", value: "3000000" },
  ];
  p.regularOverflow = true;
  const r = run(p);
  expect(r.balance.toNumber()).toBe(2400000);
  expect(r.nisaAdjustments[0]?.skipped.toNumber()).toBe(600000);
  p.taxableOverflow = true;
  const s = run(p);
  expect(s.assets.map((a) => a.balance.toNumber())).toEqual([2400000, 600000]);
  expect(s.nisa[11]?.regularAnnual.toNumber()).toBe(1200000);
});
test("ボーナスは成長枠、通常の積立はつみたて枠。現金から二重に引き落とさない", () => {
  const { p, a } = setup();
  const cash = newAsset(2);
  cash.account = "現金";
  cash.initialYen = "2000000";
  p.assets.push(cash);
  a.fundingCashId = cash.id;
  a.account = "NISAつみたて投資枠";
  a.monthlyYen = "100000";
  a.events = [
    {
      id: "summer",
      kind: "lumpSum",
      month: "2039-06",
      value: "500000",
      growthPurchase: true,
    },
  ];
  p.displayOrder = [cash.id, a.id];
  p.inflation = "2";
  const restored = decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!;
  const r = run(restored);
  expect(r.assets.map((a) => a.balance.toNumber())).toEqual([
    1200000, 300000, 500000,
  ]);
  expect(r.principal.toNumber()).toBe(2000000);
  expect(r.nisa[5]?.growthAnnual.toNumber()).toBe(1900000);
  expect(r.nisa[5]?.regularAnnual.toNumber()).toBe(600000);
  const id = "nisa-growth:" + a.id;
  expect(monthlyCsv(r, id).split("\r\n")[6]).toContain(
    "2039-06,0,500000,0,500000,500000,0,",
  );
  expect(
    buildTrend(r, id, false, { calendar: timeline(restored) }).markers.get(
      "2039-06",
    )?.[0],
  ).toContain("一括投資");
});
test("旧データのまま復元し、目標月の必要額を1円単位で逆算。表示期間は目標判定に影響しない", async () => {
  const { p, a } = setup();
  p.goal.yen = "1200001";
  const restored = decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!;
  expect(restored).toEqual(p);
  const answer = await requiredMonthly(restored, a.id, "2039-06");
  expect(answer?.amount).toBe(200001);
  a.monthlyYen = String(answer?.amount);
  const t = buildTrend(run(p), "", true, {
    goal: p.goal,
    from: "2039-05",
    until: "2039-06",
  });
  expect(t.months).toEqual(["2039-05", "2039-06"]);
  expect(t.reached).toBe("2039-06");
  expect(
    purchasingPower(new Amount(1020000), new Amount(2), 12).toNumber(),
  ).toBe(1000000);
});
test("NISA見送り設定で目標に届かないときは必要額を提示しない", async () => {
  const { p, a } = setup();
  p.goal.yen = "1200001";
  a.account = "NISAつみたて投資枠";
  expect(await requiredMonthly(p, a.id, "2039-12")).toBeNull();
});
