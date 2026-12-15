import type { Plan } from "./plans";
import { Amount } from "./engine/monthly";
import { calculatePortfolio, isCash } from "./engine/portfolio";
import {
  readPeriod,
  readYearMonth,
  readYen,
  toYearMonth,
} from "./engine/planInputs";
import { yen } from "./settlementDisplay";

export type TimelineItem = {
  withdrawal?: boolean;
  automatic?: boolean;
  month: string;
  name: string;
  ids: string[];
  label: string;
};
export function timeline(plan: Plan) {
  const items: TimelineItem[] = [];
  const names = new Map(plan.assets.map((a) => [a.id, a.name]));
  const money = (v: string) => {
    const n = readYen(v);
    return n ? yen(n) : "未入力";
  };
  for (const a of plan.assets) {
    names.set("nisa-growth:" + a.id, a.name + "・成長枠分");
    names.set("nisa-regular:" + a.id, a.name + "・つみたて枠分");
    names.set("nisa-overflow:" + a.id, a.name + "・枠超過分");
    for (const e of a.events) {
      const bonus = e.growthPurchase && a.account === "NISAつみたて投資枠";
      const name =
        a.name + "（" + (bonus ? "NISA成長投資枠" : a.account) + "）";
      const ids = [a.id];
      if (bonus) ids.push("nisa-growth:" + a.id);
      if (e.kind === "rate")
        ids.push(
          "nisa-growth:" + a.id,
          "nisa-regular:" + a.id,
          "nisa-overflow:" + a.id,
        );
      const label = {
        pause: "積立停止",
        resume: "積立再開 " + money(e.value),
        contribution: "積立額変更 " + money(e.value),
        rate: "年利変更 " + e.value + "%",
        minimum: "現金の最低額 " + money(e.value),
        lumpSum: "一括投資 " + money(e.value),
      }[e.kind];
      items.push({ month: e.month, name, ids, label });
      if (e.kind === "pause" && e.endMonth) {
        const next = toYearMonth(readYearMonth(e.endMonth)! + 1);
        if (
          !a.events.some(
            (other) =>
              other.month === next &&
              ["contribution", "resume", "pause"].includes(other.kind),
          )
        )
          items.push({
            month: next,
            name,
            ids,
            automatic: true,
            label: "自動で積立再開（休止前の設定）",
          });
      }
    }
  }
  const { startMonth, years, months } = plan.period;
  const { end } = readPeriod(startMonth, years, months);
  for (const r of plan.withdrawals) {
    const ids = r.sources.map((s) => s.assetId);
    const name = ids.map((id) => names.get(id) ?? "未指定").join("・");
    if (r.destination) ids.push(r.destination);
    const label =
      (r.kind === "once" ? "一括取り崩し " : "取り崩し開始 ") +
      (r.kind === "rate" ? "年" + r.value + "%" : money(r.value)) +
      (r.unit === "net" ? "（手取り）" : "");
    items.push({
      withdrawal: true,
      month:
        r.afterPeriod && end !== null ? toYearMonth(end + 1) : r.startMonth,
      ids,
      name,
      label,
    });
    if (r.kind !== "once" && r.endMonth)
      items.push({
        withdrawal: true,
        month: r.endMonth,
        ids,
        name,
        label: "取り崩し最終月",
      });
  }
  return items.sort((a, b) => a.month.localeCompare(b.month));
}

export function purchasingPower(
  value: InstanceType<typeof Amount>,
  percent: InstanceType<typeof Amount>,
  months: number,
) {
  return value.div(percent.div(100).plus(1).pow(new Amount(months).div(12)));
}

// 各候補を通常の計算で再試算する。上限、枠調整、取り崩し後にも指定月に届く候補だけを返す。
export async function requiredMonthly(
  plan: Plan,
  assetId: string,
  targetMonth: string,
  stale = () => false,
) {
  const goal = readYen(plan.goal.yen);
  const asset = plan.assets.find((a) => a.id === assetId);
  if (!goal?.gt(0) || !asset || (asset.fundingCashId && !isCash(asset.account)))
    return null;
  const index =
    readYearMonth(targetMonth)! - readYearMonth(plan.period.startMonth)!;
  function evaluate(amount: number) {
    const inputs = plan.assets.map((a) =>
      a.id === assetId ? { ...a, monthlyYen: String(amount) } : a,
    );
    const r = calculatePortfolio(plan.period, inputs, plan);
    return r.ok ? r.rows[index]?.[plan.goal.basis] : undefined;
  }
  let low = 0,
    high = 1e12;
  let found = null,
    steps = 0;
  while (low <= high) {
    if (steps++ % 4 === 0)
      await new Promise((resolve) => setTimeout(resolve, 0));
    if (stale()) return null;
    const mid = Math.floor((low + high) / 2);
    const result = evaluate(mid);
    if (!result || result.gte(goal)) {
      if (result) found = { amount: mid, balance: result };
      high = mid - 1;
    } else low = mid + 1;
  }
  return found;
}
