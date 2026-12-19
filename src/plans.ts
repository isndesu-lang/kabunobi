import {
  accounts,
  assetKinds,
  isCash,
  type Asset,
  type Period,
} from "./engine/portfolio";
import { readYearMonth, toYearMonth } from "./engine/planInputs";
import { policyVersion } from "./engine/taxPolicy";
import type { Goal } from "./engine/results";
import type { NisaOpening } from "./engine/nisa";
import type { Withdrawal } from "./engine/withdrawals";

export interface Plan {
  id: string;
  name: string;
  policyVersion: string;
  period: Period;
  assets: Asset[];
  withdrawals: Withdrawal[];
  nisaOpening: NisaOpening;
  // 旧版の保存データでは未指定。従来どおり超過時に確認する。
  autoLimitNisa?: boolean;
  taxableOverflow?: boolean;
  growthOverflow?: boolean;
  regularOverflow?: boolean;
  displayOrder?: string[];
  inflation?: string;
  goal: Goal;
}
export interface Library {
  format: "asset-plan-simulator";
  version: 1;
  activeId: string;
  plans: Plan[];
}
export const libraryKey = "jp.asset-plan-simulator.library.v1";
export const importSizeLimit = 16 * 1024 * 1024;
// 投資の想定年利と預金の税引後年利は別々に保持する。現金の年利は常に0。
export function changeAccount(
  asset: Asset,
  account: Asset["account"],
): Partial<Asset> {
  const investmentPercent = isCash(asset.account)
    ? asset.investmentPercent
    : asset.annualPercent;
  const depositPercent =
    asset.account === "預金" ? asset.annualPercent : asset.depositPercent;
  return {
    account,
    annualPercent:
      account === "現金"
        ? "0"
        : account === "預金"
          ? (depositPercent ?? "0")
          : (investmentPercent ?? "0"),
    investmentPercent: isCash(account) ? investmentPercent : undefined,
    depositPercent: account === "預金" ? undefined : depositPercent,
    ...(account === "その他"
      ? { category: "その他", taxPercent: asset.taxPercent ?? "" }
      : asset.account === "その他"
        ? { category: undefined }
        : {}),
  };
}

export function newAsset(number: number): Asset {
  return {
    id: crypto.randomUUID(),
    name: "資産" + number,
    account: "課税口座",
    initialYen: "0",
    monthlyYen: "0",
    annualPercent: "0.0",
    events: [],
  };
}
export function newPlan(name = "運用計画"): Plan {
  const now = new Date();
  return {
    id: crypto.randomUUID(),
    name,
    policyVersion,
    period: {
      years: "1",
      months: "0",
      timing: "end",
      startMonth: toYearMonth(now.getFullYear() * 12 + now.getMonth()),
    },
    assets: [newAsset(1)],
    withdrawals: [],
    nisaOpening: {},
    autoLimitNisa: true,
    goal: { yen: "", basis: "afterTax" },
  };
}
export function newLibrary(plan = newPlan()): Library {
  return {
    format: "asset-plan-simulator",
    version: 1,
    activeId: plan.id,
    plans: [plan],
  };
}
export function appendPlans(current: Library, plans: Plan[]): Library {
  return {
    ...current,
    plans: [...current.plans, ...plans],
    activeId: plans[0]?.id ?? current.activeId,
  };
}
export function copyPlan(p: Plan, name = p.name + " のコピー"): Plan {
  return { ...structuredClone(p), id: crypto.randomUUID(), name };
}
// 旧版の複数プランを残し、復元の対象は編集中の1件だけにする。
export function replaceWorkingPlan(library: Library, source: Plan): Library {
  const replacement = copyPlan(source, source.name);
  return {
    ...library,
    activeId: replacement.id,
    plans: library.plans.map((p) =>
      p.id === library.activeId ? replacement : p,
    ),
  };
}

type Obj = Record<string, unknown>;
const object = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (o: Obj, keys: string[]) =>
  keys.every((k) => typeof o[k] === "string");
const optionalStrings = (o: Obj, keys: string[]) =>
  keys.every((k) => o[k] === undefined || typeof o[k] === "string");
