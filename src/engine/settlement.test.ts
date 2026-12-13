import { describe, expect, it } from "vitest";
import { Amount } from "./monthly";
import { calculatePortfolio, type Asset, type Period } from "./portfolio";
import { quoteSale, saleTaxRate } from "./taxPolicy";
import type { Withdrawal } from "./withdrawals";
import type { NisaOpening } from "./nisa";

const period: Period = {
  startMonth: "2039-01",
  years: "0",
  months: "1",
  timing: "end",
};
function asset(id: string, patch: Partial<Asset> = {}): Asset {
  return {
    id,
    name: id,
    account: "課税口座",
    initialYen: "0",
    annualPercent: "0",
    monthlyYen: "0",
    events: [],
    ...patch,
  };
}
const fund = asset("fund", {
  initialYen: "1500000",
  initialCostYen: "1000000",
});
const cash = asset("cash", { account: "現金" });
const nisa = asset("nisa", { account: "NISA成長投資枠" });
const regular = asset("regular", { account: "NISAつみたて投資枠" });
function rule(patch: Partial<Withdrawal> = {}): Withdrawal {
  return {
    id: "r",
    kind: "once",
    startMonth: period.startMonth,
    endMonth: "",
    value: "300000",
    unit: "gross",
    allocation: "priority",
    sources: [{ assetId: "fund", weight: "100" }],
    destination: "",
    ...patch,
  };
}
function simulate(
  assets: Asset[],
  withdrawals: Withdrawal[] = [],
  settings = period,
  nisaOpening?: NisaOpening,
) {
  const result = calculatePortfolio(settings, assets, {
    withdrawals,
    nisaOpening,
  });
  if (!result.ok) throw new Error(result.message);
  return result;
}
function invalid(
  assets: Asset[],
  withdrawals: Withdrawal[] = [],
  settings = period,
  nisaOpening?: NisaOpening,
) {
  const result = calculatePortfolio(settings, assets, {
    withdrawals,
    nisaOpening,
  });
  if (result.ok) throw new Error("入力エラーを期待");
  expect(result).not.toHaveProperty("balance");
  return result;
}

