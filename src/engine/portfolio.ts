import type { Decimal } from "decimal.js";
import {
  InvestmentBalance,
  maxBalance,
  prepareBasicPlan,
  type BasicPlanInput,
  type BasicPlanErrors,
  type MonthlyRow,
} from "./basicPlan";
import { Amount, zero } from "./monthly";
import { NisaLedger, nisaBucket, type NisaOpening } from "./nisa";
import type { PlanEvent } from "./planEvents";
import {
  moneyError,
  readPeriod,
  readRate,
  readBaseYen,
  readYen,
  toYearMonth,
} from "./planInputs";
import { liquidationTax, policyStartYear, saleTaxRate } from "./taxPolicy";
import {
  prepareWithdrawals,
  refillCash,
  runWithdrawals,
  type SaleAccount,
  type Withdrawal,
  type WithdrawalRecord,
} from "./withdrawals";

export type Period = Pick<BasicPlanInput, "years" | "months" | "timing"> & {
  startMonth: string;
};
export const accounts = [
  "課税口座",
  "NISAつみたて投資枠",
  "NISA成長投資枠",
  "現金",
  "指定なし",
] as const;
export type Asset = Pick<
  BasicPlanInput,
  "initialYen" | "monthlyYen" | "annualPercent"
> & {
  id: string;
  name: string;
  account: (typeof accounts)[number];
  events: readonly PlanEvent[];
  initialCostYen?: string;
  minimumYen?: string;
  refillFrom?: readonly string[];
  fundingCashId?: string;
  overflow?: OverflowMode;
};
export type AssetErrors = Omit<BasicPlanErrors, "duration" | "startMonth"> & {
  name?: string;
  initialCostYen?: string;
  minimumYen?: string;
  refillFrom?: string;
  account?: string;
  fundingCashId?: string;
};
export function isTaxable(account: Asset["account"]) {
  return account !== "現金" && !nisaBucket(account);
}

interface NisaOptions {
  autoLimitNisa?: boolean;
  taxableOverflow?: boolean;
  growthOverflow?: boolean;
  regularOverflow?: boolean;
}

export function overflowMode(options: NisaOptions) {
  if (!options.autoLimitNisa) return "strict";
  if (options.regularOverflow)
    return options.taxableOverflow ? "regular-taxable" : "regular";
  if (options.growthOverflow)
    return options.taxableOverflow ? "growth-taxable" : "growth";
  return options.taxableOverflow ? "taxable" : "skip";
}

export type OverflowMode = ReturnType<typeof overflowMode>;

// 旧版の全体設定は個別設定のない資産にだけ適用する。
export function assetOverflow(a: Asset, fallback: OverflowMode): OverflowMode {
  const mode = a.overflow ?? fallback;
  const bucket = nisaBucket(a.account);
  if (
    (bucket === "growth" && mode.startsWith("growth")) ||
    (bucket === "regular" && mode.startsWith("regular"))
  ) {
    return mode.endsWith("-taxable") ? "taxable" : "skip";
  }
  return mode;
}
type Destination = "regular" | "growth" | "taxable";
function destinations(
  mode: OverflowMode,
  bucket: ReturnType<typeof nisaBucket>,
): Destination[] {
  if (!bucket) return [];
  const targets: Destination[] = [];
  if (bucket === "regular" && (mode === "growth" || mode === "growth-taxable"))
    targets.push("growth");
  if (bucket === "growth" && (mode === "regular" || mode === "regular-taxable"))
    targets.push("regular");
  if (mode === "taxable" || mode.endsWith("-taxable")) targets.push("taxable");
  return targets;
}
const overflowId = (id: string, mode: Destination) =>
  (mode === "taxable" ? "nisa-overflow:" : "nisa-" + mode + ":") + id;

