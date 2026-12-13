import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { calculateBasicPlan, type BasicPlanInput } from "./basicPlan";
import type { EventKind, PlanEvent } from "./planEvents";

const plan: BasicPlanInput = {
  startMonth: "2027-01",
  initialYen: "100000",
  monthlyYen: "10000",
  annualPercent: "0",
  years: "0",
  months: "4",
  timing: "end",
};

function event(
  month: string,
  kind: EventKind,
  value = "",
  id = `${month}/${kind}/${value}`,
): PlanEvent {
  return { id, month, kind, value };
}

function run(
  events: readonly PlanEvent[],
  input: Partial<BasicPlanInput> = {},
) {
  const result = calculateBasicPlan({ ...plan, ...input, events });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}

describe("年月付きの投資予定", () => {
  it("休止期間だけ積立を止め、年をまたいでも直前の月額で再開する", () => {
    const r = run(
      [
        { ...event("2027-12", "pause"), endMonth: "2028-01" },
        event("2028-01", "lumpSum", "1000"),
        event("2027-11", "contribution", "25000"),
      ],
      { startMonth: "2027-11" },
    );
    expect(r.rows.map((row) => row.contribution.toNumber())).toEqual([
      25000, 0, 0, 25000,
    ]);
    expect(r.balance.toNumber()).toBe(151000);
  });
  it("休止の翌月に明示した月額を優先し、最終月だけの休止もできる", () => {
    const r = run([
      { ...event("2027-02", "pause"), endMonth: "2027-02" },
      event("2027-03", "resume", "20000"),
      { ...event("2027-04", "pause"), endMonth: "2027-04" },
    ]);
    expect(r.rows.map((row) => row.contribution.toNumber())).toEqual([
      10000, 0, 20000, 0,
    ]);
  });
  it("登録順にかかわらず、指定月から停止・再開し、一括投資を1回だけ元本に加える", () => {
    const result = run([
      event("2027-04", "resume", "20000"),
      event("2027-02", "pause"),
      event("2027-03", "lumpSum", "50000"),
    ]);
    expect(
      result.rows.map((r) => [
        r.yearMonth,
        r.contribution.toNumber(),
        r.lumpSum.toNumber(),
        r.principal.toNumber(),
        r.balance.toNumber(),
      ]),
    ).toEqual([
      ["2027-01", 10000, 0, 110000, 110000],
      ["2027-02", 0, 0, 110000, 110000],
      ["2027-03", 0, 50000, 160000, 160000],
      ["2027-04", 20000, 0, 180000, 180000],
    ]);
    expect(result.gain.isZero()).toBe(true);
  });

  it.each([
    ["end", 252, 504],
    ["start", 284, 568],
  ] as const)(
    "同じ月の年利・積立変更と一括2件に%sの投資時期を適用し、停止後も残高は運用する",
    (timing, second, third) => {
      // 年倍率4096の12乗根は2。初月末残高110円、2か月目の入金は20+5+7円。
      const events = [
        event("2028-01", "lumpSum", "5"),
        event("2028-01", "contribution", "20"),
        event("2028-02", "contribution", "0"),
        event("2028-01", "rate", "409500"),
        event("2028-01", "lumpSum", "7"),
      ];
      const input = {
        startMonth: "2027-12",
        initialYen: "100",
        monthlyYen: "10",
        months: "3",
        timing,
      };
      const result = run(events, input);
      expect(result.rows.map((r) => r.balance.toFixed(0))).toEqual([
        "110",
        String(second),
        String(third),
      ]);
      expect(result.rows.map((r) => r.annualPercent.toString())).toEqual([
        "0",
        "409500",
        "409500",
      ]);
      expect(result.principal.toNumber()).toBe(142);
      expect(run([...events].reverse(), input).balance.eq(result.balance)).toBe(
        true,
      );
    },
  );

  it.each(["start", "end"] as const)(
    "利回りが年の途中で変わる31か月の%s積立を資金別の将来価値と照合する",
    (timing) => {
      const result = run(
        [
          event("2027-06", "rate", "-12.5"),
          event("2028-07", "rate", "4.75"),
          event("2027-04", "contribution", "7500"),
          event("2027-12", "pause"),
          event("2028-01", "lumpSum", "12345"),
          event("2028-04", "resume", "3500"),
        ],
        { annualPercent: "7.2", years: "2", months: "7", timing },
      );
      const Ref = Decimal.clone({ precision: 60 });
      const segments = [
        [5, "7.2"],
        [13, "-12.5"],
        [13, "4.75"],
      ] as const;
      const factors = segments.flatMap(([months, rate]) => {
        const factor = new Ref(rate).div(100).plus(1).pow(new Ref(1).div(12));
        return Array<Decimal>(months).fill(factor);
      });
      const growth = [new Ref(1)];
      const deposits = [
        ...Array<number>(3).fill(10000),
        ...Array<number>(8).fill(7500),
        ...Array<number>(4).fill(0),
        ...Array<number>(16).fill(3500),
      ];
      deposits[12] = 12345;
      let principal = 100000;
      for (let i = 0; i < 31; i++) {
        growth.push(growth[i]!.times(factors[i]!));
        principal += deposits[i]!;
        // 各入金に、入金以降の累積倍率だけを掛ける。過去の月末残高は使わない。
        const endFactor = growth[i + 1]!;
        let expected = endFactor.times(100000);
        for (let j = 0; j <= i; j++) {
          expected = expected.plus(
            endFactor
              .times(deposits[j]!)
              .div(growth[timing === "start" ? j : j + 1]!),
          );
        }
        expect(result.rows[i]!.principal.eq(principal)).toBe(true);
        expect(expected.minus(result.rows[i]!.balance).abs().lt("1e-18")).toBe(
          true,
        );
      }
    },
  );

  it.each([
    ["start", "5"],
    ["end", "6"],
  ] as const)(
    "途中の一括投資を%sに入れて12か月保有した半円を正しく丸める",
    (timing, months) => {
      const result = run([event("2027-06", "lumpSum", "100")], {
        initialYen: "0",
        monthlyYen: "0",
        annualPercent: "0.5",
        years: "1",
        months,
        timing,
      });
      expect(result.balance.toString()).toBe("100.5");
      expect(result.balance.toFixed(0)).toBe("101");
    },
  );

  it.each([
    ["2.01", 6, "50", "50.5", "51"],
    ["-1.99", 6, "50", "49.5", "50"],
    ["3.0301", 4, "50", "50.5", "51"],
    ["4.060401", 3, "50", "50.5", "51"],
    ["77.1561", 2, "5", "5.5", "6"],
  ] as const)(
    "途中から年利%s%%で%dか月保有した一括投資の半円を保つ",
    (rate, heldMonths, amount, exact, rounded) => {
      const result = run(
        [event("2027-02", "rate", rate), event("2027-02", "lumpSum", amount)],
        {
          initialYen: "0",
          monthlyYen: "0",
          months: String(heldMonths + 1),
          timing: "start",
        },
      );
      expect(result.balance.toString()).toBe(exact);
      expect(result.balance.toFixed(0)).toBe(rounded);
    },
  );

  it("開始月と終了月を含み、同じ月の一括投資の件数を固定しない", () => {
    const events = Array.from({ length: 2500 }, (_, i) =>
      event("2027-05", "lumpSum", "1", String(i)),
    );
    const result = run([event("2027-05", "rate", "0"), ...events], {
      startMonth: "2027-05",
      initialYen: "0",
      monthlyYen: "0",
      annualPercent: "-20",
      months: "1",
    });
    expect(result.rows).toHaveLength(1);
    expect(result.balance.toNumber()).toBe(2500);
    expect(result.principal.toNumber()).toBe(2500);
  });

  it("各一括投資が1兆円以下なら、同月合計が1兆円を超えても計算する", () => {
    const result = run([
      event("2027-01", "lumpSum", "1000000000000", "1"),
      event("2027-01", "lumpSum", "1", "2"),
    ]);
    expect(result.rows[0]!.lumpSum.toString()).toBe("1000000000001");
  });
});