function choice(value: unknown, choices: readonly string[]) {
  return typeof value === "string" && choices.includes(value);
}
function uniqueIds(items: unknown[]) {
  const ids = new Set<string>();
  return items.every((o) => {
    if (!object(o) || typeof o.id !== "string" || !o.id || ids.has(o.id))
      return false;
    ids.add(o.id);
    return true;
  });
}
function validAsset(a: unknown) {
  return (
    object(a) &&
    strings(a, ["id", "name", "initialYen", "monthlyYen", "annualPercent"]) &&
    choice(a.account, accounts) &&
    (a.category === undefined || choice(a.category, assetKinds)) &&
    (a.customCategory === undefined ||
      (typeof a.customCategory === "string" &&
        a.customCategory.length <= 24)) &&
    (a.overflow === undefined ||
      choice(a.overflow, [
        "strict",
        "skip",
        "taxable",
        "growth",
        "growth-taxable",
        "regular",
        "regular-taxable",
      ])) &&
    optionalStrings(a, [
      "initialCostYen",
      "minimumYen",
      "fundingCashId",
      "taxPercent",
      "investmentPercent",
      "depositPercent",
    ]) &&
    (a.refillFrom === undefined ||
      (Array.isArray(a.refillFrom) &&
        a.refillFrom.every((id) => typeof id === "string"))) &&
    Array.isArray(a.events) &&
    uniqueIds(a.events) &&
    a.events.every(
      (e) =>
        object(e) &&
        strings(e, ["month", "value"]) &&
        (e.growthPurchase === undefined ||
          (e.kind === "lumpSum" && typeof e.growthPurchase === "boolean")) &&
        (e.endMonth === undefined ||
          (e.kind === "pause" && typeof e.endMonth === "string")) &&
        choice(e.kind, [
          "rate",
          "contribution",
          "pause",
          "resume",
          "lumpSum",
          "bonus",
          "taxableLumpSum",
          "minimum",
        ]),
    )
  );
}
function validRule(r: unknown) {
  return (
    object(r) &&
    strings(r, ["id", "startMonth", "endMonth", "value", "destination"]) &&
    optionalStrings(r, ["savedEndMonth"]) &&
    choice(r.kind, ["once", "monthly", "rate"]) &&
    (r.afterPeriod === undefined ||
      (typeof r.afterPeriod === "boolean" &&
        (!r.afterPeriod || (r.kind !== "once" && r.endMonth === "")))) &&
    choice(r.unit, ["gross", "net"]) &&
    choice(r.allocation, ["priority", "weighted"]) &&
    Array.isArray(r.sources) &&
    r.sources.every((s) => object(s) && strings(s, ["assetId", "weight"]))
  );
}
function validOpening(o: unknown) {
  return (
    object(o) &&
    Object.entries(o).every(
      ([k, v]) =>
        ["regular", "growth"].includes(k) &&
        object(v) &&
        Object.entries(v).every(
          ([field, n]) =>
            ["bought", "sold", "outside"].includes(field) &&
            typeof n === "string",
        ),
    )
  );
}
function validPlan(p: unknown): p is Plan {
  return (
    object(p) &&
    strings(p, ["id", "name", "policyVersion"]) &&
    object(p.period) &&
    strings(p.period, ["years", "months", "startMonth"]) &&
    choice(p.period.timing, ["start", "end"]) &&
    object(p.goal) &&
    typeof p.goal.yen === "string" &&
    (p.goal.month === undefined ||
      (typeof p.goal.month === "string" &&
        readYearMonth(p.goal.month) !== null)) &&
    choice(p.goal.basis, ["afterTax", "balance"]) &&
    Array.isArray(p.assets) &&
    p.assets.length > 0 &&
    uniqueIds(p.assets) &&
    p.assets.every(validAsset) &&
    Array.isArray(p.withdrawals) &&
    uniqueIds(p.withdrawals) &&
    p.withdrawals.every(validRule) &&
    validOpening(p.nisaOpening) &&
    (p.autoLimitNisa === undefined || typeof p.autoLimitNisa === "boolean") &&
    (p.taxableOverflow === undefined ||
      typeof p.taxableOverflow === "boolean") &&
    (p.growthOverflow === undefined || typeof p.growthOverflow === "boolean") &&
    (p.regularOverflow === undefined ||
      typeof p.regularOverflow === "boolean") &&
    !(p.regularOverflow && p.growthOverflow) &&
    optionalStrings(p, ["inflation"]) &&
    (p.displayOrder === undefined ||
      (Array.isArray(p.displayOrder) &&
        p.displayOrder.every((id) => typeof id === "string") &&
        new Set(p.displayOrder).size === p.displayOrder.length))
  );
}
export function decodeLibrary(raw: string): Library {
  const data: unknown = JSON.parse(raw);
  if (!object(data) || data.format !== "asset-plan-simulator")
    throw new Error("このシミュレーターの計画ファイルを選んでください。");
  if (data.version !== 1) throw new Error("この保存形式の版は未対応です。");
  if (
    !Array.isArray(data.plans) ||
    !data.plans.length ||
    !uniqueIds(data.plans) ||
    !data.plans.every(validPlan)
  )
    throw new Error("計画の項目・識別番号・値の型を確認してください。");
  if (data.plans.some((p) => p.policyVersion !== policyVersion))
    throw new Error(
      "税制の版が異なる計画が含まれています。元のデータを保管してください。",
    );
  if (
    typeof data.activeId !== "string" ||
    !data.plans.some((p) => p.id === data.activeId)
  )
    throw new Error("選択中の計画を特定できません。");
  return {
    format: "asset-plan-simulator",
    version: 1,
    activeId: data.activeId,
    plans: data.plans,
  };
}
export class StorageConflict extends Error {}
/** 呼び出し側のオリジン単位の排他ロック内で、読んだ版と照合して書く。 */
export function writeLibrary(
  storage: Pick<Storage, "getItem" | "setItem">,
  expected: string | null,
  library: Library,
) {
  if (storage.getItem(libraryKey) !== expected)
    throw new StorageConflict("別のタブで保存内容が変わりました。");
  const raw = JSON.stringify(library);
  storage.setItem(libraryKey, raw);
  return raw;
}
