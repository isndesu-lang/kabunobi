import { describe, expect, it } from "vitest";
import { calculatePortfolio, type Period } from "./engine/portfolio";
import { goalStatus } from "./engine/results";
import {
  appendPlans,
  copyPlan,
  decodeLibrary,
  replaceWorkingPlan,
  libraryKey,
  newLibrary,
  newPlan,
  StorageConflict,
  writeLibrary,
} from "./plans";

function projection(
  startMonth = "2038-12",
  months = "2",
  changes: Partial<ReturnType<typeof newPlan>["assets"][number]> = {},
) {
  const asset = {
    ...newPlan().assets[0]!,
    initialYen: "1500000",
    initialCostYen: "1000000",
    monthlyYen: "5000",
    annualPercent: "0",
    ...changes,
  };
  const period: Period = { startMonth, years: "0", months, timing: "end" };
  const r = calculatePortfolio(period, [asset]);
  if (!r.ok) throw new Error(r.message);
  return r;
}
describe("計画の初期値と保存", () => {
  it("NISAの自動調整は新規でオン、旧版は未指定のまま読み、文字列の真偽値は拒否する", () => {
    const lib = newLibrary();
    const plan = lib.plans[0]!;
    expect(plan.autoLimitNisa).toBe(true);
    plan.autoLimitNisa = false;
    expect(decodeLibrary(JSON.stringify(lib)).plans[0]!.autoLimitNisa).toBe(
      false,
    );
    delete plan.autoLimitNisa;
    expect(
      decodeLibrary(JSON.stringify(lib)).plans[0]!.autoLimitNisa,
    ).toBeUndefined();
    Object.assign(plan, { autoLimitNisa: "false" });
    expect(() => decodeLibrary(JSON.stringify(lib))).toThrow(/値の型/);
  });
  it("開始月は端末の今月、初期値は1年・0円・0.0%になる", () => {
    const now = new Date();
    const plan = newPlan();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    expect(plan.period).toMatchObject({
      startMonth: now.getFullYear() + "-" + month,
      years: "1",
      months: "0",
    });
    expect(plan.assets[0]).toMatchObject({
      initialYen: "0",
      monthlyYen: "0",
      annualPercent: "0.0",
    });
  });

  it("金額を消した途中で保存しても0円で試算でき、別指定の購入額の空欄は拒否する", () => {
    const plan = newPlan();
    Object.assign(plan.assets[0]!, {
      initialYen: "",
      monthlyYen: "",
      annualPercent: "8.123456",
    });
    const saved = decodeLibrary(JSON.stringify(newLibrary(plan))).plans[0]!;
    expect(saved.assets[0]!.annualPercent).toBe("8.123456");
    const result = calculatePortfolio(saved.period, saved.assets);
    if (!result.ok) throw new Error(result.message);
    expect(result.balance.isZero()).toBe(true);
    expect(result.principal.isZero()).toBe(true);
    saved.assets[0]!.initialCostYen = "";
    const invalid = calculatePortfolio(saved.period, saved.assets);
    if (invalid.ok) throw new Error("購入時の金額が未入力");
    expect(invalid.errors.get(saved.assets[0]!.id)?.initialCostYen).toBe(
      "金額が未入力です。",
    );
  });
});

describe("目標到達", () => {
  it("開始時の含み益を考慮し、税引前と全売却後の目標を区別", () => {
    const r = projection();
    expect(goalStatus(r, { yen: "1500000", basis: "balance" })).toContain(
      "運用開始時",
    );
    expect(goalStatus(r, { yen: "1500000", basis: "afterTax" })).toBe(
      "期間内は未到達",
    );
    expect(goalStatus(r, { yen: "1408425", basis: "afterTax" })).toBe(
      "2039-01（2か月目）",
    );
    expect(goalStatus(r, { yen: "1398425", basis: "afterTax" })).toContain(
      "運用開始時",
    );
  });
  it("表示の四捨五入で早く到達しない", () => {
    const r = projection("2039-01", "1", {
      initialYen: "50",
      initialCostYen: "50",
      monthlyYen: "0",
      annualPercent: "12",
    });
    expect(r.balance.toFixed(0)).toBe("50");
    expect(goalStatus(r, { yen: "51", basis: "balance" })).toBe(
      "期間内は未到達",
    );
    const boundary = projection("2039-01", "6", {
      initialYen: "50",
      initialCostYen: "50",
      monthlyYen: "0",
      annualPercent: "2.01",
    });
    expect(boundary.balance.toFixed(0)).toBe("51");
    expect(goalStatus(boundary, { yen: "51", basis: "balance" })).toBe(
      "期間内は未到達",
    );
  });
  it("目標は任意で、不正な入力を算入しない", () => {
    const r = projection();
    expect(goalStatus(r, { yen: "", basis: "balance" })).toBe("");
    expect(goalStatus(r, { yen: "0", basis: "balance" })).toContain("1円以上");
    expect(goalStatus(r, { yen: "-1", basis: "balance" })).toContain(
      "マイナス",
    );
    expect(goalStatus(r, { yen: "1e10", basis: "balance" })).toContain("整数");
  });
});