describe("譲渡益と月次の取得額", () => {
  it.each([
    [2024, "0.20315"],
    [2026, "0.20315"],
    [2027, "0.20315"],
    [2038, "0.20315"],
    [2047, "0.20315"],
    [2048, "0.2015"],
  ])("売却年 %i の合成税率", (year, expected) => {
    expect(saleTaxRate(Number(year)).toString()).toBe(expected);
  });
  it("150万円のうち30万円を売る手計算例と残りの全売却を照合する", () => {
    const r = simulate([fund], [rule()]);
    const s = r.records[0]!.lines[0]!;
    expect(
      [
        s.gross,
        s.soldBasis,
        s.realized,
        s.tax,
        s.net,
        r.balance,
        r.basis,
        r.afterTax,
      ].map((v) => v.toNumber()),
    ).toEqual([
      300000, 200000, 100000, 20315, 279685, 1200000, 800000, 1118740,
    ]);
    expect(
      [r.principal, r.sold, r.spent, r.gain].map((v) => v.toNumber()),
    ).toEqual([1000000, 300000, 279685, 500000]);
  });
  it("全売却後の運用損益は分割売却・現金への移動でも税金を二重に引かない", () => {
    for (const withdrawals of [
      [],
      [rule()],
      [rule({ destination: "cash" })],
      [rule({ value: "1500000" })],
    ]) {
      const r = simulate([fund, cash], withdrawals);
      expect(r.gain.toNumber()).toBe(500000);
      expect(r.gainAfterSale.toNumber()).toBe(398425);
      expect(r.gain.minus(r.gainAfterSale).toNumber()).toBe(101575);
    }
  });

  it("非課税の利益、含み損、現金の支出を全売却後の損益に正しく反映する", () => {
    const r = simulate(
      [
        { ...fund, account: "NISA成長投資枠" },
        asset("loss", { initialYen: "500000", initialCostYen: "1200000" }),
        { ...cash, initialYen: "300000" },
      ],
      [rule({ sources: [{ assetId: "cash", weight: "100" }] })],
    );
    expect(r.spent.toNumber()).toBe(300000);
    expect(r.gainAfterSale.toNumber()).toBe(-200000);
    expect(r.gainAfterSale.eq(r.gain)).toBe(true);
  });

  it("累計売却額と残存簿価は購入元本と別に管理する", () => {
    const r = simulate([fund], [rule({ value: "279685", unit: "net" })]);
    expect(r.sold.toNumber()).toBe(300000);
    expect(r.spent.toNumber()).toBe(279685);
    expect(r.tax.toNumber()).toBe(20315);
    expect(
      r.principal.eq(r.basis.plus(r.records[0]!.lines[0]!.soldBasis)),
    ).toBe(true);
  });
  it("同じ銘柄でもNISA口座の手取りは税引前と一致する", () => {
    const r = simulate(
      [
        fund,
        {
          ...nisa,
          name: fund.name,
          initialYen: "1500000",
          initialCostYen: "1000000",
        },
      ],
      [rule({ sources: [{ assetId: nisa.id, weight: "100" }] })],
    );
    expect(r.tax.toNumber()).toBe(0);
    expect(r.spent.toNumber()).toBe(300000);
    expect(r.assets[0]!.balance.toNumber()).toBe(1500000);
    expect(r.assets[1]!.basis.toNumber()).toBe(800000);
  });
  it("含み益には定期課税せず、仮想全売却税だけを終了年の税率で計算", () => {
    const r = simulate([fund], [], {
      ...period,
      startMonth: "2047-12",
      months: "2",
    });
    expect(r.tax.isZero()).toBe(true);
    expect(r.rows.map((x) => x.afterTax.toNumber())).toEqual([
      1398425, 1399250,
    ]);
    expect(r.principal.toNumber()).toBe(1000000);
  });
  it("2047年12月と翌1月の売却はそれぞれ当月の税率を使う", () => {
    const r = simulate(
      [{ ...fund, initialCostYen: "0" }],
      [rule({ kind: "monthly", startMonth: "2047-12", value: "100000" })],
      { ...period, startMonth: "2047-12", months: "2" },
    );
    expect(r.records.map((x) => x.lines[0]!.tax.toNumber())).toEqual([
      20315, 20150,
    ]);
  });
  it.each(["gross", "net"] as const)(
    "含み損での部分売却（%s）は実現損失を残す",
    (unit) => {
      const r = simulate(
        [{ ...fund, initialYen: "500000" }],
        [rule({ unit, value: "100000" })],
      );
      expect(
        [r.tax, r.realized, r.basis, r.balance, r.spent].map((v) =>
          v.toNumber(),
        ),
      ).toEqual([0, -100000, 800000, 400000, 100000]);
    },
  );
  it("損失と別資産の利益を通算しない", () => {
    const r = simulate(
      [
        fund,
        asset("loss", { initialYen: "500000", initialCostYen: "1000000" }),
      ],
      [
        rule(),
        rule({
          id: "loss",
          value: "100000",
          sources: [{ assetId: "loss", weight: "100" }],
        }),
      ],
    );
    expect(r.realized.isZero()).toBe(true);
    expect(r.tax.toNumber()).toBe(20315);
  });
  it.each([
    ["1398425", 0],
    ["1400000", 1575],
  ])("全売却時の手取り境界 %s 円", (value, missing) => {
    const r = simulate([fund], [rule({ value: String(value), unit: "net" })]);
    expect(
      [r.balance, r.basis, r.spent, r.tax, r.records[0]!.shortage].map((v) =>
        v.toNumber(),
      ),
    ).toEqual([0, 0, 1398425, 101575, missing]);
  });
  it("残高ゼロでは割り算せず、未売却分の取得額を温存", () => {
    const r = simulate([{ ...fund, initialYen: "0" }], [rule({ unit: "net" })]);
    expect(r.sold.isZero()).toBe(true);
    expect(r.records[0]!.shortage.toNumber()).toBe(300000);
    expect(r.basis.toNumber()).toBe(1000000);
  });
  it("端数を毎月丸めず、手取り1円の逆算と繰り返し売却の収支が一致する", () => {
    const r = simulate(
      [fund],
      [rule({ kind: "monthly", unit: "net", value: "1" })],
      { ...period, years: "1", months: "0" },
    );
    expect(r.spent.toNumber()).toBe(12);
    expect(r.tax.gt(0) && r.tax.lt(1)).toBe(true);
    expect(r.records.every((x) => x.shortage.isZero())).toBe(true);
    expect(
      r.balance.plus(r.tax).plus(r.spent).minus(1500000).abs().lt("1e-18"),
    ).toBe(true);
  });
  it("手取りからの逆算を別方向の税計算と突き合わせる", () => {
    for (const b of ["0", "0.01", "45.678", "123.456", "240"]) {
      const v = new Amount("123.456"),
        basis = new Amount(b),
        rate = saleTaxRate(2039);
      const s = quoteSale(v, basis, rate, new Amount("12.345"), "net");
      const recomputed = quoteSale(v, basis, rate, s.gross, "gross");
      expect(s.net.toString()).toBe("12.345");
      expect(recomputed.net.minus(s.net).abs().lt("1e-23")).toBe(true);
    }
  });
  it.each([
    ["start", 400],
    ["end", 300],
  ] as const)(
    "同月の年利変更・入金（%s）・売却の順序",
    (timing, beforeSale) => {
      const p = asset("fund", {
        initialYen: "100",
        monthlyYen: "50",
        events: [
          {
            id: "rate",
            kind: "rate",
            month: period.startMonth,
            value: "409500",
          },
          {
            id: "lump",
            kind: "lumpSum",
            month: period.startMonth,
            value: "50",
          },
        ],
      });
      const r = simulate([p], [rule({ value: "100" })], { ...period, timing });
      expect(r.balance.toNumber()).toBe(beforeSale - 100);
      expect(
        r.records[0]!.lines[0]!.soldBasis.eq(new Amount(20000).div(beforeSale)),
      ).toBe(true);
    },
  );
  it("翌月は取り崩した後の残高を複利運用する", () => {
    const r = simulate(
      [asset("fund", { initialYen: "100", annualPercent: "409500" })],
      [rule({ value: "100" })],
      { ...period, months: "2" },
    );
    expect(r.rows.map((v) => v.balance.toNumber())).toEqual([100, 200]);
  });
});

