import type { Decimal } from "decimal.js";
import { Amount, zero } from "./monthly";
import { moneyError, readYen } from "./planInputs";
import { nisaLimits, policyStartYear, type NisaBucket } from "./taxPolicy";

export const buckets = ["regular", "growth"] as const;
export const bucketNames = { regular: "つみたて投資枠", growth: "成長投資枠" };
export type NisaOpening = Partial<
  Record<NisaBucket, Partial<Record<"bought" | "sold" | "outside", string>>>
>;
type ByBucket = Record<NisaBucket, Decimal>;
const empty = (): ByBucket => ({ regular: zero, growth: zero });

export function nisaBucket(account: string): NisaBucket | undefined {
  if (account === "NISAつみたて投資枠") return "regular";
  if (account === "NISA成長投資枠") return "growth";
}

// 年内購入・売却は開始年に紐づく。計画外の保有残高は年をまたいでも残す。
export function resetAnnualOpening(value: NisaOpening) {
  const next = { ...value };
  let changed = false;
  for (const bucket of buckets) {
    const input = value[bucket];
    if (!input) continue;
    if (
      [input.bought, input.sold].some((v) => v?.trim() && !readYen(v)?.isZero())
    )
      changed = true;
    next[bucket] = { outside: input.outside };
  }
  return changed ? next : value;
}

function excess(value: Decimal) {
  return value.gt(0) && value.lt("0.5") ? "1円未満" : value.toFixed(0) + "円";
}

export class NisaLedger {
  private annual = empty();
  private outside = empty();
  // その年に占有している枠。年内の売却では減らさず、翌年初に保有簿価から作り直す。
  private occupied = empty();

  initialize(start: number, held: ByBucket, opening: NisaOpening) {
    const year = Math.floor(start / 12);
    for (const bucket of buckets) {
      const input = opening[bucket];
      const bought = readYen(input?.bought ?? "0");
      const sold = readYen(input?.sold ?? "0");
      const outside = readYen(input?.outside ?? "0");
      const label = "開始時のNISA" + bucketNames[bucket];
      if (bought === null)
        return label + "・年内購入額：" + moneyError(input?.bought ?? "");
      if (sold === null)
        return label + "・売却分の取得額：" + moneyError(input?.sold ?? "");
      if (outside === null)
        return label + "・計画外保有分：" + moneyError(input?.outside ?? "");
      if (start % 12 === 0 && (!bought.isZero() || !sold.isZero()))
        return label + "の年内購入額・売却簿価は1月開始なら0円です。";
      this.outside[bucket] = outside;
      this.annual[bucket] = bought;
      this.occupied[bucket] = held[bucket].plus(outside).plus(sold);
      if (bought.gt(this.occupied[bucket]))
        return (
          label + "の年内購入額が保有簿価と年内売却簿価の合計を超えています。"
        );
      const limit = this.capacity(bucket);
      if (limit.value.lt(0))
        return (
          label +
          "：" +
          limit.name +
          "を" +
          excess(limit.value.negated()) +
          "超えます。"
        );
      const priorLimit = nisaLimits.annual[bucket].times(
        year - policyStartYear,
      );
      if (this.occupied[bucket].minus(bought).gt(priorLimit))
        return (
          label +
          "の簿価が2024年から前年までの年間枠を超えています。開始年に購入した分は年内購入額にも入力してください。"
        );
    }
  }

  newYear(held: ByBucket) {
    this.annual = empty();
    for (const b of buckets) this.occupied[b] = held[b].plus(this.outside[b]);
  }

  private capacity(bucket: NisaBucket) {
    const left = this.remaining();
    const limits = [
      {
        name: bucketNames[bucket] + "の年間投資枠",
        value: bucket === "growth" ? left.growthAnnual : left.regularAnnual,
      },
      ...(bucket === "growth"
        ? [{ name: "成長投資枠の保有限度額", value: left.growth }]
        : []),
      { name: "NISA全体の保有限度額", value: left.total },
    ];
    return limits.reduce((a, b) => (a.value.lte(b.value) ? a : b));
  }

  purchase(bucket: NisaBucket, requested: Decimal, autoLimit: boolean) {
    const limit = this.capacity(bucket);
    const amount = Amount.min(requested, Amount.max(zero, limit.value));
    const skipped = requested.minus(amount);
    if (!autoLimit && skipped.gt(0))
      return {
        ok: false as const,
        message: limit.name + "を" + excess(skipped) + "超えます。",
      };
    this.annual[bucket] = this.annual[bucket].plus(amount);
    this.occupied[bucket] = this.occupied[bucket].plus(amount);
    return { ok: true as const, amount, skipped, reason: limit.name };
  }

  remaining() {
    return {
      regularAnnual: nisaLimits.annual.regular.minus(this.annual.regular),
      growthAnnual: nisaLimits.annual.growth.minus(this.annual.growth),
      total: nisaLimits.total
        .minus(this.occupied.regular)
        .minus(this.occupied.growth),
      growth: nisaLimits.growth.minus(this.occupied.growth),
    };
  }
}