// 保存するのは方針だけ。振り分け先は元の資産と同じ年利で、取得額と売却は別管理。
export function withOverflowAccounts(
  assets: readonly Asset[],
  mode: OverflowMode,
  included?: readonly { id: string }[],
) {
  const extra = assets.flatMap((a) => {
    const bucket = nisaBucket(a.account);
    const targets = destinations(assetOverflow(a, mode), bucket);
    if (
      bucket === "regular" &&
      !targets.includes("growth") &&
      a.events.some((e) => e.kind === "lumpSum" && e.growthPurchase)
    )
      targets.unshift("growth");
    return targets.map((target): Asset => ({
      id: overflowId(a.id, target),
      name:
        a.name +
        (target === "growth"
          ? "・成長枠分"
          : target === "regular"
            ? "・つみたて枠分"
            : "・枠超過分"),
      account:
        target === "growth"
          ? "NISA成長投資枠"
          : target === "regular"
            ? "NISAつみたて投資枠"
            : "課税口座",
      initialYen: "0",
      monthlyYen: "0",
      annualPercent: a.annualPercent,
      events: a.events.filter((e) => e.kind === "rate"),
      fundingCashId: a.fundingCashId,
    }));
  });
  if (!included) return [...assets, ...extra];
  const visible = new Set(included.map((a) => a.id));
  return [...assets, ...extra.filter((a) => visible.has(a.id))];
}

type SharedErrors = Pick<BasicPlanErrors, "duration" | "startMonth">;
interface TaxTotals {
  basis: Decimal;
  realized: Decimal;
  tax: Decimal;
  spent: Decimal;
  sold: Decimal;
  afterTax: Decimal;
}
export type TotalRow = Omit<MonthlyRow, "annualPercent"> & TaxTotals;
type AssetRow = MonthlyRow & TaxTotals;
interface Position extends SaleAccount {
  asset: Asset;
  openingBalance: Decimal;
  principal: Decimal;
  bucket: ReturnType<typeof nisaBucket>;
  rows: AssetRow[];
  flows: Pick<MonthlyRow, "annualPercent" | "contribution" | "lumpSum">;
}
interface AssetResult extends TaxTotals {
  id: string;
  name: string;
  account: Asset["account"];
  openingBalance: Decimal;
  balance: Decimal;
  principal: Decimal;
  gain: Decimal;
  rows: AssetRow[];
}
type NisaMonth = { yearMonth: string } & ReturnType<NisaLedger["remaining"]>;
export interface CashPurchase {
  yearMonth: string;
  source: string;
  asset: string;
  kind: "lumpSum" | "contribution";
  amount: Decimal;
  shortage: Decimal;
}
export interface NisaAdjustment {
  yearMonth: string;
  asset: string;
  kind: "lumpSum" | "contribution";
  amount: Decimal;
  skipped: Decimal;
  growth: Decimal;
  regular: Decimal;
  taxable: Decimal;
  reason: string;
}
export type PortfolioResult =
  | {
      ok: false;
      shared: SharedErrors;
      errors: Map<string, AssetErrors>;
      message: string;
      nisaOverflow?: boolean;
      nisaAssetId?: string;
      withdrawal?: { id: string; reason: string; amount: boolean };
    }
  | ({
      ok: true;
      assets: AssetResult[];
      rows: TotalRow[];
      openingBalance: Decimal;
      gain: Decimal;
      gainAfterSale: Decimal;
      openingAfterTax: Decimal;
      records: WithdrawalRecord[];
      cashPurchases: CashPurchase[];
      nisa: NisaMonth[];
      nisaAdjustments: NisaAdjustment[];
    } & TotalRow);

function nisaHoldings(positions: readonly Position[]) {
  const held = { regular: zero, growth: zero };
  for (const p of positions)
    if (p.bucket) held[p.bucket] = held[p.bucket].plus(p.basis);
  return held;
}

function assetSnapshot(
  p: Position,
  month: number,
  yearMonth: string,
  rate: Decimal,
): AssetRow {
  const balance = p.holding.balance;
  return {
    month,
    yearMonth,
    ...p.flows,
    balance,
    principal: p.principal,
    basis: p.basis,
    realized: p.realized,
    sold: p.sold,
    tax: p.tax,
    spent: p.spent,
    afterTax: p.taxable
      ? balance.minus(liquidationTax(balance, p.basis, rate))
      : balance,
  };
}
const sumFields = [
  "balance",
  "principal",
  "basis",
  "realized",
  "tax",
  "spent",
  "sold",
  "afterTax",
  "contribution",
  "lumpSum",
] as const;
function totalRow(month: number, yearMonth: string): TotalRow {
  return {
    month,
    yearMonth,
    balance: zero,
    principal: zero,
    basis: zero,
    realized: zero,
    tax: zero,
    spent: zero,
    sold: zero,
    afterTax: zero,
    contribution: zero,
    lumpSum: zero,
  };
}