describe("定額・定率・一括と現金", () => {
  it.each(["start", "end"] as const)(
    "現金原資の購入は利用できる額まで、一括を先に割り当てる（月%s）",
    (timing) => {
      const r = simulate(
        [
          { ...cash, initialYen: "95", monthlyYen: "15", minimumYen: "10" },
          { ...nisa, monthlyYen: "40", fundingCashId: "cash" },
          asset("other", {
            fundingCashId: "cash",
            annualPercent: "409500",
            events: [
              {
                id: "e",
                kind: "lumpSum",
                month: period.startMonth,
                value: "80",
              },
            ],
          }),
        ],
        [],
        { ...period, timing },
      );
      expect(r.assets.map((a) => a.balance.toNumber())).toEqual([
        10,
        20,
        timing === "start" ? 160 : 80,
      ]);
      expect(r.principal.toNumber()).toBe(110);
      expect(r.nisa[0]!.growthAnnual.toNumber()).toBe(2399980);
      expect(r.cashPurchases.map((p) => p.shortage.toNumber())).toEqual([
        0, 20,
      ]);
    },
  );
  it("売却代金での購入は翌月から可能で、途中で現金最低額を上げられる", () => {
    const r = simulate(
      [
        fund,
        {
          ...cash,
          events: [
            { id: "floor", kind: "minimum", month: "2039-02", value: "200000" },
          ],
        },
        { ...nisa, monthlyYen: "100000", fundingCashId: "cash" },
      ],
      [rule({ destination: "cash" })],
      { ...period, months: "2" },
    );
    expect(r.cashPurchases.map((v) => v.amount.toNumber())).toEqual([0, 79685]);
    expect(r.assets[1]!.balance.toNumber()).toBe(200000);
    expect(r.principal.toNumber()).toBe(1000000);
    expect(r.spent.isZero()).toBe(true);
  });
  it("取得額を入力する設定での空欄は試算エラー", () => {
    expect(
      invalid([{ ...fund, initialCostYen: "" }]).errors.get("fund")
        ?.initialCostYen,
    ).toBeTruthy();
  });
  it("一括を先に実行し、同月の定期取り崩しが現金への手取りを使える", () => {
    const r = simulate(
      [cash, fund],
      [
        rule({
          id: "living",
          kind: "monthly",
          value: "100000",
          sources: [{ assetId: "cash", weight: "100" }],
        }),
        rule({ destination: "cash" }),
      ],
    );
    expect(
      [r.balance, r.spent, r.sold, r.tax, r.principal, r.gain].map((v) =>
        v.toNumber(),
      ),
    ).toEqual([1379685, 100000, 300000, 20315, 1000000, 500000]);
    expect(r.assets[0]!.balance.toNumber()).toBe(179685);
    expect(r.records.map((x) => x.label)).toEqual(["取り崩し2", "取り崩し1"]);
  });
  it("定率は対象資産だけを使い、毎月の売却直前の残高から月額を見直す", () => {
    const r = simulate(
      [
        asset("fund", { initialYen: "12000000" }),
        asset("other", { initialYen: "50000000" }),
      ],
      [rule({ kind: "rate", value: "4" })],
      { ...period, months: "2" },
    );
    expect(r.records.map((x) => x.target.toFixed(2))).toEqual([
      "40000.00",
      "39866.67",
    ]);
    expect(r.assets[1]!.balance.toNumber()).toBe(50000000);
  });
  it("定率の手取り指定は税相当分を追加で売る", () => {
    const r = simulate(
      [fund],
      [rule({ kind: "rate", unit: "net", value: "4" })],
    );
    expect(r.spent.toNumber()).toBe(5000);
    expect(r.sold.gt(r.spent)).toBe(true);
    expect(r.sold.minus(r.spent).eq(r.tax)).toBe(true);
  });
  it("定率の基準から現金最低額を外し、先行する定期指示の支出を反映", () => {
    const r = simulate(
      [{ ...cash, initialYen: "1300000", minimumYen: "1000000" }],
      [
        rule({
          kind: "monthly",
          value: "60000",
          sources: [{ assetId: "cash", weight: "100" }],
        }),
        rule({
          id: "rate",
          kind: "rate",
          value: "5",
          sources: [{ assetId: "cash", weight: "100" }],
        }),
      ],
    );
    expect(r.records[1]!.target.toNumber()).toBe(1000);
  });
  it("優先順は税引後の未達分だけを次の資産に回す", () => {
    const r = simulate(
      [cash, fund, { ...nisa, initialYen: "500000" }],
      [
        rule({
          value: "1500000",
          unit: "net",
          sources: [
            { assetId: "fund", weight: "" },
            { assetId: "nisa", weight: "" },
          ],
        }),
      ],
    );
    expect(r.records[0]!.lines.map((l) => l.net.toNumber())).toEqual([
      1398425, 101575,
    ]);
    expect(r.spent.toNumber()).toBe(1500000);
    expect(r.records[0]!.shortage.isZero()).toBe(true);
  });
  it("割合指定は手取りを配分し、ある資産の不足を他へ再配分しない", () => {
    const r = simulate(
      [{ ...nisa, initialYen: "40000" }, fund],
      [
        rule({
          value: "100000",
          unit: "net",
          allocation: "weighted",
          sources: [
            { assetId: "nisa", weight: "60" },
            { assetId: "fund", weight: "40" },
          ],
        }),
      ],
    );
    expect(r.records[0]!.lines.map((x) => x.net.toNumber())).toEqual([
      40000, 40000,
    ]);
    expect(r.records[0]!.shortage.toNumber()).toBe(20000);
    expect(r.sold.gt(r.spent)).toBe(true);
  });
  it("現金最低額を守り、補充は手取り逆算の内部移動として扱う", () => {
    const r = simulate([
      fund,
      {
        ...cash,
        initialYen: "20315",
        minimumYen: "300000",
        refillFrom: ["fund"],
      },
    ]);
    expect(
      [r.sold, r.tax, r.spent, r.assets[1]!.balance, r.principal].map((v) =>
        v.toNumber(),
      ),
    ).toEqual([300000, 20315, 0, 300000, 1020315]);
    expect(r.records[0]!.reserve).toBe(true);
    expect(r.records[0]!.shortage.isZero()).toBe(true);
  });
  it("現金の下限未達と支出の不足、翌月に新しく発生した要求を区別", () => {
    const r = simulate(
      [{ ...cash, initialYen: "5", minimumYen: "10" }],
      [
        rule({
          kind: "monthly",
          value: "20",
          sources: [{ assetId: "cash", weight: "100" }],
        }),
      ],
      { ...period, months: "2" },
    );
    expect(r.records.map((v) => [v.reserve, v.shortage.toNumber()])).toEqual([
      [false, 20],
      [true, 5],
      [false, 20],
      [true, 5],
    ]);
    expect(r.sold.isZero() && r.spent.isZero()).toBe(true);
  });
  it("終了月を含み、停止月を挟んで新月額で再開できる", () => {
    const r = simulate(
      [fund],
      [
        rule({ kind: "monthly", value: "50000", endMonth: "2039-01" }),
        rule({
          id: "resume",
          kind: "monthly",
          value: "25000",
          startMonth: "2039-03",
          endMonth: "2039-04",
        }),
      ],
      { ...period, months: "5" },
    );
    expect(r.rows.map((v) => v.sold.toNumber())).toEqual([
      50000, 50000, 75000, 100000, 100000,
    ]);
  });
  it.each([
    { value: "-1" },
    { kind: "rate", value: "NaN" },
    { value: "" },
    { startMonth: "2039-02" },
    { kind: "monthly", endMonth: "2038-12" },
    { sources: [] },
    { sources: [{ assetId: "deleted", weight: "100" }] },
    { destination: "fund" },
    {
      sources: [
        { assetId: "fund", weight: "50" },
        { assetId: "fund", weight: "50" },
      ],
    },
    {
      allocation: "weighted",
      sources: [{ assetId: "fund", weight: "99.999999" }],
    },
    { destination: "cash", sources: [{ assetId: "cash", weight: "100" }] },
  ] satisfies Partial<Withdrawal>[])(
    "不正な取り崩し入力は途中までの結果を返さない %#",
    (patch) => {
      expect(invalid([fund, cash], [rule(patch)]).message).toContain(
        "取り崩し1",
      );
    },
  );
  it("現金の非ゼロ利回り・自己補充と不正取得額を検出", () => {
    const r = invalid([
      { ...cash, annualPercent: "1", refillFrom: ["cash"] },
      { ...fund, initialCostYen: "-1" },
    ]);
    expect(r.errors.get("cash")).toMatchObject({
      annualPercent: expect.any(String),
      refillFrom: expect.any(String),
    });
    expect(r.errors.get("fund")?.initialCostYen).toBeTruthy();
  });
});

