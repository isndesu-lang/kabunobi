import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { calculateBasicPlan, type BasicPlanInput } from "./basicPlan";

const sample: BasicPlanInput = {
  initialYen: "1000000",
  monthlyYen: "10000",
  annualPercent: "5",
  years: "1",
  months: "0",
  timing: "end",
};

function project(changes: Partial<BasicPlanInput> = {}) {
  const result = calculateBasicPlan({ ...sample, ...changes });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}

describe("入力した条件での月次試算", () => {
  it("初期100万円、毎月1万円、年利5%で月末・月初の試算を再現する", () => {
    expect(project().balance.toFixed(0)).toBe("1172726");
    expect(project({ timing: "start" }).balance.toFixed(0)).toBe("1173226");
    expect(project().principal.toString()).toBe("1120000");
  });

  it.each([
    ["5.25", "start"],
    ["5.25", "end"],
    ["-12.5", "start"],
    ["-12.5", "end"],
  ] as const)(
    "年率%s%%・%s積立の全月を独立した等額積立式と照合する",
    (annualPercent, timing) => {
      const result = project({
        initialYen: "80503",
        monthlyYen: "2501",
        annualPercent,
        timing,
        years: "3",
        months: "7",
      });
      // 高精度の閉じた式を使い、実装のように前月残高を引き継がずに各月を求める。
      const Ref = Decimal.clone({ precision: 60 });
      const f = new Ref(annualPercent).div(100).plus(1).pow(new Ref(1).div(12));
      expect(result.rows).toHaveLength(43);
      for (const [index, row] of result.rows.entries()) {
        const month = index + 1;
        const growth = f.pow(month);
        const annuity = growth.minus(1).div(f.minus(1)).times(2501);
        const expected = growth
          .times(80503)
          .plus(timing === "start" ? annuity.times(f) : annuity);
        expect(row.month).toBe(month);
        expect(row.principal.toString()).toBe(String(80503 + 2501 * month));
        expect(expected.minus(row.balance).abs().lt("1e-18")).toBe(true);
      }
      expect(result.gain.eq(result.balance.minus(result.principal))).toBe(true);
    },
  );

  it.each(["start", "end"] as const)(
    "年利0%%・%s積立では18か月間損益が0円になる",
    (timing) => {
      const result = project({
        initialYen: "100000",
        monthlyYen: "10000",
        annualPercent: "0",
        years: "1",
        months: "6",
        timing,
      });
      expect(result.rows).toHaveLength(18);
      expect(result.balance.toString()).toBe("280000");
      expect(result.gain.isZero()).toBe(true);
    },
  );

  it("全角数字と3桁区切り、全角マイナスを受け付ける", () => {
    const result = project({
      initialYen: "１，０００，０００",
      monthlyYen: "０",
      annualPercent: "−２０",
      years: "１",
      months: "０",
    });
    expect(result.balance.toString()).toBe("800000");
    expect(result.gain.toString()).toBe("-200000");
  });

  it.each([
    ["0.5", "100.5", "101", "1"],
    ["-0.5", "99.5", "100", "-1"],
  ])(
    "年率%s%%・積立なしで、ちょうど半円になる残高と損益を正しく丸める",
    (annualPercent, balance, rounded, gain) => {
      const result = project({
        initialYen: "100",
        monthlyYen: "0",
        annualPercent,
      });
      expect(result.balance.toString()).toBe(balance);
      expect(result.balance.toFixed(0)).toBe(rounded);
      expect(result.gain.toFixed(0)).toBe(gain);
    },
  );

  it("1か月、初期資産・積立額がともに0円、下限直上の負の利回りを扱う", () => {
    const result = project({
      initialYen: "0",
      monthlyYen: "0",
      annualPercent: "-99.999999",
      years: "0",
      months: "1",
    });
    expect(result.rows).toHaveLength(1);
    expect(result.balance.isZero()).toBe(true);
  });

  it("入金上限と100年間の試算を扱う", () => {
    const result = project({
      initialYen: "1000000000000",
      monthlyYen: "1000000000000",
      annualPercent: "0",
      years: "100",
    });
    expect(result.rows).toHaveLength(1200);
    expect(result.balance.toString()).toBe("1201000000000000");
    expect(result.gain.isZero()).toBe(true);
  });

  it("評価額上限ちょうどは有効で、超過月があると部分的な結果を返さない", () => {
    const input = {
      ...sample,
      initialYen: "1000000000000",
      monthlyYen: "0",
      annualPercent: "99999900",
    };
    expect(project(input).balance.toString()).toBe("1000000000000000000");
    expect(calculateBasicPlan({ ...input, months: "1" })).toEqual({
      ok: false,
      errors: { balance: expect.stringContaining("13か月目") },
    });
  });
});

describe("入力の検証", () => {
  it.each([
    ["initialYen", "-1"],
    ["initialYen", "10,00"],
    ["initialYen", "1e4"],
    ["monthlyYen", "-1"],
    ["monthlyYen", "0.5"],
    ["monthlyYen", "1000000000001"],
    ["annualPercent", "-100"],
    ["annualPercent", "-101"],
    ["annualPercent", "Infinity"],
    ["annualPercent", "NaN"],
    ["annualPercent", "0.0000001"],
    ["annualPercent", "9".repeat(65)],
    ["years", "1.5"],
    ["years", ""],
    ["months", "12"],
    ["months", "-1"],
  ] as const)("%s の不正入力 %s を拒否する", (field, value) => {
    const result = calculateBasicPlan({ ...sample, [field]: value });
    const key = field === "years" || field === "months" ? "duration" : field;
    expect(result).toEqual({
      ok: false,
      errors: { [key]: expect.any(String) },
    });
  });

  it.each([
    ["0", "0"],
    ["100", "1"],
  ])("合計期間が範囲外の %s年%sか月を拒否する", (years, months) => {
    expect(calculateBasicPlan({ ...sample, years, months })).toEqual({
      ok: false,
      errors: { duration: expect.any(String) },
    });
  });

  it("初期資産と積立額の空欄は0円と同じ結果になる", () => {
    expect(project({ initialYen: "", monthlyYen: "　" })).toEqual(
      project({ initialYen: "0", monthlyYen: "0" }),
    );
  });

  it("不正な金額、未入力の年利・月数をまとめて返す", () => {
    expect(
      calculateBasicPlan({
        ...sample,
        initialYen: "-5",
        monthlyYen: "1.2",
        annualPercent: "",
        months: "",
      }),
    ).toEqual({
      ok: false,
      errors: {
        initialYen: expect.any(String),
        monthlyYen: expect.any(String),
        annualPercent: expect.any(String),
        duration: expect.any(String),
      },
    });
  });
});