function fundPurchases(
  positions: Position[],
  byId: Map<string, Position>,
  yearMonth: string,
  log: CashPurchase[],
  ledger: NisaLedger,
  mode: OverflowMode,
  adjustments: NisaAdjustment[],
) {
  const debits = new Map<string, Decimal>();
  // 同月は一括を先に、同種は登録順（表示順には依存しない）。購入できない分は次の資産が使える。
  for (const kind of ["lumpSum", "contribution"] as const) {
    for (const p of positions) {
      const requested = p.flows[kind];
      if (p.cash || requested.isZero()) continue;
      const source = p.asset.fundingCashId
        ? byId.get(p.asset.fundingCashId)
        : undefined;
      if (!source && !p.bucket) continue;
      const used = source ? (debits.get(source.id) ?? zero) : zero;
      let funded = requested;
      if (source) {
        const available = source.holding.balance
          .plus(source.flows.lumpSum)
          .plus(source.flows.contribution)
          .minus(source.floor)
          .minus(used);
        funded = Amount.min(requested, Amount.max(available, zero));
      }
      let amount = funded;
      let redirected = zero;
      // 一括投資は成長枠で直接購入し、つみたて枠に流さない。
      const buyer =
        p.bucket === "regular" && kind === "lumpSum"
          ? byId.get(overflowId(p.id, "growth"))!
          : p;
      if (buyer.bucket && funded.gt(0)) {
        const policy = assetOverflow(p.asset, mode);
        const purchase = ledger.purchase(
          buyer.bucket,
          funded,
          policy !== "strict",
        );
        if (!purchase.ok)
          return {
            ok: false as const,
            assetId: p.id,
            message:
              yearMonth + "（" + p.asset.name + "）：" + purchase.message,
          };
        amount = purchase.amount;
        if (purchase.skipped.gt(0)) {
          let remaining = purchase.skipped;
          const allocations = { regular: zero, growth: zero, taxable: zero };
          for (const target of destinations(policy, buyer.bucket)) {
            if (kind === "lumpSum" && target === "regular") continue;
            if (remaining.isZero()) break;
            const extra = byId.get(overflowId(p.id, target))!;
            let allocated = remaining;
            if (target !== "taxable") {
              // 同じ台帳を使い、他の資産で使用済みの年間枠・総枠も差し引く。
              const next = ledger.purchase(target, remaining, true);
              if (!next.ok) return { ...next, assetId: p.id };
              allocated = next.amount;
            }
            allocations[target] = allocated;
            remaining = remaining.minus(allocated);
            redirected = redirected.plus(allocated);
            extra.flows[kind] = allocated;
            if (source && allocated.gt(0))
              log.push({
                yearMonth,
                source: source.id,
                asset: extra.id,
                kind,
                amount: allocated,
                shortage: zero,
              });
          }
          adjustments.push({
            yearMonth,
            asset: buyer.id,
            kind,
            amount,
            skipped: remaining,
            ...allocations,
            reason: purchase.reason,
          });
        }
      }
      if (buyer !== p) p.flows[kind] = zero;
      buyer.flows[kind] = amount;
      if (!source) continue;
      debits.set(source.id, used.plus(amount).plus(redirected));
      if (amount.isZero() && funded.eq(requested) && redirected.gt(0)) continue;
      log.push({
        yearMonth,
        source: source.id,
        asset: buyer.id,
        kind,
        amount,
        shortage: requested.minus(funded),
      });
    }
  }
  return { ok: true as const, debits };
}