describe("年利変更と入金", () => {
  it.each(["start", "end"] as const)(
    "0%をまたぐ年利変更でも、残高と元本はそれぞれの手計算と一致する（月%s）",
    (timing) => {
      const r = simulate(
        [
          asset("fund", {
            initialYen: "1000000",
            annualPercent: "10",
            events: [
              { id: "1", kind: "rate", month: "2040-01", value: "0" },
              { id: "2", kind: "lumpSum", month: "2040-02", value: "200000" },
              { id: "3", kind: "rate", month: "2041-01", value: "-10" },
            ],
          }),
        ],
        [],
        { ...period, years: "3", months: "0", timing },
      );
      expect(r.rows[11]!.balance.toNumber()).toBe(1100000);
      expect(r.rows[23]!.balance.toNumber()).toBe(1300000);
      expect(r.balance.toNumber()).toBe(1170000);
      expect(r.principal.toNumber()).toBe(1200000);
      expect(r.basis.eq(r.principal)).toBe(true);
    },
  );
});
describe("NISAの購入額を残り枠に合わせる", () => {
  const grow = { autoLimitNisa: true, growthOverflow: true };
  it("使わない振り分け先を省き、購入した口座と取り崩しの設定先を残す", () => {
    const options = { ...grow, taxableOverflow: true };
    const regularOnly = calculatePortfolio(
      period,
      [{ ...regular, monthlyYen: "30000" }],
      options,
    );
    if (!regularOnly.ok) throw new Error(regularOnly.message);
    expect(regularOnly.assets.map((a) => a.id)).toEqual(["regular"]);
    const r = calculatePortfolio(
      period,
      [{ ...regular, monthlyYen: "1300000" }],
      {
        ...options,
        withdrawals: [
          rule({
            sources: [{ assetId: "nisa-overflow:regular", weight: "100" }],
          }),
        ],
      },
    );
    if (!r.ok) throw new Error(r.message);
    expect(r.assets.map((a) => a.balance.toNumber())).toEqual([
      1200000, 100000, 0,
    ]);
    expect(r.records[0]!.shortage.toNumber()).toBe(300000);
  });
  it("両枠を使い切った月の残りだけを課税口座で買い、年明けに優先順を戻す", () => {
    const r = calculatePortfolio(
      { ...period, startMonth: "2039-12", months: "2" },
      [
        {
          ...regular,
          monthlyYen: "4000000",
          events: [
            {
              id: "cut",
              kind: "contribution",
              month: "2040-01",
              value: "50000",
            },
          ],
        },
      ],
      { ...grow, taxableOverflow: true },
    );
    if (!r.ok) throw new Error(r.message);
    expect(
      r.assets.map((a) => a.rows.map((row) => row.contribution.toNumber())),
    ).toEqual([
      [1200000, 50000],
      [2400000, 0],
      [400000, 0],
    ]);
    expect(r.principal.toNumber()).toBe(4050000);
    expect(r.nisa[1]!.total.toNumber()).toBe(14350000);
    expect(r.nisaAdjustments[0]!.skipped.isZero()).toBe(true);
  });
  it("現金不足を除いた分だけを両枠と課税口座に振り分け、課税分の売却益だけに課税する", () => {
    const r = calculatePortfolio(
      { ...period, years: "1" },
      [
        { ...cash, initialYen: "4700000", minimumYen: "100000" },
        {
          ...regular,
          monthlyYen: "5000000",
          annualPercent: "10",
          fundingCashId: "cash",
          events: [{ id: "stop", kind: "pause", month: "2039-02", value: "" }],
        },
      ],
      {
        ...grow,
        taxableOverflow: true,
        withdrawals: [
          rule({
            startMonth: "2040-01",
            value: "1100000",
            sources: [{ assetId: "nisa-overflow:regular", weight: "100" }],
          }),
        ],
      },
    );
    if (!r.ok) throw new Error(r.message);
    expect(
      r.cashPurchases.map((p) => p.amount.toNumber()).sort((a, b) => a - b),
    ).toEqual([1000000, 1200000, 2400000]);
    expect(
      r.cashPurchases.find((p) => p.asset === "regular")!.shortage.toNumber(),
    ).toBe(400000);
    expect(r.principal.toNumber()).toBe(4700000);
    expect(r.assets[0]!.balance.toNumber()).toBe(100000);
    expect(r.tax.round().toNumber()).toBe(20315);
    expect(r.spent.round().toNumber()).toBe(1079685);
  });
  it("つみたて枠を優先し、超過月は成長枠を使い、翌年はつみたて枠に戻る", () => {
    const r = calculatePortfolio(
      { ...period, years: "1" },
      [{ ...regular, monthlyYen: "250000" }],
      grow,
    );
    if (!r.ok) throw new Error(r.message);
    expect(r.assets.map((a) => a.basis.toNumber())).toEqual([1450000, 1800000]);
    expect(r.nisaAdjustments[0]!.yearMonth).toBe("2039-05");
    expect(r.nisaAdjustments[0]!.growth.toNumber()).toBe(50000);
    expect(r.nisa[11]!.growthAnnual.toNumber()).toBe(600000);
    expect(r.nisa[12]!.growthAnnual.toNumber()).toBe(2400000);
    expect(r.nisa[12]!.total.toNumber()).toBe(14750000);
    expect(r.principal.toNumber()).toBe(3250000);
    expect(r.afterTax.eq(r.balance)).toBe(true);
  });
  it("一括購入で使った成長枠と現金の下限を守り、見送り分を引き落とさない", () => {
    const r = calculatePortfolio(
      period,
      [
        { ...cash, initialYen: "2000000", minimumYen: "100000" },
        { ...regular, monthlyYen: "2100000", fundingCashId: "cash" },
        {
          ...nisa,
          events: [
            {
              id: "buy",
              month: period.startMonth,
              kind: "lumpSum",
              value: "2100000",
            },
          ],
        },
      ],
      grow,
    );
    if (!r.ok) throw new Error(r.message);
    expect(r.assets.map((a) => a.balance.toNumber())).toEqual([
      500000, 1200000, 2100000, 300000,
    ]);
    expect(r.nisaAdjustments[0]!.skipped.toNumber()).toBe(400000);
    expect(
      r.cashPurchases.find((p) => p.asset === "regular")!.shortage.toNumber(),
    ).toBe(200000);
    expect(r.principal.toNumber()).toBe(4100000);
    expect(r.nisa[0]!.growthAnnual.isZero()).toBe(true);
  });
  it.each([
    ["11900000", "0", 100000],
    ["11000000", "5750000", 50000],
  ] as const)(
    "成長枠の保有分%s円とつみたて枠の保有分%s円を含む上限で止まる",
    (growth, held, additional) => {
      const r = calculatePortfolio(
        period,
        [
          { ...regular, initialYen: held, monthlyYen: "2000000" },
          { ...nisa, initialYen: growth },
        ],
        grow,
      );
      if (!r.ok) throw new Error(r.message);
      expect(r.nisaAdjustments[0]!.growth.toNumber()).toBe(additional);
      expect(r.nisaAdjustments[0]!.skipped.toNumber()).toBe(
        800000 - additional,
      );
      expect(r.contribution.toNumber()).toBe(1200000 + additional);
    },
  );
  const split = { autoLimitNisa: true, taxableOverflow: true };
  it("年をまたぐ積立では超過分だけを課税口座で購入し、翌年はNISAを優先する", () => {
    const r = calculatePortfolio(
      { ...period, startMonth: "2039-11", months: "3" },
      [{ ...regular, monthlyYen: "700000" }],
      split,
    );
    if (!r.ok) throw new Error(r.message);
    expect(r.assets[0]!.rows.map((x) => x.contribution.toNumber())).toEqual([
      700000, 500000, 700000,
    ]);
    expect(r.assets[1]!.rows.map((x) => x.contribution.toNumber())).toEqual([
      0, 200000, 0,
    ]);
    expect(r.principal.toNumber()).toBe(2100000);
    expect(r.nisaAdjustments[0]!.skipped.isZero()).toBe(true);
  });
  it("成長枠の一括超過分にも翌月からの年利変更を反映し、課税口座だけを売却できる", () => {
    const r = calculatePortfolio(
      { ...period, years: "1" },
      [
        {
          ...nisa,
          events: [
            { id: "a", kind: "lumpSum", month: "2039-01", value: "3400000" },
            { id: "b", kind: "rate", month: "2039-02", value: "10" },
          ],
        },
      ],
      {
        ...split,
        withdrawals: [
          rule({
            startMonth: "2040-01",
            value: "1100000",
            sources: [{ assetId: "nisa-overflow:nisa", weight: "100" }],
          }),
        ],
      },
    );
    if (!r.ok) throw new Error(r.message);
    expect(r.assets[0]!.balance.round().toNumber()).toBe(2640000);
    expect(r.assets[1]!.basis.round().toNumber()).toBe(0);
    expect(r.sold.round().toNumber()).toBe(1100000);
    expect(r.tax.round().toNumber()).toBe(20315);
    expect(r.spent.round().toNumber()).toBe(1079685);
    expect(r.gainAfterSale.round().toNumber()).toBe(319685);
  });
  it("現金の下限を残し、NISAと超過分を一度だけ引き落とす", () => {
    const r = calculatePortfolio(
      period,
      [
        { ...cash, initialYen: "1600000", minimumYen: "100000" },
        { ...regular, monthlyYen: "2000000", fundingCashId: cash.id },
        asset("other", { monthlyYen: "10000", fundingCashId: cash.id }),
      ],
      split,
    );
    if (!r.ok) throw new Error(r.message);
    expect(r.assets.map((a) => a.balance.toNumber())).toEqual([
      100000, 1200000, 0, 300000,
    ]);
    expect(r.balance.eq(r.principal)).toBe(true);
    expect(r.cashPurchases.reduce((s, p) => s + p.shortage.toNumber(), 0)).toBe(
      510000,
    );
  });
  function capped(
    assets: Asset[],
    settings = period,
    withdrawals: Withdrawal[] = [],
    nisaOpening?: NisaOpening,
  ) {
    const r = calculatePortfolio(settings, assets, {
      autoLimitNisa: true,
      withdrawals,
      nisaOpening,
    });
    if (!r.ok) throw new Error(r.message);
    return r;
  }
  it.each([regular, nisa])(
    "年間枠に達したらその年だけ停止し、翌年は元の月額で購入する（$id）",
    (a) => {
      const max = a === regular ? 1200000 : 2400000;
      const monthly = max / 2 + 100;
      const r = capped([{ ...a, monthlyYen: String(monthly) }], {
        ...period,
        startMonth: "2039-10",
        months: "4",
      });
      expect(r.rows.map((m) => m.contribution.toNumber())).toEqual([
        monthly,
        max - monthly,
        0,
        monthly,
      ]);
      expect(r.nisaAdjustments.map((m) => m.skipped.toNumber())).toEqual([
        200,
        monthly,
      ]);
      expect(r.principal.toNumber()).toBe(max + monthly);
      expect(r.balance.eq(r.principal)).toBe(true);
      expect(r.basis.eq(r.principal)).toBe(true);
    },
  );
  it("全体の残枠はID順ではなく一括、積立の順、同種は登録順で分ける", () => {
    const r = capped([
      { ...regular, id: "z", initialYen: "6000000", monthlyYen: "500" },
      { ...regular, id: "a", monthlyYen: "400" },
      {
        ...nisa,
        initialYen: "11999000",
        events: [
          { id: "e", kind: "lumpSum", month: period.startMonth, value: "700" },
        ],
      },
    ]);
    expect(r.assets.map((a) => a.rows[0]!.contribution.toNumber())).toEqual([
      300, 0, 0,
    ]);
    expect(r.lumpSum.toNumber()).toBe(700);
    expect(r.balance.toNumber()).toBe(18000000);
    expect(r.nisa[0]!.total.isZero()).toBe(true);
    expect(r.nisaAdjustments.map((m) => m.skipped.toNumber())).toEqual([
      200, 400,
    ]);
  });
  it.each(["start", "end"] as const)(
    "現金は買った分だけ減り、残りは次の資産に使える（月%s）",
    (timing) => {
      const r = capped(
        [
          { ...cash, initialYen: "5000", minimumYen: "1000" },
          {
            ...nisa,
            initialYen: "11998000",
            monthlyYen: "6000",
            fundingCashId: "cash",
          },
          asset("other", { monthlyYen: "3000", fundingCashId: "cash" }),
        ],
        { ...period, timing },
      );
      expect(
        r.cashPurchases.map((p) => [
          p.amount.toNumber(),
          p.shortage.toNumber(),
        ]),
      ).toEqual([
        [2000, 2000],
        [2000, 1000],
      ]);
      expect(r.nisaAdjustments[0]!.skipped.toNumber()).toBe(2000);
      expect(r.assets.map((a) => a.balance.toNumber())).toEqual([
        1000, 12000000, 2000,
      ]);
      expect(r.balance.toNumber()).toBe(12003000);
      expect(r.gain.isZero()).toBe(true);
    },
  );
  it("成長枠を売却しても年内は満額のまま。年明けに売却分の取得額だけ使える", () => {
    const r = capped(
      [
        {
          ...nisa,
          initialYen: "18000000",
          initialCostYen: "12000000",
          monthlyYen: "300000",
        },
      ],
      { ...period, startMonth: "2039-11", months: "3" },
      [
        rule({
          startMonth: "2039-11",
          sources: [{ assetId: "nisa", weight: "100" }],
        }),
      ],
    );
    expect(r.rows.map((m) => m.contribution.toNumber())).toEqual([
      0, 0, 200000,
    ]);
    expect(r.basis.toNumber()).toBe(12000000);
    expect(r.tax.isZero()).toBe(true);
    expect(r.balance.toNumber()).toBe(17900000);
  });
  it("既存の年内購入と計画外保有を引き、停止・再開や年利の変更は保持する", () => {
    const r = capped(
      [
        {
          ...regular,
          monthlyYen: "30000",
          events: [
            { id: "1", kind: "pause", month: "2039-12", value: "" },
            { id: "2", kind: "resume", month: "2040-01", value: "20000" },
            { id: "3", kind: "rate", month: "2040-01", value: "-10" },
          ],
        },
      ],
      { ...period, startMonth: "2039-11", months: "3" },
      [],
      { regular: { bought: "1199999", outside: "1199999" } },
    );
    expect(r.rows.map((m) => m.contribution.toNumber())).toEqual([1, 0, 20000]);
    expect(r.nisaAdjustments).toHaveLength(1);
    expect(r.nisa.at(-1)!.total.toNumber()).toBe(16780000);
    expect(r.balance.lt(20001)).toBe(true);
  });
  it("開始時点の枠超過やつみたて枠の一括購入は自動変更しない", () => {
    expect(() => capped([{ ...nisa, initialYen: "12000001" }])).toThrow(
      /保有限度額/,
    );
    const bad = calculatePortfolio(
      period,
      [
        {
          ...regular,
          events: [
            { id: "e", kind: "lumpSum", month: period.startMonth, value: "1" },
          ],
        },
      ],
      { autoLimitNisa: true },
    );
    expect(bad.ok).toBe(false);
  });
});

