import type { Decimal } from "decimal.js";
import { InvestmentBalance } from "./basicPlan";
import { Amount, zero } from "./monthly";
import {
  lastCalendarMonth,
  moneyError,
  rateError,
  readRate,
  readYearMonth,
  readYen,
} from "./planInputs";
import { quoteSale, type TargetUnit } from "./taxPolicy";

export interface WithdrawalSource {
  assetId: string;
  weight: string;
}
export interface Withdrawal {
  id: string;
  kind: "once" | "monthly" | "rate";
  startMonth: string;
  afterPeriod?: boolean;
  savedEndMonth?: string;
  endMonth: string;
  value: string;
  unit: TargetUnit;
  allocation: "priority" | "weighted";
  sources: WithdrawalSource[];
  destination: string; // 空は生活費等の支出
}
// 延長時にだけ終了月を退避し、計算に使う endMonth とは分ける。
export function switchWithdrawalPeriod(rule: Withdrawal, afterPeriod: boolean) {
  return {
    afterPeriod,
    endMonth: afterPeriod ? "" : (rule.savedEndMonth ?? ""),
    savedEndMonth: afterPeriod ? rule.endMonth : undefined,
  };
}

export interface SaleAccount {
  id: string;
  cash: boolean;
  taxable: boolean;
  fixedTaxRate?: Decimal;
  holding: InvestmentBalance;
  basis: Decimal;
  floor: Decimal;
  sold: Decimal;
  realized: Decimal;
  tax: Decimal;
  spent: Decimal;
}
export function accountTaxRate(account: SaleAccount, standardRate: Decimal) {
  return account.taxable ? (account.fixedTaxRate ?? standardRate) : zero;
}
type Portion = { assetId: string; weight: Decimal };
interface Instruction {
  label: string;
  unit: TargetUnit;
  destination: string;
  allocation: Withdrawal["allocation"];
  sources: Portion[];
}
interface Scheduled extends Instruction {
  kind: Withdrawal["kind"];
  from: number;
  until: number;
  value: Decimal;
}
export type SaleLine = ReturnType<typeof quoteSale> & {
  assetId: string;
  cash: boolean;
  requested: Decimal;
  shortage: Decimal;
};
export interface WithdrawalRecord {
  yearMonth: string;
  label: string;
  unit: TargetUnit;
  destination: string;
  target: Decimal;
  shortage: Decimal;
  lines: SaleLine[];
  reserve: boolean;
  allocation: Withdrawal["allocation"];
}

export function prepareWithdrawals(
  rules: readonly Withdrawal[],
  accounts: ReadonlyMap<string, SaleAccount>,
  start: number,
  end: number,
) {
  const prepared: Scheduled[] = [];
  const ids = new Set<string>();
  for (const [i, rule] of rules.entries()) {
    const label = "取り崩し" + (i + 1);
    const invalid = (message: string, amount = false) => ({
      ok: false as const,
      message: label + "：" + message,
      withdrawal: { id: rule.id, reason: message, amount },
    });
    if (!rule.id || ids.has(rule.id))
      return invalid("予定の識別番号を確認してください。");
    ids.add(rule.id);
    if (
      rule.afterPeriod &&
      (rule.kind === "once" || rule.endMonth || end === lastCalendarMonth)
    )
      return invalid("運用終了後の開始年月を設定できません。");
    const from = rule.afterPeriod ? end + 1 : readYearMonth(rule.startMonth);
    const until =
      rule.kind === "once"
        ? from
        : rule.endMonth === ""
          ? lastCalendarMonth
          : readYearMonth(rule.endMonth);
    if (
      from === null ||
      until === null ||
      from < start ||
      (rule.kind !== "once" && !!rule.endMonth && until > end) ||
      (!rule.afterPeriod && from > end) ||
      from > until
    )
      return invalid(
        from !== null &&
          until !== null &&
          from > until &&
          rule.endMonth !== "" &&
          rule.kind !== "once"
          ? "終了月が開始月より前です。"
          : "取り崩しの年月が運用期間外です。",
      );
    const value =
      rule.kind === "rate" ? readRate(rule.value) : readYen(rule.value);
    if (
      value === null ||
      value.lt(0) ||
      (rule.kind === "once" && value.isZero())
    )
      return invalid(
        rule.kind === "rate"
          ? value === null
            ? rateError(rule.value)
            : "取り崩し率が0%未満です。"
          : moneyError(rule.value, rule.kind === "once"),
        true,
      );
    if (rule.destination && !accounts.get(rule.destination)?.cash)
      return invalid("移動先の現金資産を選び直してください。");
    if (!rule.sources.length) return invalid("取り崩す資産を選んでください。");
    const seen = new Set<string>();
    let sum = zero;
    const sources: Portion[] = [];
    for (const source of rule.sources) {
      if (
        !accounts.has(source.assetId) ||
        seen.has(source.assetId) ||
        source.assetId === rule.destination
      )
        return invalid(
          "原資には、移動先と異なる登録済みの資産を1回ずつ指定してください。",
        );
      seen.add(source.assetId);
      const weight =
        rule.allocation === "weighted" ? readRate(source.weight) : zero;
      if (!weight || (rule.allocation === "weighted" && weight.lte(0)))
        return invalid("割合には正の数値を入力してください。");
      sum = sum.plus(weight);
      sources.push({ assetId: source.assetId, weight });
    }
    if (rule.allocation === "weighted" && !sum.eq(100))
      return invalid("原資の割合の合計を100%にしてください。");
    prepared.push({
      label,
      from,
      until,
      value,
      kind: rule.kind,
      allocation: rule.allocation,
      unit: rule.unit,
      sources,
      destination: rule.destination,
    });
  }
  // 一括を先に、同種の指示は登録順に実行。
  return {
    ok: true as const,
    rules: [
      ...prepared.filter((r) => r.kind === "once"),
      ...prepared.filter((r) => r.kind !== "once"),
    ],
  };
}