export function calculatePortfolio(
  period: Period,
  inputs: readonly Asset[],
  options: NisaOptions & {
    withdrawals?: readonly Withdrawal[];
    nisaOpening?: NisaOpening;
  } = {},
): PortfolioResult {
  const mode = overflowMode(options);
  const assets = withOverflowAccounts(inputs, mode);
  const errors = new Map<string, AssetErrors>();
  const shared: SharedErrors = {};
  const invalid = (message: string) => ({
    ok: false as const,
    shared,
    errors,
    message,
  });
  if (!assets.length) return invalid("資産を1件以上登録してください。");
  const ids = new Set(assets.map((a) => a.id));
  if (ids.size !== assets.length || ids.has(""))
    return invalid("資産の識別番号が重複しているか、空欄です。");
  const investments = new Set(
    assets.filter((a) => a.account !== "現金").map((a) => a.id),
  );
  const positions: Position[] = [];
  for (const asset of assets) {
    const issues: AssetErrors = {};
    if (!asset.name.trim()) issues.name = "資産名を入力してください。";
    if (!accounts.includes(asset.account))
      issues.account = "口座区分を選んでください。";
    const cash = asset.account === "現金";
    const bucket = nisaBucket(asset.account);
    const plan = prepareBasicPlan({ ...asset, ...period }, cash);
    if (!plan.ok) {
      const { duration, startMonth, ...fields } = plan.errors;
      if (duration) shared.duration = duration;
      if (startMonth) shared.startMonth = startMonth;
      Object.assign(issues, fields);
    }
    const basis =
      cash || asset.initialCostYen === undefined
        ? readBaseYen(asset.initialYen)
        : readYen(asset.initialCostYen);
    if (basis === null && !issues.initialYen)
      issues.initialCostYen = moneyError(asset.initialCostYen ?? "");
    const floor = cash ? readYen(asset.minimumYen ?? "0") : zero;
    if (floor === null) issues.minimumYen = moneyError(asset.minimumYen ?? "");
    if (cash && !readRate(asset.annualPercent)?.isZero())
      issues.annualPercent = "現金の年利は0%です。";
    if (
      !cash &&
      asset.fundingCashId &&
      (!ids.has(asset.fundingCashId) || investments.has(asset.fundingCashId))
    )
      issues.fundingCashId =
        "積立・一括購入の原資となる現金を選び直してください。";
    if (
      cash &&
      asset.refillFrom &&
      (new Set(asset.refillFrom).size !== asset.refillFrom.length ||
        asset.refillFrom.some((id) => !investments.has(id)))
    )
      issues.refillFrom =
        "補充元には登録済みの投資資産を1回ずつ指定してください。";
    asset.events.forEach((e, i) => {
      const reason =
        cash && e.kind === "rate" && !readRate(e.value)?.isZero()
          ? "現金の年利は0%です。"
          : bucket === "regular" && e.kind === "lumpSum" && !e.growthPurchase
            ? "つみたて投資枠は定期積立のみ対象です。"
            : "";
      if (reason) {
        issues.events ??= asset.events.map(() => ({}));
        issues.events[i]!.kind = reason;
      }
    });
    if (Object.keys(issues).length) errors.set(asset.id, issues);
    if (plan.ok && basis !== null && floor !== null) {
      positions.push({
        asset,
        id: asset.id,
        cash,
        bucket,
        taxable: isTaxable(asset.account),
        holding: new InvestmentBalance(plan),
        openingBalance: plan.initial,
        basis,
        principal: basis,
        floor,
        realized: zero,
        tax: zero,
        spent: zero,
        sold: zero,
        rows: [],
        flows: {
          annualPercent: plan.baseRate,
          contribution: zero,
          lumpSum: zero,
        },
      });
    }
  }
  const { start, end } = readPeriod(
    period.startMonth,
    period.years,
    period.months,
  );
  if (start !== null && start < policyStartYear * 12)
    shared.startMonth = "税金・成人NISAを含む試算は2024年1月以降が対象です。";
  if (
    errors.size ||
    Object.keys(shared).length ||
    start === null ||
    end === null
  )
    return invalid("運用期間と各資産の入力を確認してください。");

  const byId = new Map(positions.map((p) => [p.id, p]));
  // 振り分け先は購入注文を出さない。現金の二重引き落としを防ぐ。
  const buyers = positions.slice(0, inputs.length);
  const ordered = [...positions].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const prepared = prepareWithdrawals(
    options.withdrawals ?? [],
    byId,
    start,
    end,
  );
  if (!prepared.ok)
    return { ...invalid(prepared.message), withdrawal: prepared.withdrawal };
  const ledger = new NisaLedger();
  const withNisa = positions.some((p) => p.bucket);
  const openingIssue = withNisa
    ? ledger.initialize(start, nisaHoldings(ordered), options.nisaOpening ?? {})
    : undefined;
  if (openingIssue) return invalid(openingIssue);
  const rows: TotalRow[] = [];
  const nisa: NisaMonth[] = [];
  const nisaAdjustments: NisaAdjustment[] = [];
  const records: WithdrawalRecord[] = [];
  const cashPurchases: CashPurchase[] = [];
  const openingRate = saleTaxRate(Math.floor(start / 12));
  const openingAfterTax = ordered.reduce(
    (sum, p) =>
      sum.plus(
        p.taxable
          ? p.openingBalance.minus(
              liquidationTax(p.openingBalance, p.basis, openingRate),
            )
          : p.openingBalance,
      ),
    zero,
  );
  const cashReserves = positions.filter((p) => p.cash);
  for (let current = start; current <= end; current++) {
    const month = current - start + 1;
    const yearMonth = toYearMonth(current);
    const rate = saleTaxRate(Math.floor(current / 12));
    if (withNisa && current !== start && current % 12 === 0)
      ledger.newYear(nisaHoldings(ordered));
    for (const p of positions) p.flows = p.holding.schedule(current);
    for (const p of cashReserves)
      p.floor = p.holding.minimumAt(current) ?? p.floor;
    const funded = fundPurchases(
      buyers,
      byId,
      yearMonth,
      cashPurchases,
      ledger,
      mode,
      nisaAdjustments,
    );
    if (!funded.ok)
      return {
        ...invalid(funded.message),
        nisaOverflow: true,
        nisaAssetId: funded.assetId,
      };
    for (const p of ordered) {
      const deposit = p.flows.lumpSum.plus(p.flows.contribution);
      p.holding.invest(deposit, period.timing);
      if (deposit.gt(0)) {
        p.basis = p.basis.plus(deposit);
        if (p.cash || !p.asset.fundingCashId)
          p.principal = p.principal.plus(deposit);
      }
      const debit = funded.debits.get(p.id);
      if (debit?.gt(0)) {
        p.holding.settle(p.holding.balance.minus(debit));
        p.basis = p.holding.balance;
      }
    }
    for (const record of runWithdrawals(
      byId,
      prepared.rules,
      current,
      yearMonth,
      rate,
    ))
      records.push(record);
    for (const cash of cashReserves) {
      const record = refillCash(
        byId,
        cash,
        cash.asset.refillFrom ?? [],
        yearMonth,
        rate,
      );
      if (record) records.push(record);
    }
    const total = totalRow(month, yearMonth);
    for (const p of ordered) {
      if (p.holding.balance.gt(maxBalance)) {
        const message =
          yearMonth + "の月末評価額が試算上限の100京円を超えます。";
        errors.set(p.id, { balance: message });
        return invalid(p.asset.name + "：" + message);
      }
      const row = assetSnapshot(p, month, yearMonth, rate);
      p.rows.push(row);
      for (const field of sumFields)
        total[field] = total[field].plus(row[field]);
    }
    if (total.balance.gt(maxBalance))
      return invalid(
        yearMonth + "の総資産額が試算上限の100京円を超えています。",
      );
    rows.push(total);
    if (withNisa) nisa.push({ yearMonth, ...ledger.remaining() });
  }
  const last = rows[rows.length - 1]!;
  // 振り分けがない口座は表示しない。既に売却元・補充元に指定した口座は残す。
  const referenced = new Set([
    ...nisaAdjustments.map((a) => a.asset),
    ...cashPurchases.map((p) => p.asset),
    ...(options.withdrawals ?? []).flatMap((r) =>
      r.sources.map((s) => s.assetId),
    ),
    ...cashReserves.flatMap((p) => p.asset.refillFrom ?? []),
  ]);
  const visible = positions.filter(
    (p, i) =>
      i < inputs.length ||
      referenced.has(p.id) ||
      p.rows.some((row) => row.contribution.gt(0) || row.lumpSum.gt(0)),
  );
  return {
    ok: true,
    ...last,
    rows,
    records,
    nisa,
    nisaAdjustments,
    cashPurchases,
    openingAfterTax,
    openingBalance: ordered.reduce(
      (sum, p) => sum.plus(p.openingBalance),
      zero,
    ),
    gain: last.balance.plus(last.spent).plus(last.tax).minus(last.principal),
    // 全売却の手取りには既納税額も残りの売却税も反映済み。外へ出た手取りだけを足し戻す。
    gainAfterSale: last.afterTax.plus(last.spent).minus(last.principal),
    assets: visible.map((p) => {
      const row = p.rows[p.rows.length - 1]!;
      return {
        ...row,
        id: p.id,
        name: p.asset.name.trim(),
        account: p.asset.account,
        openingBalance: p.openingBalance,
        gain: row.balance.minus(p.basis).plus(p.realized),
        rows: p.rows,
      };
    }),
  };
}