describe("1人分の成人NISA枠", () => {
  it.each([
    [regular, "1200000"],
    [nisa, "2400000"],
  ] as const)("年間上限ちょうどまで購入でき、1円超過を拒否 %#", (a, limit) => {
    const r = simulate([{ ...a, monthlyYen: limit }]);
    expect(
      r.nisa[0]![a === regular ? "regularAnnual" : "growthAnnual"].isZero(),
    ).toBe(true);
    expect(
      invalid([
        { ...a, monthlyYen: limit },
        { ...a, id: "extra", monthlyYen: "1" },
      ]).message,
    ).toMatch(/2039-01.*年間投資枠を1円/);
  });
  it("値上がりしたNISAの一部売却は、翌年に売却分の簿価だけ再利用できる", () => {
    const p = { ...period, startMonth: "2039-12", months: "2" };
    const r = simulate(
      [
        {
          ...nisa,
          initialYen: "18000000",
          initialCostYen: "12000000",
          events: [
            { id: "jan", kind: "lumpSum", month: "2040-01", value: "200000" },
          ],
        },
      ],
      [
        rule({
          startMonth: "2039-12",
          sources: [{ assetId: "nisa", weight: "100" }],
        }),
      ],
      p,
    );
    expect(r.records[0]!.lines[0]!.soldBasis.toNumber()).toBe(200000);
    expect(
      r.nisa.map((m) => [m.growth.toNumber(), m.growthAnnual.toNumber()]),
    ).toEqual([
      [0, 2400000],
      [0, 2200000],
    ]);
  });
  it("当年の売却で成長の保有限度額は空かない", () => {
    const r = invalid(
      [
        {
          ...nisa,
          initialYen: "12000000",
          events: [
            { id: "buy", kind: "lumpSum", value: "1", month: "2039-02" },
          ],
        },
      ],
      [rule({ sources: [{ assetId: "nisa", weight: "100" }] })],
      { ...period, months: "2" },
    );
    expect(r.message).toMatch(/2039-02.*保有限度額を1円/);
  });
  it("年間枠は翌年にリセットし、未使用分を加算しない", () => {
    const r = simulate([{ ...regular, monthlyYen: "100000" }], [], {
      ...period,
      startMonth: "2039-12",
      months: "2",
    });
    expect(r.nisa.map((n) => n.regularAnnual.toNumber())).toEqual([
      1100000, 1100000,
    ]);
    expect(r.nisa[1]!.growthAnnual.toNumber()).toBe(2400000);
  });
  it("年途中の購入済額・売却簿価・計画外簿価は重複せず、年越しでは保有分のみ引き継ぐ", () => {
    const r = simulate(
      [{ ...nisa, initialYen: "2000000", initialCostYen: "1000000" }],
      [],
      { ...period, startMonth: "2039-12", months: "2" },
      { growth: { bought: "800000", sold: "400000", outside: "600000" } },
    );
    expect(
      r.nisa.map((m) => [m.growthAnnual.toNumber(), m.growth.toNumber()]),
    ).toEqual([
      [1600000, 10000000],
      [2400000, 10400000],
    ]);
    expect(r.balance.toNumber()).toBe(2000000);
  });
  it("両区分の保有簿価を合算し、生涯の総枠でも検証する", () => {
    expect(
      invalid([
        { ...regular, initialYen: "6000000", monthlyYen: "1" },
        { ...nisa, initialYen: "12000000" },
      ]).message,
    ).toMatch(/全体の保有限度額を1円/);
  });
  it("つみたて枠の定期積立を許可し、一括購入を該当の予定で止める", () => {
    const r = invalid([
      {
        ...regular,
        events: [
          { id: "e", kind: "lumpSum", month: period.startMonth, value: "100" },
        ],
      },
    ]);
    expect(r.errors.get(regular.id)?.events?.[0]?.kind).toContain("定期積立");
  });
  it("年初の持ち越しと開始年の利用状況が制度上矛盾したら知らせる", () => {
    expect(
      invalid([nisa], [], period, { growth: { sold: "1" } }).message,
    ).toContain("1月");
    expect(
      invalid(
        [nisa],
        [],
        { ...period, startMonth: "2039-05" },
        { growth: { bought: "1" } },
      ).message,
    ).toContain("年内購入額");
    expect(
      invalid([{ ...nisa, initialYen: "1" }], [], {
        ...period,
        startMonth: "2024-01",
      }).message,
    ).toContain("2024年");
    expect(
      invalid([nisa], [], { ...period, startMonth: "2023-12" }).shared
        .startMonth,
    ).toBeTruthy();
  });
});

