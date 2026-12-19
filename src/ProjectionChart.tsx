import {
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
import { categoryName, isCash, isTaxable } from "./engine/portfolio";
import { readYen } from "./engine/planInputs";
import { yen, shortageYen, assetColor } from "./settlementDisplay";
import { AmountField } from "./InputFields";
import YearMonthField, { japaneseMonth } from "./YearMonthField";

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
const colors = ["#006e68", "#b25916"] as const;
const font = "'Yu Gothic UI', 'Meiryo', sans-serif";

export function TrendChart({
  trend,
  printHeight,
}: {
  trend: Trend;
  printHeight?: number;
}) {
  const print = printHeight !== undefined;
  const {
    series,
    periodEnd,
    extension,
    months,
    selected,
    markers,
    withdrawals,
    target,
    reached,
    goalBasis,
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
          borderDash: i ? [8, 5] : [],
          ...(!i &&
            extension && {
              segment: {
                borderDash: (ctx) =>
                  months[ctx.p1DataIndex]! > periodEnd ? [5, 4] : [],
              },
            }),
          backgroundColor: i ? colors[i] : "rgba(0,110,104,0.065)",
          pointBackgroundColor: (ctx) =>
            !i && withdrawals.has(months[ctx.dataIndex]!)
              ? "#b43d32"
              : !i && markers.has(months[ctx.dataIndex]!)
                ? "#7551ab"
                : colors[i],
          pointBorderColor: "#fff",
          pointBorderWidth: 1.5,
          pointRadius: (context) =>
            !i && markers.has(months[context.dataIndex]!)
              ? 4
              : context.dataIndex === months.length - 1
                ? 4.2
                : 0,
          pointHoverRadius: 5,
          clip: 6,
        })),
      },
      plugins: target
        ? [
            {
              id: "targetLine",
              afterDatasetsDraw({ ctx, scales, chartArea }) {
                const y = scales.y!.getPixelForValue(target.toNumber());
                ctx.save();
                ctx.strokeStyle = "#3465aa";
                ctx.lineWidth = 1.5;
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.moveTo(chartArea.left, y);
                ctx.lineTo(chartArea.right, y);
                ctx.stroke();
                const index = reached ? months.indexOf(reached) : -1;
                if (index >= 0) {
                  const x = scales.x!.getPixelForValue(index);
                  ctx.beginPath();
                  ctx.moveTo(x, y);
                  ctx.lineTo(x, chartArea.bottom);
                  ctx.stroke();
                  ctx.fillStyle = "#3465aa";
                  ctx.beginPath();
                  ctx.arc(x, y, 4, 0, 2 * Math.PI);
                  ctx.fill();
                }
                ctx.restore();
              },
            },
          ]
        : [],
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
                if (months.length >= 24) {
                  const month = months[Number(value)]!;
                  if (!month.endsWith("-01")) return null;
                  const first =
                    Number(months[0]!.slice(0, 4)) +
                    (months[0]!.endsWith("-01") ? 0 : 1);
                  const years = Number(months.at(-1)!.slice(0, 4)) - first + 1;
                  const step =
                    [1, 2, 3, 5, 10, 15, 20, 25, 50].find(
                      (n) => Math.ceil(years / n) <= maxTicks,
                    ) ?? 50;
                  const year = Number(month.slice(0, 4));
                  return year % step === 0 ? year + "年" : null;
                }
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
              color: "#526679",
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
              afterBody: (items) =>
                (markers.get(items[0]!.label) ?? [])
                  .map((s) => (s.length > 28 ? s.slice(0, 27) + "…" : s))
                  .slice(0, 4),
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
  }, [
    months,
    series,
    print,
    periodEnd,
    extension,
    scale,
    empty,
    suggestedMin,
    suggestedMax,
    markers,
    withdrawals,
    target,
    reached,
  ]);
  const title = (selected?.name ?? "総資産") + "の推移";
  const projectedEnd = extension?.rows.at(-1)?.yearMonth;
  return (
    <>
      <div className="chart-key">
        {series.map((s, i) => (
          <span className="line-key" key={i}>
            <i style={{ borderColor: colors[i] }} />
            {s.label}
          </span>
        ))}
        {months.some((m) => markers.has(m) && !withdrawals.has(m)) && (
          <span className="event-key">● 予定</span>
        )}
        {months.some((m) => withdrawals.has(m)) && (
          <span className="sale-key">● 取り崩し</span>
        )}
        {trend.differentBasis && (
          <span className="target-key">
            目標線は{goalBasis === "afterTax" ? "税引後" : "税引前"}で表示
          </span>
        )}
        {target && (
          <span className="target-key">
            ┄ 目標 {yen(target)}（
            {goalBasis === "afterTax" ? "税引後" : "税引前"}）
            {reached &&
              (reached === "開始時"
                ? "開始時に到達"
                : japaneseMonth(reached) + "に到達")}
          </span>
        )}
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
      {extension && projectedEnd && (
        <p className="hint projection-note">
          {japaneseMonth(periodEnd)}の運用終了後は積立なし・年利0％（破線）。
          {extension.stopped === "empty"
            ? japaneseMonth(projectedEnd) +
              "に総資産が0円になります" +
              (extension.firstShortage === projectedEnd
                ? "（最終月は一部不足）。"
                : "。")
            : extension.stopped === "unavailable"
              ? japaneseMonth(projectedEnd) +
                "以降は指定した資産から取り崩せません。"
              : japaneseMonth(projectedEnd) + "まで表示（最長100年）。"}
          {extension.firstShortage &&
            (extension.stopped === "limit" ||
              extension.firstShortage !== projectedEnd) &&
            "延長後の初回不足は" +
              japaneseMonth(extension.firstShortage) +
              "です。"}
        </p>
      )}
    </>
  );
}

