import type { Decimal } from "decimal.js";
import { Amount } from "./monthly";
import {
  moneyError,
  rateError,
  readRate,
  readYearMonth,
  readYen,
  toYearMonth,
} from "./planInputs";

export type EventKind =
  | "rate"
  | "contribution"
  | "pause"
  | "resume"
  | "lumpSum"
  | "bonus"
  | "taxableLumpSum"
  | "minimum";

export interface PlanEvent {
  id: string;
  month: string;
  // 停止の最終月。未指定は従来どおり、再開または月額変更まで停止。
  endMonth?: string;
  growthPurchase?: boolean;
  kind: EventKind;
  value: string;
}

export interface EventError {
  month?: string;
  endMonth?: string;
  value?: string;
  kind?: string;
}

interface MonthlyChanges {
  minimum?: Decimal;
  rate?: Decimal;
  contribution?: Decimal;
  pausedThrough?: number;
  lumpSum: Decimal;
  taxableLumpSum?: Decimal;
  bonus?: Decimal;
}

export function prepareEvents(
  events: readonly PlanEvent[],
  start: number | null,
  end: number | null,
  cash = false,
  baseContribution?: Decimal | null,
) {
  const byMonth = new Map<number, MonthlyChanges>();
  const firstChange = new Map<string, number>();
  const contributions: { month: number; index: number }[] = [];
  const errors: EventError[] = events.map(() => ({}));
  events.forEach((event, index) => {
    const error = errors[index]!;
    const month = readYearMonth(event.month);
    if (month === null) {
      error.month = "適用年月を年と月で入力してください。";
    } else if (
      start !== null &&
      end !== null &&
      (month < start || month > end)
    ) {
      error.month = `運用期間（${toYearMonth(start)}〜${toYearMonth(end)}）内の年月を指定してください。`;
    }

    let amount: Decimal | null;
    switch (event.kind) {
      case "rate":
        amount = readRate(event.value);
        if (amount === null) error.value = rateError(event.value);
        break;
      case "pause":
        amount = new Amount(0);
        if (event.endMonth !== undefined) {
          const until = readYearMonth(event.endMonth);
          if (
            until === null ||
            (month !== null && until < month) ||
            (end !== null && until > end)
          ) {
            error.endMonth =
              "休止の終了月は開始月から運用終了月までの間で選んでください。";
          }
        }
        break;
      case "contribution":
      case "minimum":
      case "resume":
      case "bonus":
      case "taxableLumpSum":
      case "lumpSum": {
        amount = readYen(event.value);
        if (event.kind === "minimum" && !cash)
          error.kind = "最低保有額は現金資産に設定してください。";
        const needsPositive =
          event.kind !== "contribution" && event.kind !== "minimum";
        if (amount === null || (needsPositive && amount.isZero())) {
          error.value = moneyError(event.value, needsPositive);
        }
        break;
      }
      default:
        error.kind = "予定の種類を選択してください。";
        return;
    }

    if (month === null || error.month || error.endMonth) return;
    if (event.kind === "bonus") {
      contributions.push({ month, index });
    } else if (event.kind !== "lumpSum" && event.kind !== "taxableLumpSum") {
      const field =
        event.kind === "rate"
          ? "年利"
          : event.kind === "minimum"
            ? "現金最低額"
            : "積立額";
      const key = `${month}/${field}`;
      const first = firstChange.get(key);
      if (first !== undefined) {
        const message = `同じ月の${field}の変更は1件にまとめてください。`;
        errors[first]!.kind = message;
        error.kind = message;
      } else {
        firstChange.set(key, index);
        if (field === "積立額") contributions.push({ month, index });
      }
    }
    if (amount === null || error.value || error.kind) return;
    const changes = byMonth.get(month) ?? { lumpSum: new Amount(0) };
    if (event.kind === "rate") changes.rate = amount;
    else if (event.kind === "minimum") changes.minimum = amount;
    else if (event.kind === "bonus")
      changes.bonus = amount.plus(changes.bonus ?? 0);
    else if (event.kind === "lumpSum" || event.kind === "taxableLumpSum") {
      changes.lumpSum = changes.lumpSum.plus(amount);
      if (event.kind === "taxableLumpSum")
        changes.taxableLumpSum = amount.plus(changes.taxableLumpSum ?? 0);
    } else if (event.kind === "pause" && event.endMonth !== undefined)
      changes.pausedThrough = readYearMonth(event.endMonth)!;
    else changes.contribution = amount;
    byMonth.set(month, changes);
  });

  // 入力順に関係なく、休止期間内の積立変更や二重停止を防ぐ。
  contributions.sort((a, b) => a.month - b.month);
  let monthly = baseContribution;
  let pausedThrough = -1;
  for (const { month, index } of contributions) {
    const change = byMonth.get(month);
    monthly = change?.contribution ?? monthly;
    if (events[index]!.kind === "bonus") {
      if (
        month <= pausedThrough ||
        change?.pausedThrough !== undefined ||
        monthly?.isZero()
      )
        errors[index]!.kind =
          "積立がある月を選んでください。休止中や月額0円では増額できません。";
      continue;
    }
    if (month <= pausedThrough) {
      errors[index]!.kind =
        "休止期間と重なっています。積立の変更は休止期間外に指定してください。";
    }
    pausedThrough = Math.max(
      pausedThrough,
      byMonth.get(month)?.pausedThrough ?? -1,
    );
  }
  const invalid = errors.some(
    (error) => error.month || error.endMonth || error.value || error.kind,
  );
  return { byMonth, errors: invalid ? errors : undefined };
}
