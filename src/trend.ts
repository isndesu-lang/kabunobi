import { isTaxable } from "./engine/portfolio";
import type { Projection } from "./engine/results";
import type { Goal } from "./engine/results";
import { readYen } from "./engine/planInputs";
import type { TimelineItem } from "./insights";

// 画面と印刷で同じ対象、系列、単位、目盛を使う。描画用の数値は計算に戻さない。
export function buildTrend(
  result: Projection,
  assetId: string,
  net: boolean,
  options: {
    from?: string;
    until?: string;
    goal?: Goal;
    calendar?: TimelineItem[];
  } = {},
) {
  const selected = result.assets.find((a) => a.id === assetId);
  const taxApplies = selected
    ? isTaxable(selected.account)
    : result.assets.some((a) => isTaxable(a.account));
  const showNet = taxApplies && net;
  const tail = selected
    ? result.extension?.assets.get(selected.id)
    : result.extension?.rows;
  const all = [...(selected?.rows ?? result.rows), ...(tail ?? [])];
  const rows = all.filter(
    (r) =>
      (!options.from || r.yearMonth >= options.from) &&
      (!options.until || r.yearMonth <= options.until),
  );
  const withdrawals = new Set<string>();
  const markers = new Map<string, string[]>();
  for (const event of options.calendar ?? []) {
    if (selected && !event.ids.includes(selected.id)) continue;
    if (event.withdrawal) withdrawals.add(event.month);
    const labels = markers.get(event.month) ?? [];
    labels.push(event.name + " " + event.label);
    markers.set(event.month, labels);
  }
  const extension =
    rows.at(-1) && rows.at(-1)!.yearMonth > result.yearMonth
      ? result.extension
      : undefined;
  if (extension)
    markers.set(result.yearMonth, [
      ...(markers.get(result.yearMonth) ?? []),
      "運用終了",
    ]);
  const goal = !selected ? options.goal : undefined;
  const basis = goal?.basis ?? "balance";
  const value = goal ? readYen(goal.yen) : null;
  const differentBasis =
    !!value?.gt(0) && taxApplies && (basis === "afterTax") !== showNet;
  const target = differentBasis ? null : value;
  const reached = target?.gt(0)
    ? (basis === "balance"
        ? result.openingBalance
        : result.openingAfterTax
      ).gte(target)
      ? "開始時"
      : result.rows.find((r) => r[basis].gte(target))?.yearMonth
    : undefined;
  // 切り替え前後を比較できるよう、非表示の評価額も含めて縦軸を決める。
  let minimum = Infinity;
  let maximum = 0;
  for (const row of rows) {
    const values = [
      row.principal.toNumber(),
      row.balance.toNumber(),
      row.afterTax.toNumber(),
    ];
    minimum = Math.min(minimum, ...values);
    maximum = Math.max(maximum, ...values);
  }
  if (target?.gt(0)) {
    maximum = Math.max(maximum, target.toNumber());
    minimum = Math.min(minimum, target.toNumber());
  }
  const spread = maximum - minimum;
  const padding = spread ? spread * 0.08 : Math.max(maximum * 0.1, 1);
  const scale = maximum >= 10000 ? 10000 : 1;
  return {
    selected,
    periodEnd: result.yearMonth,
    extension,
    markers,
    withdrawals,
    target: target?.gt(0) ? target : null,
    differentBasis,
    goalBasis: basis,
    reached,
    taxApplies,
    showNet,
    axis: {
      suggestedMin: Math.max(0, minimum - padding),
      suggestedMax: maximum + padding,
      scale,
      empty: maximum === 0,
    },
    months: rows.map((row) => row.yearMonth),
    series: [
      {
        label: !taxApplies
          ? "評価額"
          : showNet
            ? "評価額（税引後）"
            : "評価額（税引前）",
        values: rows.map((row) => (showNet ? row.afterTax : row.balance)),
      },
      { label: "累計投資元本", values: rows.map((row) => row.principal) },
    ],
  };
}

export type Trend = ReturnType<typeof buildTrend>;