export const defaultAllocation = {
  open: false,
  when: "end",
  date: "",
  byKind: false,
};

export function Allocation({
  result,
  display,
  onDisplay,
}: {
  result: Projection;
  display: typeof defaultAllocation;
  onDisplay: (display: typeof defaultAllocation) => void;
}) {
  const { when, date, byKind } = display;
  const selectedMonth = result.rows.findIndex((r) => r.yearMonth === date);
  const index =
    when === "start"
      ? -1
      : when === "month" && selectedMonth >= 0
        ? selectedMonth
        : result.rows.length - 1;
  const canGroup = result.assets.some((a) => !isCash(a.account) && a.category);
  const grouped = byKind && canGroup;
  const groups = useMemo(() => {
    const rows = result.assets.map((a) => ({
      id: a.id,
      name: a.name,
      account: a.account as string,
      kind: categoryName(a) ?? "未分類",
      balance: index < 0 ? a.openingBalance : a.rows[index]!.balance,
    }));
    if (!grouped) return rows;
    const categories = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const prior = categories.get(row.kind);
      if (prior) prior.balance = prior.balance.plus(row.balance);
      else
        categories.set(row.kind, {
          ...row,
          id: row.kind,
          name: row.kind,
          account: "",
        });
    }
    return [...categories.values()];
  }, [grouped, index, result]);
  const total = index < 0 ? result.openingBalance : result.rows[index]!.balance;
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current || total.isZero()) return;
    const chart = new Chart(canvas.current, {
      type: "doughnut",
      data: {
        labels: groups.map((a) => a.name),
        datasets: [
          {
            data: groups.map((a) => a.balance.toNumber()),
            backgroundColor: groups.map((_, i) => assetColor(i)),
            borderColor: "#fff",
            borderWidth: groups.length === 1 ? 0 : 2,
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
  }, [groups, total]);
  return (
    <section className="panel allocation" aria-label="資産構成比">
      <div className="panel-heading">
        <h3>
          {when === "start"
            ? "開始時"
            : when === "month"
              ? japaneseMonth(result.rows[index]!.yearMonth)
              : "終了時"}
          の資産構成比
        </h3>
        <select
          aria-label="構成比の時点"
          value={when}
          onChange={(e) => onDisplay({ ...display, when: e.target.value })}
        >
          <option value="start">開始時</option>
          <option value="month">年月指定</option>
          <option value="end">終了時</option>
        </select>
      </div>
      {canGroup && (
        <label className="check-line">
          <input
            type="checkbox"
            checked={grouped}
            onChange={(e) =>
              onDisplay({ ...display, byKind: e.target.checked })
            }
          />
          種類別にまとめる
        </label>
      )}
      {when === "month" && (
        <YearMonthField
          label="構成比の年月"
          min={result.rows[0]!.yearMonth}
          max={result.yearMonth}
          value={result.rows[index]!.yearMonth}
          onChange={(date) => onDisplay({ ...display, date })}
        />
      )}
      {total.isZero() ? (
        <p className="hint">この時点の総資産は0円です。</p>
      ) : (
        <div className="allocation-grid">
          <div className="ring">
            <canvas ref={canvas} aria-hidden="true" />
            <div>
              <b>{groups.length}</b>
              {grouped ? "種類" : "資産"}
            </div>
          </div>
          <ul>
            {groups.map((a, i) => (
              <li key={a.id}>
                <div>
                  <i
                    className="color-dot"
                    style={{ background: assetColor(i) }}
                  />
                  <strong>{a.name}</strong>
                  <b>{a.balance.div(total).times(100).toFixed(1)}%</b>
                </div>
                <small>
                  {a.account && a.account + "・"}
                  {yen(a.balance)}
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
  children,
}: {
  children?: ReactNode;
  result: Projection;
  goal: Goal;
  onGoal: (goal: Goal) => void;
}) {
  const [open, setOpen] = useState(!!goal.yen);
  const target = readYen(goal.yen);
  const date = goal.month ?? result.yearMonth;
  const row = result.rows.find((r) => r.yearMonth === date);
  const balance = row?.[goal.basis];
  const valid = target !== null && target.gt(0);
  const gap = valid && balance ? target.minus(balance) : null;
  const percent = valid && balance ? balance.div(target).times(100) : null;
  return (
    <details className="goal" open={open}>
      <summary
        onClick={(e) => {
          e.preventDefault();
          setOpen((v) => !v);
        }}
      >
        目標資産額・積立額の逆算
      </summary>
      <AmountField
        label="全資産の目標額"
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
      {valid && (
        <YearMonthField
          label="目標年月"
          min={result.rows[0]!.yearMonth}
          max={result.yearMonth}
          value={date}
          onChange={(month) => onGoal({ ...goal, month })}
        />
      )}
      {valid && !row && (
        <p className="error">目標年月が運用期間外です。選び直してください。</p>
      )}
      {percent && gap && balance && (
        <>
          <p className="goal-value" role="status">
            {japaneseMonth(date)}末 {yen(balance)}
            <strong>
              {gap.gt(0)
                ? "あと" + shortageYen(gap)
                : gap.isZero()
                  ? "目標達成"
                  : "目標を" + shortageYen(gap.abs()) + "超過"}
            </strong>
          </p>
          <div className="goal-meter">
            <progress
              max="100"
              value={Math.min(percent.toNumber(), 100)}
              aria-label="目標月末の達成率"
            />
            <span>
              目標月末{" "}
              {gap.gt(0) && percent.gte("99.95")
                ? "100％未満"
                : percent.toFixed(1) + "%"}
            </span>
          </div>
        </>
      )}
      {goal.yen && (
        <p role="status" className={valid ? "goal-result" : "error"}>
          {valid && "初回到達 "}
          {goalStatus(result, goal)}
        </p>
      )}
      {row && children}
    </details>
  );
}

export default function ProjectionChart({
  result,
  trend,
  onAsset,
  onNet,
  onStart,
  onExample,
}: {
  result: Projection;
  trend: Trend;
  onAsset: (id: string) => void;
  onNet: (value: boolean) => void;
  onStart?: () => void;
  onExample?: () => void;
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
          <button className="primary" type="button" onClick={firstStep}>
            積立額を入力する
          </button>
          {onExample && (
            <button
              type="button"
              className="secondary example-button"
              onClick={onExample}
            >
              毎月3万円・年5％・20年で試す
            </button>
          )}
        </div>
      ) : (
        <TrendChart trend={trend} />
      )}
    </div>
  );
}
