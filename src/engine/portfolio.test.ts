import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { calculatePortfolio, type Asset, type Period } from "./portfolio";

const period: Period = {
  startMonth: "2027-01",
  years: "1",
  months: "0",
  timing: "end",
};
function asset(id: string, changes: Partial<Asset> = {}): Asset {
  return {
    id,
    name: id,
    account: "指定なし",
    initialYen: "0",
    monthlyYen: "0",
    annualPercent: "0",
    events: [],
    ...changes,
  };
}
function project(assets: Asset[], settings = period) {
  const result = calculatePortfolio(settings, assets);
  if (!result.ok) throw new Error(result.message);
  return result;
}

describe("複数資産", () => {
  it.each(["start", "end"] as const)(
    "現金・NASDAQ100・オルカンの全月を独立した積立式で照合する（月%s）",
    (timing) => {
      const result = project(
        [
          asset("cash", { name: "現金", initialYen: "1000000" }),
          asset("nas", {
            name: "NASDAQ100",
            annualPercent: "10",
            monthlyYen: "30000",
          }),
          asset("all", {
            name: "オルカン",
            annualPercent: "5",
            monthlyYen: "50000",
          }),
        ],
        { ...period, timing },
      );
      const Ref = Decimal.clone({ precision: 55 });
      function annuity(month: number, rate: string, contribution: number) {
        const factor = new Ref(rate).div(100).plus(1).pow(new Ref(1).div(12));
        const endValue = factor
          .pow(month)
          .minus(1)
          .div(factor.minus(1))
          .times(contribution);
        return timing === "end" ? endValue : endValue.times(factor);
      }
      for (const [i, row] of result.rows.entries()) {
        const nas = annuity(i + 1, "10", 30000),
          all = annuity(i + 1, "5", 50000);
        expect(
          nas.minus(result.assets[1]!.rows[i]!.balance).abs().lt("1e-18"),
        ).toBe(true);
        expect(
          all.minus(result.assets[2]!.rows[i]!.balance).abs().lt("1e-18"),
        ).toBe(true);
        expect(result.assets[0]!.rows[i]!.balance.eq(1000000)).toBe(true);
        expect(
          nas.plus(all).plus(1000000).minus(row.balance).abs().lt("1e-18"),
        ).toBe(true);
        expect(row.principal.toNumber()).toBe(1000000 + (i + 1) * 80000);
      }
      expect(result.openingBalance.toString()).toBe("1000000");
      expect(result.gain.eq(result.balance.minus(result.principal))).toBe(true);
    },
  );

  it("同名でも各口座の予定が独立し、並べ替えや改名で合計が変わらない", () => {
    const a = asset("a", {
      name: "同じ投信",
      account: "課税口座",
      monthlyYen: "100",
      events: [
        { id: "e1", month: "2027-02", kind: "pause", value: "" },
        { id: "e2", month: "2027-03", kind: "resume", value: "200" },
      ],
    });
    const b = asset("b", {
      name: "同じ投信",
      account: "NISA成長投資枠",
      monthlyYen: "50",
      events: [{ id: "e1", month: "2027-02", kind: "lumpSum", value: "800" }],
    });
    const settings = { ...period, years: "0", months: "3" };
    const result = project([a, b], settings);
    expect(result.assets.map((x) => x.balance.toNumber())).toEqual([300, 950]);
    expect(
      result.rows.map((x) => [
        x.contribution.toNumber(),
        x.lumpSum.toNumber(),
        x.balance.toNumber(),
      ]),
    ).toEqual([
      [150, 0, 150],
      [50, 800, 1000],
      [250, 0, 1250],
    ]);
    expect(project([b, { ...a, name: "改名" }], settings).rows).toEqual(
      result.rows,
    );
  });
  it("一方のマイナス年利を他方の残高に適用しない", () => {
    const result = project([
      asset("a", { initialYen: "100000", annualPercent: "-20" }),
      asset("b", {
        initialYen: "100000",
        events: [{ id: "r", month: "2027-01", kind: "rate", value: "10" }],
      }),
    ]);
    expect(result.assets.map((x) => x.balance.toNumber())).toEqual([
      80000, 110000,
    ]);
    expect(result.balance.toNumber()).toBe(190000);
  });
  it("円未満を含む2資産を足してから四捨五入する", () => {
    const first = asset("a", { initialYen: "50", annualPercent: "0.8" });
    const result = project([first, { ...first, id: "b" }]);
    expect(result.assets.map((x) => x.balance.toFixed(0))).toEqual([
      "50",
      "50",
    ]);
    expect(result.balance.toString()).toBe("100.8");
    expect(result.balance.toFixed(0)).toBe("101");
  });
  it("1資産では従来の初期条件を再現し、ゼロ残高の資産も加えられる", () => {
    const first = asset("a", {
      initialYen: "1000000",
      monthlyYen: "10000",
      annualPercent: "5",
    });
    expect(project([first]).balance.toFixed(0)).toBe("1172726");
    expect(project([first, asset("zero")]).rows).toEqual(project([first]).rows);
  });
  it("20資産を100年運用し、全資産で1年間積立を止めた期間を正しく集計する", () => {
    const assets = Array.from({ length: 20 }, (_, index) => {
      const monthly = String(index + 1);
      return asset(String(index), {
        initialYen: "100",
        monthlyYen: monthly,
        events: [
          { id: "stop", month: "2077-01", kind: "pause", value: "" },
          { id: "restart", month: "2078-01", kind: "resume", value: monthly },
        ],
      });
    });
    const result = project(assets, { ...period, years: "100" });
    expect(result.rows).toHaveLength(1200);
    expect(result.assets).toHaveLength(20);
    expect(result.rows[600]!.contribution.isZero()).toBe(true);
    expect(result.rows[612]!.contribution.toNumber()).toBe(210);
    expect(result.rows[1199]!.yearMonth).toBe("2126-12");
    expect(result.balance.toNumber()).toBe(2000 + 210 * (1200 - 12));
  });

  it("不正な資産だけを特定し、部分合計を返さない", () => {
    const result = calculatePortfolio(period, [
      asset("good"),
      asset("bad", {
        name: "　",
        annualPercent: "-100",
        events: [{ id: "p", month: "2028-01", kind: "pause", value: "" }],
      }),
    ]);
    if (result.ok) throw new Error("入力エラーを期待");
    expect([...result.errors.keys()]).toEqual(["bad"]);
    expect(result.errors.get("bad")).toMatchObject({
      name: expect.any(String),
      annualPercent: expect.any(String),
      events: [{ month: expect.any(String) }],
    });
    expect(result).not.toHaveProperty("balance");
  });
  it("共通期間の入力エラーを資産と区別して返す", () => {
    const result = calculatePortfolio({ ...period, startMonth: "" }, [
      asset("one"),
      asset("two"),
    ]);
    if (result.ok) throw new Error("年月エラーを期待");
    expect(result.shared.startMonth).toBeTruthy();
    expect(result.errors.size).toBe(0);
  });
  it("空の計画・空または重複したIDで集計しない", () => {
    for (const list of [[], [asset("")], [asset("same"), asset("same")]])
      expect(calculatePortfolio(period, list).ok).toBe(false);
  });
  it("個別の上限内でも合計が上限を初めて超えた年月を返す", () => {
    const first = asset("a", {
      initialYen: "1000000000000",
      annualPercent: "99999900",
    });
    const result = calculatePortfolio(period, [first, { ...first, id: "b" }]);
    expect(result).toMatchObject({
      ok: false,
      message: expect.stringContaining("2027-12"),
    });
  });
});