function spendable(a: SaleAccount) {
  return a.cash
    ? Amount.max(a.holding.balance.minus(a.floor), zero)
    : a.holding.balance;
}

function execute(
  accounts: ReadonlyMap<string, SaleAccount>,
  rule: Instruction,
  target: Decimal,
  yearMonth: string,
  rate: Decimal,
  reserve: boolean,
): WithdrawalRecord {
  const lines: SaleLine[] = [];
  const destination = accounts.get(rule.destination);
  let remaining = target;
  let unassigned = target;
  for (const [i, source] of rule.sources.entries()) {
    if (remaining.isZero()) break;
    const a = accounts.get(source.assetId)!;
    let requested = remaining;
    if (rule.allocation === "weighted") {
      requested =
        i === rule.sources.length - 1
          ? unassigned
          : target.times(source.weight).div(100);
      unassigned = unassigned.minus(requested);
    }
    const available = spendable(a);
    const sale = quoteSale(
      available,
      a.cash ? available : a.basis,
      accountTaxRate(a, rate),
      requested,
      rule.unit,
    );
    const delivered = rule.unit === "net" ? sale.net : sale.gross;
    remaining = Amount.max(remaining.minus(delivered), zero);
    lines.push({
      assetId: a.id,
      cash: a.cash,
      requested,
      shortage: requested.minus(delivered),
      ...sale,
    });
    if (sale.gross.isZero()) continue;
    a.holding.settle(a.holding.balance.minus(sale.gross));
    a.basis = a.cash ? a.holding.balance : a.basis.minus(sale.soldBasis);
    if (!a.cash) a.sold = a.sold.plus(sale.gross);
    a.tax = a.tax.plus(sale.tax);
    a.realized = a.realized.plus(sale.realized);
    if (destination) {
      destination.holding.settle(destination.holding.balance.plus(sale.net));
      destination.basis = destination.holding.balance;
    } else {
      a.spent = a.spent.plus(sale.net);
    }
  }
  return {
    yearMonth,
    label: rule.label,
    allocation: rule.allocation,
    unit: rule.unit,
    destination: rule.destination,
    target,
    shortage: remaining,
    lines,
    reserve,
  };
}

export function runWithdrawals(
  accounts: ReadonlyMap<string, SaleAccount>,
  rules: Scheduled[],
  month: number,
  yearMonth: string,
  rate: Decimal,
) {
  const records: WithdrawalRecord[] = [];
  for (const rule of rules) {
    if (month < rule.from || month > rule.until || rule.value.isZero())
      continue;
    const target =
      rule.kind === "rate"
        ? rule.sources
            .reduce(
              (sum, s) => sum.plus(spendable(accounts.get(s.assetId)!)),
              zero,
            )
            .times(rule.value)
            .div(1200)
        : rule.value;
    records.push(execute(accounts, rule, target, yearMonth, rate, false));
  }
  return records;
}

export function refillCash(
  accounts: ReadonlyMap<string, SaleAccount>,
  cash: SaleAccount,
  from: readonly string[],
  yearMonth: string,
  rate: Decimal,
) {
  const deficit = cash.floor.minus(cash.holding.balance);
  if (deficit.lte(0)) return;
  const rule: Instruction = {
    label: "現金補充",
    unit: "net",
    destination: cash.id,
    allocation: "priority",
    sources: from.map((assetId) => ({ assetId, weight: zero })),
  };
  return execute(accounts, rule, deficit, yearMonth, rate, true);
}
