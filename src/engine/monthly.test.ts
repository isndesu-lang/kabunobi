import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { monthEndBalance, monthlyGrowthFactor } from "./monthly";

describe("月単位の複利", () => {
  it.each([
    ["5", "1050000"],
    ["0", "1000000"],
    ["-20", "800000"],
  ])("入出金なしなら12か月後に実効年率 %s%% に一致する", (rate, expected) => {
    const factor = monthlyGrowthFactor(rate);
    let balance = new Decimal(1_000_000);
    for (let month = 0; month < 12; month++) {
      balance = monthEndBalance(balance, 0, factor, "end");
    }
    expect(balance.minus(expected).abs().lt("1e-18")).toBe(true);
  });

  it("月初の積立だけが当月の運用対象になる", () => {
    const factor = new Decimal("1.01");
    expect(monthEndBalance(0, 10_000, factor, "start").toString()).toBe(
      "10100",
    );
    expect(monthEndBalance(0, 10_000, factor, "end").toString()).toBe("10000");
  });

  it("円未満の残高を翌月に引き継ぐ", () => {
    const factor = new Decimal("1.005");
    const first = monthEndBalance(100, 0, factor, "end");
    expect(monthEndBalance(first, 0, factor, "end").toString()).toBe(
      "101.0025",
    );
  });

  it.each(["-100", "-101", "NaN", "Infinity"])(
    "想定年利 %s を拒否する",
    (rate) => {
      expect(() => monthlyGrowthFactor(rate)).toThrow(RangeError);
    },
  );

  it("負の積立額を入金として扱わない", () => {
    expect(() => monthEndBalance(100, -1, new Decimal(1), "end")).toThrow(
      RangeError,
    );
  });
});