describe("計画の保存・復元", () => {
  it("制度版、途中入力、規則の順序、現金への参照もJSON往復で保持", () => {
    const p = newPlan();
    const a = p.assets[0]!;
    const dest = {
      ...a,
      id: "cash",
      account: "現金" as const,
      initialCostYen: "",
      refillFrom: [a.id],
    };
    p.assets.push(dest);
    p.assets[0] = {
      ...a,
      annualPercent: "",
      events: [{ id: "e1", month: "2039-01", kind: "pause", value: "" }],
    };
    p.withdrawals = [
      {
        id: "r1",
        kind: "once",
        value: "300000",
        startMonth: p.period.startMonth,
        endMonth: "",
        allocation: "priority",
        sources: [{ assetId: a.id, weight: "100" }],
        unit: "net",
        destination: dest.id,
      },
    ];
    p.nisaOpening = { growth: { bought: "200", sold: "20", outside: "500" } };
    p.name = '<試算> & "比較"';
    const lib = newLibrary(p);
    expect(decodeLibrary(JSON.stringify(lib))).toEqual(lib);
  });
  it("以前の資産入力の任意項目が欠けても既定値で復元", () => {
    const p = newPlan();
    p.assets[0]!.account = "指定なし";
    const loaded = decodeLibrary(JSON.stringify(newLibrary(p))).plans[0]!;
    expect(calculatePortfolio(loaded.period, loaded.assets, loaded).ok).toBe(
      true,
    );
  });
  it("復元してもプランを増やさず、復元元の入力を書き換えない", () => {
    const lib = newLibrary(),
      file = newPlan("復元元");
    const result = replaceWorkingPlan(lib, file);
    expect(result.plans).toHaveLength(1);
    expect(result.activeId).toBe(result.plans[0]!.id);
    expect(result.activeId).not.toBe(lib.activeId);
    result.plans[0]!.assets[0]!.name = "変更";
    expect(file.assets[0]!.name).toBe("資産1");
  });
  it("旧版の非選択プランを保持したまま使用中の入力だけを復元する", () => {
    const lib = newLibrary();
    const two = appendPlans(lib, [copyPlan(lib.plans[0]!)]);
    const restored = replaceWorkingPlan(two, newPlan("復元"));
    expect(restored.plans).toHaveLength(2);
    expect(restored.plans[0]).toBe(lib.plans[0]);
    expect(restored.plans[1]!.name).toBe("復元");
    expect(decodeLibrary(JSON.stringify(restored))).toEqual(restored);
  });
  it.each([
    "unknownVersion",
    "policy",
    "duplicate",
    "malformedAsset",
    "malformedSource",
    "badNisa",
    "selection",
    "type",
    "unknownEvent",
  ])("不明・不正な保存データを一括拒否 %s", (kind) => {
    const lib = newLibrary(),
      p = lib.plans[0]!,
      a = p.assets[0]!;
    const raw = JSON.parse(JSON.stringify(lib));
    switch (kind) {
      case "unknownVersion":
        raw.version = 99;
        break;
      case "policy":
        raw.plans[0].policyVersion = "未来";
        break;
      case "duplicate":
        raw.plans.push(p);
        break;
      case "malformedAsset":
        raw.plans[0].assets.push(a);
        break;
      case "malformedSource":
        raw.plans[0].withdrawals = [{ id: "r", sources: null }];
        break;
      case "badNisa":
        raw.plans[0].nisaOpening = { growth: { bought: 4 } };
        break;
      case "selection":
        raw.activeId = "unknown";
        break;
      case "type":
        raw.plans[0].assets[0].monthlyYen = 100;
        break;
      default:
        raw.plans[0].assets[0].events = [
          { id: "e", kind: "unknown", month: "2039-01", value: "1" },
        ];
    }
    expect(() => decodeLibrary(JSON.stringify(raw))).toThrow();
    expect(lib.plans).toHaveLength(1);
  });
  it("競合した版・容量超過で元の保存値を失わない", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
    };
    const original = writeLibrary(storage, null, newLibrary());
    expect(() => writeLibrary(storage, null, newLibrary())).toThrow(
      StorageConflict,
    );
    expect(data.get(libraryKey)).toBe(original);
    const full = {
      ...storage,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    };
    expect(() => writeLibrary(full, original, newLibrary())).toThrow();
    expect(data.get(libraryKey)).toBe(original);
  });
});
