import { expect, test } from "vitest";
import { resetAnnualOpening } from "./engine/nisa";
import { Amount } from "./engine/monthly";
import { calculatePortfolio } from "./engine/portfolio";
import {
  changeAccount,
  newPlan,
  newLibrary,
  decodeLibrary,
  newAsset,
  type Plan,
} from "./plans";
import { purchasingPower, requiredMonthly, timeline } from "./insights";
import { monthlyCsv } from "./monthlyCsv";
import { buildTrend } from "./trend";
import { switchWithdrawalPeriod } from "./engine/withdrawals";

function setup() {
  const p = newPlan();
  p.period.startMonth = "2039-01";
  const a = p.assets[0]!;
  return { p, a };
}
function run(p: Plan) {
  const result = calculatePortfolio(p.period, p.assets, {
    ...p,
    projectWithdrawals: true,
  });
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

test("預金の税引後年利を月複利で反映し、内部振替で元本・税額を増やさない", () => {
  const { p, a } = setup();
  a.account = "預金";
  a.initialYen = "1200000";
  a.annualPercent = "1";
  const fund = newAsset(2);
  fund.category = "債券ファンド";
  fund.fundingCashId = a.id;
  fund.events = [
    { id: "transfer", kind: "lumpSum", month: "2039-12", value: "500000" },
  ];
  p.assets.push(fund);
  const result = run(decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!);
  expect(result.assets.map((v) => v.balance.toNumber())).toEqual([
    712000, 500000,
  ]);
  expect(result.assets[1]?.category).toBe("債券ファンド");
  expect(result.gain.toNumber()).toBe(12000);
  expect(result.assets[0]?.gain.toNumber()).toBe(12000);
  expect(result.principal.toNumber()).toBe(1200000);
  expect(result.afterTax.eq(result.balance)).toBe(true);
  a.annualPercent = "-1";
  expect(calculatePortfolio(p.period, p.assets, p).ok).toBe(false);
});

test("その他の税率は資産ごとの売却益に適用し、開始時・終了時・売却・延長で一致", () => {
  const { p, a, w } = drawdown();
  Object.assign(a, {
    account: "その他",
    category: "その他",
    customCategory: "BTC",
    taxPercent: "30",
    initialYen: "2000000",
    initialCostYen: "1000000",
    monthlyYen: "0",
  });
  w.unit = "net";
  w.value = "170000";
  const r = run(decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!);
  expect(r.openingAfterTax.toNumber()).toBe(1700000);
  expect(r.afterTax.toNumber()).toBe(1700000);
  expect(r.extension?.rows).toHaveLength(10);
  expect(r.extension?.records[0]?.lines[0]?.tax.toNumber()).toBe(30000);
  expect(r.extension?.rows[0]?.afterTax.toNumber()).toBe(1530000);
  for (const id of ["", a.id]) {
    const csv = monthlyCsv(r, id).trimEnd().split("\r\n");
    expect(csv).toHaveLength(23);
    expect(csv[13]).toContain("2040-01,0,0,1000000,1800000,1530000,");
    expect(csv.at(-1)).toMatch(
      /^2040-10,0,0,1000000,0,0,.*,200000,30000,170000$/,
    );
  }
  w.afterPeriod = false;
  w.kind = "once";
  const sold = run(p);
  expect(sold.sold.toNumber()).toBe(200000);
  expect(sold.tax.toNumber()).toBe(30000);
  expect(sold.spent.toNumber()).toBe(170000);
  expect(sold.afterTax.toNumber()).toBe(1530000);
  w.unit = "gross";
  w.value = "200000";
  expect(run(p).tax.toNumber()).toBe(30000);
  a.initialCostYen = "2500000";
  expect(run(p).tax.toNumber()).toBe(0);
});

test("その他は0〜100％を個別に指定し、従来の分類だけの資産・NISAは保存時の口座設定を維持", () => {
  const { p, a } = setup();
  a.account = "その他";
  a.category = "その他";
  a.initialYen = "2000000";
  a.initialCostYen = "1000000";
  for (const invalid of [undefined, "", "-1", "100.1", "3.1234567", "NaN"]) {
    a.taxPercent = invalid;
    expect(calculatePortfolio(p.period, p.assets, p).ok).toBe(false);
  }
  for (const [rate, expected] of [
    ["0", 2000000],
    ["100", 1000000],
    ["２０．５", 1795000],
  ] as const) {
    a.taxPercent = rate;
    expect(run(p).afterTax.toNumber()).toBe(expected);
  }
  const prior = {
    ...a,
    id: "old",
    account: "課税口座" as const,
    taxPercent: undefined,
  };
  p.assets.push(prior, { ...prior, id: "nisa", account: "NISA成長投資枠" });
  const r = run(decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!);
  expect(r.assets.map((v) => v.afterTax.toNumber())).toEqual([
    1795000, 1796850, 2000000,
  ]);
  expect(r.afterTax.toNumber()).toBe(5591850);
});

test("下落時にNISAの見送りが始まる手前の達成額を見つける", async () => {
  const { p, a } = setup();
  p.period.startMonth = "2027-01";
  p.goal.yen = "1170000";
  a.account = "NISAつみたて投資枠";
  a.annualPercent = "-5";
  a.overflow = "skip";
  const answer = await requiredMonthly(p, a.id, "2027-12");
  expect(answer?.amount).toBe(99809);
  expect(answer?.balance.toFixed(0)).toBe("1170006");
  a.monthlyYen = "99808";
  expect(run(p).balance.lt(p.goal.yen)).toBe(true);
});

test("預金から移した額の利息は月末振替だけ。月初は当月入金も原資にできる", () => {
  const { p, a } = setup();
  Object.assign(p.period, { years: "0", months: "1", timing: "start" });
  Object.assign(a, {
    account: "預金",
    annualPercent: "1",
    initialYen: "1000000",
  });
  const fund = newAsset(2);
  fund.fundingCashId = a.id;
  fund.monthlyYen = "1000000";
  p.assets.push(fund);
  expect(run(p).balance.toString()).toBe("1000000");
  p.period.timing = "end";
  expect(run(p).balance.toFixed(0)).toBe("1000830");
  p.period.timing = "start";
  a.monthlyYen = "500000";
  fund.monthlyYen = "1200000";
  const r = run(p);
  expect(r.principal.toNumber()).toBe(1500000);
  expect(r.assets[0]?.balance.toFixed(0)).toBe("300249");
  expect(r.assets[0]?.gain.toFixed(0)).toBe("249");
});

test("運用終了翌月からの取り崩しを解除すると保存前の終了月も戻る", () => {
  const { p, w } = drawdown();
  Object.assign(w, {
    afterPeriod: false,
    startMonth: "2039-02",
    endMonth: "2039-08",
  });
  Object.assign(w, switchWithdrawalPeriod(w, true));
  const saved = decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!;
  expect(run(saved).records).toHaveLength(0);
  const rule = saved.withdrawals[0]!;
  Object.assign(rule, switchWithdrawalPeriod(rule, false));
  expect(rule.endMonth).toBe("2039-08");
  expect(run(saved).extension).toBeUndefined();
});

test("ボーナス月の増額と成長枠・課税口座の一括を合算せず、翌月は通常の積立に戻る", () => {
  const { p, a } = setup();
  a.account = "NISAつみたて投資枠";
  a.monthlyYen = "30000";
  const cash = newAsset(2);
  cash.account = "預金";
  cash.initialYen = "4000000";
  p.assets.push(cash);
  a.fundingCashId = cash.id;
  a.overflow = "taxable";
  const month = "2039-06";
  a.events = [
    { id: "extra", month, kind: "bonus", value: "200000" },
    { id: "tax", month, kind: "taxableLumpSum", value: "100000" },
    {
      id: "growth",
      month,
      kind: "lumpSum",
      growthPurchase: true,
      value: "2500000",
    },
  ];
  const saved = decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!;
  const r = run(saved);
  expect(r.rows[5]!.contribution.toNumber()).toBe(230000);
  expect(r.rows[6]!.contribution.toNumber()).toBe(30000);
  expect(r.rows[5]!.lumpSum.toNumber()).toBe(2600000);
  expect(r.balance.toNumber()).toBe(4000000);
  expect(
    r.assets.find((x) => x.account === "課税口座")?.balance.toNumber(),
  ).toBe(200000);
  expect(r.nisa.at(-1)?.growthAnnual.toNumber()).toBe(0);
  expect(r.nisa.at(-1)?.regularAnnual.toNumber()).toBe(640000);
  a.events = [...a.events, { id: "stop", month, kind: "pause", value: "" }];
  expect(calculatePortfolio(p.period, p.assets, p).ok).toBe(false);
  a.events = [{ id: "extra", month, kind: "bonus", value: "200000" }];
  a.monthlyYen = "0";
  expect(calculatePortfolio(p.period, p.assets, p).ok).toBe(false);
});

test("開始年変更は年内分だけクリアし、計画外の簿価と元データは維持", () => {
  const opening = {
    regular: { sold: "50000", bought: "100000", outside: "50000" },
  };
  expect(resetAnnualOpening(opening)).toEqual({
    regular: { outside: "50000" },
  });
  expect(opening.regular.bought).toBe("100000");
});

test("その他から現金に変更し、保存後に戻しても種類名・年利・税率が残る", () => {
  const { p, a } = setup();
  Object.assign(a, {
    account: "その他",
    category: "その他",
    customCategory: "BTC",
    annualPercent: "8",
    taxPercent: "30",
    initialYen: "1000000",
  });
  Object.assign(a, changeAccount(a, "現金"));
  expect(run(p).balance.toNumber()).toBe(1000000);
  const saved = decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!;
  const b = saved.assets[0]!;
  Object.assign(b, changeAccount(b, "その他"));
  expect(b).toMatchObject({
    annualPercent: "8",
    taxPercent: "30",
    customCategory: "BTC",
  });
  expect(run(saved).afterTax.toFixed(0)).toBe("1056000");
});

function drawdown() {
  const { p, a } = setup();
  a.monthlyYen = "7500";
  a.initialYen = "10000";
  const w: Plan["withdrawals"][number] = {
    id: "draw",
    kind: "monthly",
    startMonth: "2039-12",
    afterPeriod: true,
    endMonth: "",
    unit: "gross",
    value: "30000",
    allocation: "priority",
    sources: [{ assetId: a.id, weight: "100" }],
    destination: "",
  };
  p.withdrawals.push(w);
  return { p, a, w };
}
test("運用終了翌月の定額支出をグラフに延長し、最終月の不足と元の集計を区別", () => {
  const { p, a } = drawdown();
  const restored = decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!;
  const r = run(restored);
  expect(r.yearMonth).toBe("2039-12");
  expect(r.rows).toHaveLength(12);
  expect(r.balance.toNumber()).toBe(100000);
  expect(r.records).toHaveLength(0);
  expect(timeline(restored)[0]?.month).toBe("2040-01");
  expect(r.extension?.firstShortage).toBe("2040-04");
  expect(r.extension?.stopped).toBe("empty");
  for (const id of ["", a.id]) {
    const t = buildTrend(r, id, false, { from: "2040-01" });
    expect(t.series[0]!.values.map((v) => v.toNumber())).toEqual([
      70000, 40000, 10000, 0,
    ]);
  }
});
test("終了月を指定したら延長せず、未指定なら現金の最低額を守り、定率なら100年が上限", () => {
  const { p, a, w } = drawdown();
  w.afterPeriod = false;
  w.endMonth = "2039-12";
  expect(run(p).extension).toBeUndefined();
  w.endMonth = "";
  a.account = "現金";
  a.minimumYen = "10000";
  const r = run(p);
  expect(r.extension?.stopped).toBe("unavailable");
  expect(r.extension?.rows.at(-1)?.balance.toNumber()).toBe(10000);
  w.kind = "rate";
  w.value = "4";
  expect(run(p).extension?.rows).toHaveLength(1200);
});
