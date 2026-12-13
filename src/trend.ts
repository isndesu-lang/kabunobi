import { isTaxable } from "./engine/portfolio";
import type { Projection } from "./engine/results";

// 画面と印刷で同じ対象、系列、単位、目盛を使う。描画用の数値は計算に戻さない。
export function buildTrend(result: Projection, assetId: string, net: boolean) {
  const selected = result.assets.find((a) => a.id === assetId);
  const taxApplies = selected
    ? isTaxable(selected.account)
    : result.assets.some((a) => isTaxable(a.account));
  const showNet = taxApplies && net;
  const rows = selected?.rows ?? result.rows;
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
  const spread = maximum - minimum;
  const padding = spread ? spread * 0.08 : Math.max(maximum * 0.1, 1);
  const scale = maximum >= 10000 ? 10000 : 1;
  return {
    selected,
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