describe("予定・期間の入力エラー", () => {
  it("休止終了月が前後に外れる場合と、休止期間内の積立変更を拒否する", () => {
    for (const endMonth of ["2027-01", "2027-05", ""]) {
      expect(
        calculateBasicPlan({
          ...plan,
          events: [{ ...event("2027-02", "pause"), endMonth }],
        }),
      ).toMatchObject({
        ok: false,
        errors: { events: [{ endMonth: expect.any(String) }] },
      });
    }
    expect(
      calculateBasicPlan({
        ...plan,
        events: [
          event("2027-03", "contribution", "100"),
          { ...event("2027-02", "pause"), endMonth: "2027-03" },
        ],
      }),
    ).toMatchObject({
      ok: false,
      errors: { events: [{ kind: expect.stringContaining("休止期間") }, {}] },
    });
  });
  it.each([
    ["rate", "rate"],
    ["contribution", "pause"],
    ["pause", "resume"],
    ["resume", "contribution"],
  ] as const)("同月の%sと%sの重複を両方の予定に示す", (first, second) => {
    const result = calculateBasicPlan({
      ...plan,
      events: [
        event("2027-02", first, "5", "1"),
        event("2027-02", second, "10", "2"),
      ],
    });
    expect(result).toEqual({
      ok: false,
      errors: {
        events: [
          { kind: expect.stringContaining("1件") },
          { kind: expect.stringContaining("1件") },
        ],
      },
    });
  });

  it.each([
    "2026-12",
    "2027-05",
    "2027-00",
    "2027-13",
    "",
    "0000-01",
    "2027-02-01",
  ])("範囲外または不正な適用年月 %s を拒否する", (month) => {
    expect(
      calculateBasicPlan({ ...plan, events: [event(month, "pause")] }),
    ).toEqual({
      ok: false,
      errors: { events: [{ month: expect.any(String) }] },
    });
  });

  it.each([
    ["rate", "-100"],
    ["rate", "NaN"],
    ["rate", ""],
    ["contribution", "0.5"],
    ["resume", "0"],
    ["resume", "-1"],
    ["lumpSum", "0"],
    ["lumpSum", "1000000000001"],
  ] as const)("%sの不正な値 %s を拒否する", (kind, value) => {
    expect(
      calculateBasicPlan({ ...plan, events: [event("2027-01", kind, value)] }),
    ).toEqual({
      ok: false,
      errors: { events: [{ value: expect.any(String) }] },
    });
  });

  it("期間を縮めても予定を切り捨てず、期間を戻すと同じ入力で計算できる", () => {
    const events = [event("2027-04", "lumpSum", "1")];
    const invalid = calculateBasicPlan({ ...plan, months: "3", events });
    expect(invalid).toEqual({
      ok: false,
      errors: { events: [{ month: expect.stringContaining("2027-03") }] },
    });
    expect(run(events).balance.toNumber()).toBe(140001);
  });

  it("年月のない旧形式では従来の金額を保ち、予定がある計画には開始年月を求める", () => {
    expect(run([], { startMonth: undefined }).balance.toNumber()).toBe(140000);
    for (const startMonth of [undefined, "", "not-a-month"]) {
      expect(
        calculateBasicPlan({
          ...plan,
          startMonth,
          events: [event("2027-01", "pause")],
        }),
      ).toEqual({ ok: false, errors: { startMonth: expect.any(String) } });
    }
  });

  it("年月の上端で1か月は計算でき、翌年にまたがる指定はエラーになる", () => {
    expect(
      run([], { startMonth: "9999-12", months: "1" }).rows[0]!.yearMonth,
    ).toBe("9999-12");
    expect(calculateBasicPlan({ ...plan, startMonth: "9999-12" })).toEqual({
      ok: false,
      errors: { duration: expect.any(String) },
    });
  });
});
