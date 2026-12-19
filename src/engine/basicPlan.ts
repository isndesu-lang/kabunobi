import type { Decimal } from "decimal.js";
import {
  Amount,
  balanceAfterDeposits,
  holdingFactors,
  type ContributionTiming,
} from "./monthly";
import { prepareEvents, type EventError, type PlanEvent } from "./planEvents";
import {
  lastCalendarMonth,
  moneyError,
  rateError,
  readPeriod,
  readRate,
  readBaseYen,
  toYearMonth,
} from "./planInputs";

export interface BasicPlanInput {
  initialYen: string;
  monthlyYen: string;
  annualPercent: string;
  years: string;
  months: string;
  timing: ContributionTiming;
  startMonth?: string;
  events?: readonly PlanEvent[];
}

export interface MonthlyRow {
  month: number;
  yearMonth: string;
  annualPercent: Decimal;
  contribution: Decimal;
  lumpSum: Decimal;
  principal: Decimal;
  balance: Decimal;
}

export type BasicPlanErrors = Partial<
  Record<
    | "initialYen"
    | "monthlyYen"
    | "annualPercent"
    | "duration"
    | "startMonth"
    | "balance",
    string
  >
> & { events?: EventError[] };

type Calculation =
  | { ok: false; errors: BasicPlanErrors }
  | {
      ok: true;
      rows: MonthlyRow[];
      openingBalance: Decimal;
      principal: Decimal;
      balance: Decimal;
      gain: Decimal;
    };

export const maxBalance = new Amount("1e18");
const zero = new Amount(0);

export function prepareBasicPlan(input: BasicPlanInput, cash = false) {
  const initial = readBaseYen(input.initialYen);
  const baseContribution = readBaseYen(input.monthlyYen);
  const baseRate = readRate(input.annualPercent);
  const events = input.events ?? [];
  // 第3段階の年月を持たない固定条件も、同じ月数・同じ金額で計算できる。
  const { start, duration, end, durationError } = readPeriod(
    input.startMonth ?? (events.length === 0 ? "2024-01" : ""),
    input.years,
    input.months,
  );
  const changes = prepareEvents(
    events,
    start,
    end !== null && end <= lastCalendarMonth ? end : null,
    cash,
    baseContribution,
  );
  if (
    initial === null ||
    baseContribution === null ||
    baseRate === null ||
    duration === null ||
    start === null ||
    end === null ||
    end > lastCalendarMonth ||
    changes.errors
  ) {
    const errors: BasicPlanErrors = {};
    if (initial === null) errors.initialYen = moneyError(input.initialYen);
    if (baseContribution === null)
      errors.monthlyYen = moneyError(input.monthlyYen);
    if (baseRate === null)
      errors.annualPercent = rateError(input.annualPercent);
    if (start === null)
      errors.startMonth = "開始年月を西暦4桁の年と月で入力してください。";
    if (durationError) errors.duration = durationError;
    else if (end !== null && end > lastCalendarMonth)
      errors.duration =
        "終了年月が9999年12月までとなる期間を指定してください。";
    if (changes.errors) errors.events = changes.errors;
    return { ok: false as const, errors };
  }
  return {
    ok: true as const,
    initial,
    baseContribution,
    baseRate,
    start,
    duration,
    changes: changes.byMonth,
  };
}

type Prepared = Extract<ReturnType<typeof prepareBasicPlan>, { ok: true }>;

/** 売却・受取・年利変更の間は、従来と同じ保有期間別の倍率で計算する。 */
export class InvestmentBalance {
  balance: Decimal;
  private opening: Decimal;
  private rate: Decimal;
  private contribution: Decimal;
  private pausedThrough = -1;
  private factors: Decimal[];
  private deposits: Decimal[] = [];
  private ends: Decimal[] = [];
  private changes: Prepared["changes"];

  constructor(plan: Prepared) {
    this.opening = this.balance = plan.initial;
    this.rate = plan.baseRate;
    this.contribution = plan.baseContribution;
    this.factors = holdingFactors(this.rate);
    this.changes = plan.changes;
  }

  settle(balance: Decimal) {
    this.opening = this.balance = balance;
    this.deposits.length = this.ends.length = 0;
  }

  schedule(month: number) {
    const change = this.changes.get(month);
    if (change?.rate && !change.rate.eq(this.rate)) {
      this.rate = change.rate;
      this.factors = holdingFactors(this.rate);
      this.settle(this.balance);
    }
    this.contribution = change?.contribution ?? this.contribution;
    if (change?.pausedThrough !== undefined)
      this.pausedThrough = change.pausedThrough;
    return {
      annualPercent: this.rate,
      contribution:
        month <= this.pausedThrough
          ? zero
          : change?.bonus
            ? this.contribution.plus(change.bonus)
            : this.contribution,
      lumpSum: change?.lumpSum ?? zero,
    };
  }

  taxableLumpSumAt(month: number) {
    return this.changes.get(month)?.taxableLumpSum ?? zero;
  }

  minimumAt(month: number) {
    return this.changes.get(month)?.minimum;
  }

  invest(deposit: Decimal, timing: ContributionTiming) {
    // 現金や年利0%の区間では月初・月末とも加算だけ。利率が変わるときは
    // schedule が直前の残高を新しい区間の期首残高にする。
    if (this.rate.isZero()) {
      this.balance = this.balance.plus(deposit);
      return;
    }
    if (this.deposits.length === 12) {
      this.deposits.shift();
      this.opening = this.ends.shift()!;
    }
    this.deposits.push(deposit);
    this.balance = balanceAfterDeposits(
      this.opening,
      this.deposits,
      this.factors,
      timing,
    );
    this.ends.push(this.balance);
  }
}

export function calculateBasicPlan(input: BasicPlanInput): Calculation {
  const plan = prepareBasicPlan(input);
  if (!plan.ok) return plan;
  const holding = new InvestmentBalance(plan);
  const rows: MonthlyRow[] = [];
  let principal = plan.initial;
  for (let index = 0; index < plan.duration; index++) {
    const calendarMonth = plan.start + index;
    const { annualPercent, contribution, lumpSum } =
      holding.schedule(calendarMonth);
    const deposit = contribution.plus(lumpSum);
    holding.invest(deposit, input.timing);
    const balance = holding.balance;
    const month = index + 1;
    const yearMonth = toYearMonth(calendarMonth);
    if (balance.gt(maxBalance)) {
      return {
        ok: false,
        errors: {
          balance: `${month}か月目（${yearMonth}）の評価額が試算上限の100京円を超えます。想定年利や期間、金額を見直してください。`,
        },
      };
    }
    principal = principal.plus(deposit);
    rows.push({
      month,
      yearMonth,
      annualPercent,
      contribution,
      lumpSum,
      principal,
      balance,
    });
  }
  return {
    ok: true,
    rows,
    openingBalance: plan.initial,
    balance: holding.balance,
    principal,
    gain: holding.balance.minus(principal),
  };
}
