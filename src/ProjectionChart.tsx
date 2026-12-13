import { useEffect, useLayoutEffect, useRef } from "react";
import type { ChartDataset } from "chart.js";
import {
  Chart,
  CategoryScale,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Filler,
  Tooltip,
  DoughnutController,
  ArcElement,
} from "chart.js";

import type { Trend } from "./trend";
import type { Goal, Projection } from "./engine/results";
import { goalStatus } from "./engine/results";
import { isTaxable } from "./engine/portfolio";
import { readYen } from "./engine/planInputs";
import { yen, assetColor } from "./settlementDisplay";
import { AmountField } from "./InputFields";
import { japaneseMonth } from "./YearMonthField";

Chart.register(
  CategoryScale,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Filler,
  Tooltip,
  DoughnutController,
  ArcElement,
);
const screenColors = ["#007c70", "#65778a"];
const printColors = ["#236c90", "#6b6a7b"];
const font = "'Yu Gothic UI', 'Meiryo', sans-serif";

export function TrendChart({
  trend,
  printHeight,
}: {
  trend: Trend;
  printHeight?: number;
}) {
  const print = printHeight !== undefined;
  const colors = print ? printColors : screenColors;
  const {
    series,
    months,
    selected,
    axis: { scale, empty, suggestedMin, suggestedMax },
  } = trend;
  const canvas = useRef<HTMLCanvasElement>(null);
  // beforeprint 内で同期描画する。印刷用は非表示の親要素からサイズを取らない。
  useLayoutEffect(() => {
    if (!canvas.current) return;
    const data = series.map((line) => line.values.map((v) => v.toNumber()));
    const axis = new Intl.NumberFormat("ja-JP", {
      maximumFractionDigits: scale === 1 ? 2 : 4,
    });
    const chart = new Chart(canvas.current, {
      type: "line",
      data: {
        labels: months,
        datasets: series.map((line, i): ChartDataset<"line", number[]> => ({
          label: line.label,
          data: data[i]!,
          fill: i === 0 ? "start" : false,
          borderColor: colors[i],
          borderWidth: i === 0 ? 3 : 2,
          borderDash: i ? [6, 4] : [],
          backgroundColor: ({ chart }) => {
            if (i !== 0) return colors[i];
            if (print) return "rgba(42, 121, 150, 0.10)";
            const fill = chart.ctx.createLinearGradient(0, 0, 0, chart.height);
            fill.addColorStop(0, "rgba(0, 152, 127, 0.25)");
            fill.addColorStop(1, "rgba(0, 152, 127, 0.02)");
            return fill;
          },
          pointBackgroundColor: colors[i],
          pointBorderColor: "#fff",
          pointBorderWidth: 1.5,
          pointRadius: (context) =>
            context.dataIndex === months.length - 1 ? 4.2 : 0,
          pointHoverRadius: 5,
          clip: 6,
        })),
      },
      options: {
        maintainAspectRatio: false,
        responsive: !print,
        ...(print && { devicePixelRatio: 3 }),
        animation: false,
        layout: { padding: { right: 9, top: 7 } },
        ...(print && { events: [] }),
        interaction: { mode: "index", intersect: false },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: {
              autoSkip: false,
              color: "#5f738b",
              maxRotation: 0,
              font: { family: font, size: print ? 11 : 12 },
              callback: function (value, index) {
                const maxTicks = this.width < 420 ? 4 : 6;
                const count = Math.min(months.length, maxTicks);
                const visible = Array.from({ length: count }, (_, i) =>
                  Math.round(
                    (i * (months.length - 1)) / Math.max(1, count - 1),
                  ),
                );
                if (!visible.includes(index)) return null;
                const month = months[Number(value)]!;
                return month.slice(0, 4) + "." + month.slice(5);
              },
            },
          },
          y: {
            suggestedMin,
            suggestedMax,
            border: { display: false, dash: print ? [4, 4] : [] },
            grid: { color: "#dce6ee", drawTicks: false },
            ticks: {
              padding: 9,
              maxTicksLimit: 6,
              color: "#60748a",
              font: { family: font, size: print ? 11 : 12 },
              callback: (n) =>
                empty && Number(n) !== 0
                  ? null
                  : axis.format(Number(n) / scale),
            },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            displayColors: false,
            backgroundColor: "#172f49",
            padding: 12,
            cornerRadius: 7,
            titleFont: { family: font },
            bodyFont: { family: font },
            bodySpacing: 6,
            callbacks: {
              title: (items) => japaneseMonth(items[0]!.label),
              label: (context) =>
                series[context.datasetIndex]!.label +
                "  " +
                yen(series[context.datasetIndex]!.values[context.dataIndex]!),
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [months, series, print, colors, scale, empty, suggestedMin, suggestedMax]);
  const title = (selected?.name ?? "総資産") + "の推移";
  return (
    <>
      <div className="chart-key">
        {series.map((s, i) => (
          <span className="line-key" key={i}>
            <i style={{ borderColor: colors[i] }} />
            {s.label}
          </span>
        ))}
        <span className="axis-unit">{scale === 1 ? "円" : "万円"}</span>
      </div>
      <div className="chart-wrap">
        {empty && !print && (
          <p className="empty-chart">金額を入力すると推移が表示されます。</p>
        )}
        <canvas
          ref={canvas}
          width={print ? 680 : undefined}
          height={printHeight}
          role="img"
          aria-label={title + "、" + series[0]!.label + "と累計投資元本"}
        />
      </div>
    </>
  );
}

export function Allocation({ result }: { result: Projection }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current || result.balance.isZero()) return;
    const chart = new Chart(canvas.current, {
      type: "doughnut",
      data: {
        labels: result.assets.map((a) => a.name),
        datasets: [
          {
            data: result.assets.map((a) => a.balance.toNumber()),
            backgroundColor: result.assets.map((_, i) => assetColor(i)),
            borderColor: "#fff",
            borderWidth: result.assets.length === 1 ? 0 : 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        cutout: "74%",
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
      },
    });
    return () => chart.destroy();
  }, [result]);
  return (
    <section className="panel allocation" aria-label="資産構成比">
      <h3>終了時の資産構成比</h3>
      {result.balance.isZero() ? (
        <p className="hint">終了時の総資産は0円です。</p>
      ) : (
        <div className="allocation-grid">
          <div className="ring">
            <canvas ref={canvas} aria-hidden="true" />
            <div>
              <b>{result.assets.length}</b>資産
            </div>
          </div>
          <ul>
            {result.assets.map((a, i) => (
              <li key={a.id}>
                <div>
                  <i
                    className="color-dot"
                    style={{ background: assetColor(i) }}
                  />
                  <strong>{a.name}</strong>
                  <b>{a.balance.div(result.balance).times(100).toFixed(1)}%</b>
                </div>
                <small>
                  {a.account}・{yen(a.balance)}
                </small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function GoalCard({
  result,
  goal,
  onGoal,
}: {
  result: Projection;
  goal: Goal;
  onGoal: (goal: Goal) => void;
}) {
  const target = readYen(goal.yen);
  const percent = target?.gt(0)
    ? result[goal.basis].div(target).times(100)
    : null;
  return (
    <section className="panel goal" aria-labelledby="goal">
      <h3 id="goal">目標資産額</h3>
      <AmountField
        label="目標資産額"
        value={goal.yen}
        unit="円"
        placeholder="目標額を入力"
        onChange={(v) => onGoal({ ...goal, yen: v })}
      />
      {goal.yen && result.assets.some((a) => isTaxable(a.account)) && (
        <label className="goal-basis">
          判定基準
          <select
            aria-label="目標の基準"
            value={goal.basis}
            onChange={(e) =>
              onGoal({ ...goal, basis: e.target.value as Goal["basis"] })
            }
          >
            <option value="afterTax">評価額（税引後）</option>
            <option value="balance">評価額（税引前）</option>
          </select>
        </label>
      )}
      {percent && (
        <div className="goal-meter">
          <progress
            max="100"
            value={Math.min(percent.toNumber(), 100)}
            aria-label="終了時の目標達成率"
          />
          {percent.toFixed(1)}%
        </div>
      )}
      {goal.yen && (
        <p role="status" className={percent ? "goal-result" : "error"}>
          {goalStatus(result, goal)}
        </p>
      )}
    </section>
  );
}

export default function ProjectionChart({
  result,
  trend,
  onAsset,
  onNet,
  onStart,
}: {
  result: Projection;
  trend: Trend;
  onAsset: (id: string) => void;
  onNet: (value: boolean) => void;
  onStart?: () => void;
}) {
  const { selected, showNet, taxApplies } = trend;
  const firstStep = trend.axis.empty && onStart;
  return (
    <div className="projection">
      <div className="panel-heading">
        <h2>資産推移</h2>
        <div className="chart-controls">
          {result.assets.length > 1 && (
            <select
              aria-label="グラフ・明細の対象"
              value={selected?.id ?? ""}
              onChange={(e) => onAsset(e.target.value)}
            >
              <option value="">全資産</option>
              {result.assets.map((a, i) => (
                <option key={a.id} value={a.id}>
                  {i + 1}. {a.name}（{a.account}）
                </option>
              ))}
            </select>
          )}
          {taxApplies && !firstStep && (
            <div
              className="segments"
              role="group"
              aria-label="グラフの評価基準"
            >
              <button
                type="button"
                aria-pressed={!showNet}
                onClick={() => onNet(false)}
              >
                税引前
              </button>
              <button
                type="button"
                aria-pressed={showNet}
                onClick={() => onNet(true)}
              >
                税引後
              </button>
            </div>
          )}
        </div>
      </div>
      {firstStep ? (
        <div className="first-step">
          <p>
            毎月の積立額と想定年利を入れると、
            <br />
            資産の増え方をグラフで確認できます。
          </p>
          <button className="primary" type="button" onClick={firstStep}>
            積立額を入力する
          </button>
          <a href="./guide.html">試算例を見る</a>
        </div>
      ) : (
        <TrendChart trend={trend} />
      )}
    </div>
  );
}