describe("複数条件を組み合わせた収支の検算", () => {
  it("10年間の全月で取得額・含み益・実現損益と資金の出入りを照合する", () => {
    const r = simulate(
      [
        {
          ...fund,
          monthlyYen: "2000",
          annualPercent: "5",
          events: [{ id: "rate", month: "2044-01", kind: "rate", value: "-8" }],
        },
        {
          ...nisa,
          initialYen: "250000",
          monthlyYen: "2000",
          annualPercent: "2.5",
          fundingCashId: "cash",
        },
        {
          ...cash,
          initialYen: "60000",
          monthlyYen: "1000",
          minimumYen: "50000",
          refillFrom: ["fund"],
        },
      ],
      [
        rule({
          kind: "rate",
          value: "4",
          unit: "net",
          allocation: "weighted",
          sources: [
            { assetId: "fund", weight: "66.666667" },
            { assetId: "nisa", weight: "33.333333" },
          ],
        }),
        rule({
          id: "internal",
          kind: "monthly",
          value: "7000",
          destination: "cash",
          startMonth: "2042-03",
          endMonth: "2043-04",
        }),
        rule({
          id: "expense",
          kind: "monthly",
          value: "4000",
          sources: [
            { assetId: "cash", weight: "" },
            { assetId: "fund", weight: "" },
          ],
        }),
      ],
      { ...period, years: "10", months: "0" },
    );
    for (const row of r.rows) {
      // 左辺は含み益と実現損益、右辺は外部資金を基準にした経済的な損益。
      const byBasis = row.balance.minus(row.basis).plus(row.realized);
      const byFlows = row.balance
        .plus(row.spent)
        .plus(row.tax)
        .minus(row.principal);
      expect(byFlows.minus(byBasis).abs().lt("1e-17")).toBe(true);
      expect(row.principal.toNumber()).toBe(1310000 + 3000 * row.month);
      expect(row.afterTax.lte(row.balance)).toBe(true);
    }
    for (const record of r.records)
      for (const lot of record.lines) {
        expect(lot.net.plus(lot.tax).minus(lot.gross).abs().lt("1e-18")).toBe(
          true,
        );
        expect(lot.tax.gte(0) && lot.net.gte(0)).toBe(true);
      }
  });
  it("試算上限を同じ月の取り崩しも反映した月末残高で判定する", () => {
    const r = simulate(
      [
        asset("fund", {
          initialYen: "1000000000000",
          annualPercent: "9999999999999900",
        }),
      ],
      [rule({ kind: "rate", startMonth: "2039-06", value: "1200" })],
      { ...period, months: "6" },
    );
    expect(r.balance.isZero()).toBe(true);
    expect(r.sold.gt("1e18")).toBe(true);
  });
});
