import { moneyError, readYen } from "./planInputs";
import type { PortfolioResult } from "./portfolio";

export type Projection = Extract<PortfolioResult, { ok: true }>;
export interface Goal {
  month?: string;
  yen: string;
  basis: "afterTax" | "balance";
}
export function goalStatus(result: Projection, goal: Goal) {
  if (goal.yen === "") return "";
  const value = readYen(goal.yen);
  if (!value || !value.gt(0)) return moneyError(goal.yen, true);
  const opening =
    goal.basis === "afterTax" ? result.openingAfterTax : result.openingBalance;
  if (opening.gte(value))
    return result.rows[0]!.yearMonth + "（運用開始時に到達）";
  const first = result.rows.find((row) => row[goal.basis].gte(value));
  return first
    ? first.yearMonth + "（" + first.month + "か月目）"
    : "期間内は未到達";
}
