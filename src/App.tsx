import { useEffect, useMemo, useState } from "react";
import type { Decimal } from "decimal.js";
import AssetEditor, { AssetList, ContributionTotal } from "./AssetEditor";
import NisaOpeningEditor from "./NisaOpeningEditor";
import WithdrawalEditor from "./WithdrawalEditor";
import SettlementDetails, { PolicyDetails } from "./SettlementDetails";
import ProjectionChart, {
  Allocation,
  defaultAllocation,
  GoalCard,
  TrendChart,
} from "./ProjectionChart";
import { nisaBucket, resetAnnualOpening } from "./engine/nisa";
import { newAsset, newPlan } from "./plans";
import { usePlanLibrary } from "./usePlanLibrary";
import PlanManager from "./PlanManager";
import PrintReport from "./PrintReport";
import { Summary, Breakdown, KeyFigures } from "./ResultSummary";
import { buildTrend, type Trend } from "./trend";
import { formatRate, yen } from "./settlementDisplay";
import {
  calculatePortfolio,
  overflowMode,
  assetOverflow,
  type OverflowMode,
  withOverflowAccounts,
  type Asset,
  type Period,
  type TotalRow,
} from "./engine/portfolio";
import {
  lastCalendarMonth,
  readPeriod,
  toYearMonth,
} from "./engine/planInputs";

import { ArrowDown, ArrowUp, Plus, Undo2, Redo2 } from "lucide-react";
import YearMonthField from "./YearMonthField";

import type { Projection } from "./engine/results";
import { timeline } from "./insights";
import { monthlyWithdrawals } from "./withdrawalDisplay";
import {
  AssetComparison,
  Calendar,
  GoalSolver,
  Inflation,
  Yearly,
} from "./AnalysisViews";

type MonthlyDisplay = {
  open: boolean;
  year: number;
  view: "balance" | "cost" | "payments" | "withdrawals";
  withdrawalYear?: string;
};

function MonthlyTable({
  result,
  assetId,
  rows,
  display,
  onDisplay,
}: {
  result: Projection;
  assetId?: string;
  rows: (TotalRow & { annualPercent?: Decimal })[];
  display: MonthlyDisplay;
  onDisplay: (patch: Partial<MonthlyDisplay>) => void;
}) {
  const withRate = rows[0]?.annualPercent !== undefined;
  const { year: selectedYear, open } = display;
  const withdrawals = useMemo(
    () => (open ? monthlyWithdrawals(result, assetId) : []),
    [result, assetId, open],
  );
  const view =
    display.view === "withdrawals" && !withdrawals.length
      ? "balance"
      : display.view;
  const years = [...new Set(withdrawals.map((r) => r.year))];
  const selected =
    display.withdrawalYear && years.includes(display.withdrawalYear)
      ? display.withdrawalYear
      : years[0];
  const outflows = withdrawals.filter((r) => r.year === selected);
  const views = [
    ["balance", "評価額"],
    ["cost", "元本・税額"],
    ["payments", withRate ? "入金・年利" : "入金"],
    ["withdrawals", "取り崩し"],
  ] as const;
  const yearCount = Math.ceil(rows.length / 12);
  const year = Math.min(selectedYear, yearCount);
  const visible = rows.slice((year - 1) * 12, year * 12);
  return (
    <details className="monthly-disclosure" open={open}>
      <summary
        onClick={(event) => {
          event.preventDefault();
          onDisplay({ open: !open });
        }}
      >
        月ごとの明細を見る
      </summary>
      <div className="monthly-options">
        {view === "withdrawals" && years.length > 1 && (
          <label className="year-select">
            取り崩し年
            <select
              value={selected}
              onChange={(e) => onDisplay({ withdrawalYear: e.target.value })}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}年
                </option>
              ))}
            </select>
          </label>
        )}
        {view !== "withdrawals" && yearCount > 1 && (
          <label className="year-select">
            表示する年
            <select
              value={year}
              onChange={(event) =>
                onDisplay({ year: Number(event.target.value) })
              }
            >
              {Array.from({ length: yearCount }, (_, index) => (
                <option key={index} value={index + 1}>
                  {index + 1}年目
                </option>
              ))}
            </select>
          </label>
        )}
        <div
          className={
            "segments monthly-switch" +
            (withdrawals.length ? " with-withdrawals" : "")
          }
          role="group"
          aria-label="明細の表示項目"
        >
          {views
            .filter(([key]) => key !== "withdrawals" || withdrawals.length)
            .map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={() => onDisplay({ view: key })}
              >
                {label}
              </button>
            ))}
        </div>
      </div>
      <div
        className="monthly-table"
        role="region"
        aria-label="月次明細"
        data-view={view}
      >
        {view === "withdrawals" ? (
          <>
            {outflows.some((r) => r.month > result.yearMonth) && (
              <p className="hint">
                {result.yearMonth}の運用終了後は積立なし・年利0％です。
              </p>
            )}
            {outflows.some((r) => r.transfer) && (
              <p className="hint">手取りには現金・預金に移した分も含みます。</p>
            )}
            <table>
              <thead>
                <tr>
                  <th scope="col">年月</th>
                  <th scope="col">売却・出金</th>
                  <th scope="col">税額</th>
                  <th scope="col">手取り</th>
                </tr>
              </thead>
              <tbody>
                {outflows.map((r) => (
                  <tr key={r.month}>
                    <th scope="row">{r.month}</th>
                    <td>{yen(r.gross)}</td>
                    <td>{yen(r.tax)}</td>
                    <td className="net-paid">{yen(r.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">年月</th>
                {withRate && (
                  <th scope="col" className="payments">
                    年利
                  </th>
                )}
                <th scope="col" className="payments">
                  積立額
                </th>
                <th scope="col" className="payments">
                  一括投資
                </th>
                <th scope="col" className="cost">
                  累計投資元本
                </th>
                <th scope="col" className="balance">
                  月末評価額<small>税引前</small>
                </th>
                <th scope="col" className="balance">
                  月末評価額<small>税引後</small>
                </th>
                <th scope="col" className="cost">
                  累計納税額
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.yearMonth}>
                  <th scope="row">
                    <time dateTime={row.yearMonth}>{row.yearMonth}</time>
                  </th>
                  {withRate && (
                    <td className="payments">
                      {row.annualPercent && formatRate(row.annualPercent)}%
                    </td>
                  )}
                  <td className="payments">{yen(row.contribution)}</td>
                  <td className="payments">{yen(row.lumpSum)}</td>
                  <td className="cost">{yen(row.principal)}</td>
                  <td className="balance">{yen(row.balance)}</td>
                  <td className="balance">{yen(row.afterTax)}</td>
                  <td className="cost">{yen(row.tax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </details>
  );
}

function BalanceDetails({ result }: { result: Projection }) {
  return (
    <section className="panel reporting">
      <Breakdown result={result} showHeading={false} />
      <details>
        <summary>資産別の内訳</summary>
        <div
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="資産別内訳"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">資産名・口座</th>
                <th scope="col">保有分の取得額</th>
                <th scope="col">評価額（税引前）</th>
                <th scope="col">評価額（税引後）</th>
                <th scope="col">含み損益</th>
                <th scope="col">累計実現損益</th>
                <th scope="col">累計投資元本</th>
                <th scope="col">運用損益（税引前）</th>
                <th scope="col">累計納税額</th>
              </tr>
            </thead>
            <tbody>
              {result.assets.map((asset) => (
                <tr key={asset.id}>
                  <th scope="row">
                    {asset.name}
                    <small>{asset.account}</small>
                  </th>
                  <td>{yen(asset.basis)}</td>
                  <td>{yen(asset.balance)}</td>
                  <td>{yen(asset.afterTax)}</td>
                  <td>{yen(asset.balance.minus(asset.basis))}</td>
                  <td>{yen(asset.realized)}</td>
                  <td>{yen(asset.principal)}</td>
                  <td>{yen(asset.gain)}</td>
                  <td>{yen(asset.tax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="hint">
          {result.tax.gt(0) && result.balance.gt(result.afterTax) && (
            <>
              納税済みの分だけを引いた運用損益は
              {yen(result.gain.minus(result.tax))}です。
            </>
          )}
          総額は合計後に四捨五入しています。
        </p>
      </details>
    </section>
  );
}

function Simulator({ store }: { store: ReturnType<typeof usePlanLibrary> }) {
  const {
    period: input,
    assets,
    goal,
    withdrawals,
    nisaOpening,
    autoLimitNisa,
    taxableOverflow,
    growthOverflow,
    regularOverflow,
  } = store.plan;
  const { displayOrder } = store.plan;
  const display = useMemo(() => {
    if (!displayOrder?.length) return assets;
    const order = new Map(displayOrder.map((id, i) => [id, i]));
    return [...assets].sort(
      (a, b) =>
        (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size),
    );
  }, [assets, displayOrder]);
  const mode = overflowMode(store.plan);
  function setAssets(f: (previous: Asset[]) => Asset[]) {
    store.edit((p) => ({ ...p, assets: f(p.assets) }));
  }
  const [detailId, setDetailId] = useState("");
  const [net, setNet] = useState(!!goal.yen && goal.basis === "afterTax");
  const [transactionMonth, setTransactionMonth] = useState("");
  function showTransactions(month: string) {
    setTransactionMonth(month);
    document.getElementById("transactions")?.focus();
  }
  function setOverflow(id: string, value: OverflowMode) {
    setAssets((items) =>
      items.map((a) => (a.id === id ? { ...a, overflow: value } : a)),
    );
  }
  // 入力中に試算が一時的に非表示になっても、見ていた明細に戻す。
  // 税率などの入力途中で結果を再表示しても集計方法を保つ。
  const [allocation, setAllocation] = useState(defaultAllocation);
  const [monthly, setMonthly] = useState<MonthlyDisplay>({
    open: false,
    year: 1,
    view: "balance",
  });
  const hasNisa = assets.some((a) => nisaBucket(a.account));
  const calculated = useMemo(
    () =>
      calculatePortfolio(input, assets, {
        projectWithdrawals: true,
        withdrawals,
        autoLimitNisa,
        taxableOverflow,
        growthOverflow,
        regularOverflow,
        nisaOpening: hasNisa ? nisaOpening : undefined,
      }),
    [
      input,
      assets,
      withdrawals,
      hasNisa,
      nisaOpening,
      autoLimitNisa,
      taxableOverflow,
      growthOverflow,
      regularOverflow,
    ],
  );
  // 表示順だけを変更する場合は再計算しない。売買の優先順位と残高は登録時のIDで維持する。
  const availableAssets = useMemo(
    () =>
      withOverflowAccounts(
        display,
        mode,
        calculated.ok ? calculated.assets : undefined,
      ),
    [display, mode, calculated],
  );
  const result = useMemo(() => {
    if (!calculated.ok || display === assets) return calculated;
    const byId = new Map(calculated.assets.map((a) => [a.id, a]));
    return {
      ...calculated,
      assets: availableAssets.map((a) => byId.get(a.id)!),
    };
  }, [calculated, display, assets, availableAssets]);
  const errors = result.ok ? {} : result.shared;
  const [editingYears, setEditingYears] = useState(false);
  useEffect(() => {
    if (!editingYears || input.years.trim()) return;
    const timer = window.setTimeout(() => setEditingYears(false), 800);
    return () => window.clearTimeout(timer);
  }, [editingYears, input.years]);
  const durationError =
    editingYears && !input.years.trim() ? undefined : errors.duration;
  const extraMonths = Number(input.months.normalize("NFKC"));
  const monthValid =
    /^\d+$/.test(input.months.normalize("NFKC").trim()) && extraMonths <= 11;
  const fixedMonths =
    Number(input.years.normalize("NFKC")) === 100 &&
    monthValid &&
    extraMonths === 0;
  const [range, setRange] = useState({ from: "", until: "" });
  const last = result.ok
    ? (result.extension?.rows.at(-1)?.yearMonth ?? result.yearMonth)
    : "";
  const canZoom =
    result.ok && result.rows.length + (result.extension?.rows.length ?? 0) > 12;
  const from =
    canZoom && range.from >= input.startMonth && range.from <= last
      ? range.from
      : input.startMonth;
  const until =
    canZoom && range.until >= from && range.until <= last ? range.until : last;
  const events = useMemo(
    () =>
      result.ok ? timeline(store.plan).filter((e) => e.month <= last) : [],
    [result, store.plan, last],
  );
  const trend = useMemo(
    () =>
      result.ok
        ? buildTrend(result, detailId, net, {
            from,
            until,
            calendar: events,
            goal,
          })
        : null,
    [result, detailId, net, from, until, events, goal],
  );
  const { end } = readPeriod(input.startMonth, input.years, input.months);
  const firstStep =
    result.ok &&
    trend?.axis.empty &&
    assets.length === 1 &&
    !withdrawals.length &&
    !assets[0]!.events.length &&
    !result.nisaAdjustments.length &&
    !result.cashPurchases.length;
  const [previous, setPrevious] = useState<{
    result: Projection;
    trend: Trend;
  } | null>(null);
  if (result.ok && trend && previous?.trend !== trend && !firstStep)
    setPrevious({ result, trend });
  if (firstStep && previous) setPrevious(null);
  const pendingWithdrawal =
    !result.ok && result.withdrawal?.amount
      ? withdrawals.find(
          (r) => !r.value.trim() && r.id === result.withdrawal?.id,
        )
      : null;
  const canTryExample =
    firstStep &&
    assets[0]!.account === "課税口座" &&
    assets[0]!.initialCostYen === undefined &&
    Number(assets[0]!.annualPercent) === 0 &&
    input.years === "1" &&
    input.months === "0" &&
    !goal.yen;
  function tryExample() {
    store.endFieldEdit();
    store.edit((p) => ({
      ...p,
      period: { ...p.period, years: "20", months: "0" },
      assets: p.assets.map((a) => ({
        ...a,
        monthlyYen: "30000",
        annualPercent: "5.0",
      })),
    }));
    document.getElementById("results")?.scrollIntoView();
  }
  const endMonth =
    end !== null && end <= lastCalendarMonth ? toYearMonth(end) : undefined;
  function update<K extends keyof Period>(key: K, value: Period[K]) {
    const year = input.startMonth.slice(0, 4);
    if (key === "startMonth" && value.slice(0, 4) !== year) {
      const next = resetAnnualOpening(nisaOpening);
      if (next !== nisaOpening) {
        if (
          !window.confirm(
            `開始年を${value.slice(0, 4)}年に変更し、${year}年のNISA購入額・売却分の取得額をリセットしますか？ 計画外の保有分は残ります。`,
          )
        )
          return;
        store.edit((p) => ({
          ...p,
          period: { ...p.period, startMonth: value },
          nisaOpening: next,
        }));
        return;
      }
    }
    store.edit((p) => ({ ...p, period: { ...p.period, [key]: value } }));
  }

  const [editingAsset, setEditingAsset] = useState<string | null>(null);
  const activeAsset =
    assets.some((a) => a.id === editingAsset) || editingAsset === ""
      ? editingAsset
      : assets[0]?.id;
  function moveAsset(i: number, delta: number) {
    const ids = display.map((a) => a.id);
    ids.splice(i + delta, 0, ...ids.splice(i, 1));
    store.edit((p) => ({ ...p, displayOrder: ids }));
  }
  function addAsset(source?: Asset) {
    const asset = source
      ? {
          ...source,
          id: crypto.randomUUID(),
          name: source.name + " のコピー",
          events: source.events.map((e) => ({ ...e, id: crypto.randomUUID() })),
        }
      : { ...newAsset(assets.length + 1), overflow: "skip" as const };
    setEditingAsset(asset.id);
    setAssets((previous) => [...previous, asset]);
    requestAnimationFrame(() =>
      document.getElementById(asset.id + "-name")?.focus(),
    );
  }
  function splitPurchase(source: Asset, eventId: string) {
    const event = source.events.find((e) => e.id === eventId);
    if (!event || (event.kind !== "lumpSum" && event.kind !== "taxableLumpSum"))
      return;
    const policy = assetOverflow(source, mode);
    const bonus = nisaBucket(source.account) === "regular";
    const taxable = event.kind === "taxableLumpSum";
    if (
      withdrawals.length &&
      !window.confirm(
        "分けた資産は、登録済みの取り崩し対象に含まれません。必要に応じて取り崩す資産を追加してください。分けますか？",
      )
    )
      return;
    const separate: Asset = {
      ...newAsset(assets.length + 1),
      name: source.name + "（" + event.month + " 一括分）",
      account: taxable ? "課税口座" : bonus ? "NISA成長投資枠" : source.account,
      annualPercent: source.annualPercent,
      category: source.category,
      customCategory: source.customCategory,
      taxPercent: source.taxPercent,
      fundingCashId: source.fundingCashId,
      overflow:
        bonus && policy.startsWith("growth")
          ? policy.endsWith("-taxable")
            ? "taxable"
            : "skip"
          : policy,
      events: [{ ...event, kind: "lumpSum", growthPurchase: undefined }],
    };
    // 既存の積立・取り崩しは元の資産に残し、一括注文だけを移す。
    setAssets((prev) =>
      prev.flatMap((a) =>
        a.id === source.id
          ? [
              { ...a, events: a.events.filter((e) => e.id !== eventId) },
              separate,
            ]
          : [a],
      ),
    );
    setEditingAsset(separate.id);
    requestAnimationFrame(() => {
      const field = document.getElementById(
        separate.id + "-rate",
      ) as HTMLInputElement | null;
      field?.focus();
      field?.select();
    });
  }
  function reset() {
    if (
      !window.confirm(
        "この計画の資産・取り崩し・目標などの入力をすべて消して初期状態に戻しますか？ 以前の保存データは残ります。",
      )
    )
      return;
    store.endFieldEdit();
    store.edit((p) => ({ ...newPlan(p.name), id: p.id }));
    setDetailId("");
    setTransactionMonth("");
    setNet(false);
    setRange({ from: "", until: "" });
    setMonthly({ open: false, year: 1, view: "balance" });
    setAllocation(defaultAllocation);

    setEditingAsset(null);
    window.scrollTo({ top: 0 });
  }
  const single = assets.length === 1;
  const addButton = (
    <button className="text-button" type="button" onClick={() => addAsset()}>
      <Plus />
      資産を追加
    </button>
  );
  const backToResults = (
    <a className="mobile-link" href="#results">
      <ArrowDown />
      試算結果
    </a>
  );
  const periodFields = (
    <>
      <fieldset className="duration">
        <legend>運用期間</legend>
        <div className="date-inputs">
          <label className="unit-input">
            <input
              type="text"
              inputMode="numeric"
              aria-label="運用期間の年"
              value={input.years}
              aria-invalid={monthValid && !!durationError}
              aria-describedby={
                monthValid && durationError ? "duration-error" : undefined
              }
              onFocus={() => setEditingYears(true)}
              onBlur={() => setEditingYears(false)}
              onChange={(e) => {
                setEditingYears(true);
                update("years", e.target.value);
              }}
            />
            <span>年</span>
          </label>
          {fixedMonths ? (
            <span className="fixed-date">0か月</span>
          ) : (
            <select
              aria-label="運用期間の月数"
              value={monthValid ? extraMonths : ""}
              aria-invalid={!monthValid}
              onChange={(e) => update("months", e.target.value)}
            >
              {!monthValid && (
                <option value="" disabled>
                  月数
                </option>
              )}
              {Array.from({ length: 12 }, (_, m) => (
                <option key={m} value={m}>
                  {m}か月
                </option>
              ))}
            </select>
          )}
        </div>
      </fieldset>
      {durationError ? (
        <p id="duration-error" className="error duration-error" role="alert">
          {durationError}
        </p>
      ) : null}
    </>
  );
  const startField = (
    <YearMonthField
      label="運用開始年月"
      value={input.startMonth}
      onChange={(v) => update("startMonth", v)}
      error={errors.startMonth}
    />
  );
  const timingFields = (
    <>
      <fieldset className="timing">
        <legend>
          積立・一括投資<span>の時期</span>
        </legend>
        <div className="segments">
          <label>
            <input
              type="radio"
              name="timing"
              checked={input.timing === "start"}
              onChange={() => update("timing", "start")}
            />
            月初
          </label>
          <label>
            <input
              type="radio"
              name="timing"
              checked={input.timing === "end"}
              onChange={() => update("timing", "end")}
            />
            月末
          </label>
        </div>
      </fieldset>
      <p className="hint timing-note">
        {input.timing === "start"
          ? "購入した月から運用します。"
          : "購入の翌月から運用します。"}
      </p>
    </>
  );
  const openingFields = hasNisa && (
    <NisaOpeningEditor
      startMonth={input.startMonth}
      value={nisaOpening}
      onChange={(value) => store.edit((p) => ({ ...p, nisaOpening: value }))}
    />
  );
  function nisaOptions(asset: Asset) {
    const bucket = nisaBucket(asset.account);
    if (!bucket) return null;
    const hasRegular = bucket === "regular",
      hasGrowth = bucket === "growth";
    const policy = assetOverflow(asset, mode);
    return (
      <div className="nisa-options">
        <label className="stack nisa-option">
          NISA枠を超えた分
          <select
            aria-label="NISA枠を超えた分"
            value={policy}
            onChange={(e) =>
              setOverflow(asset.id, e.target.value as OverflowMode)
            }
          >
            <option value="skip">購入を見送る</option>
            {hasRegular && (
              <>
                <option value="growth">成長投資枠 → 残りは見送り</option>
                <option value="growth-taxable">
                  成長投資枠 → 残りは課税口座
                </option>
              </>
            )}
            {hasGrowth && (
              <>
                <option value="regular">つみたて投資枠 → 残りは見送り</option>
                <option value="regular-taxable">
                  つみたて投資枠 → 残りは課税口座
                </option>
              </>
            )}
            <option value="taxable">直接、課税口座で購入</option>
            <option value="strict">試算を止めて確認する</option>
          </select>
        </label>
        {policy.startsWith("regular") && (
          <p className="hint">
            両枠の対象商品を想定し、成長枠を超えた定期積立だけをつみたて枠で購入します。一括投資は対象外です。
          </p>
        )}
        {policy.startsWith("growth") && (
          <p className="hint">
            両枠の対象商品を想定し、つみたて枠に入りきらない積立分を成長枠で買います。
          </p>
        )}
      </div>
    );
  }
  return (
    <>
      <PlanManager
        onReset={reset}
        store={store}
        result={result.ok ? result : undefined}
      />
      <main
        className="page-width"
        onBlur={store.endFieldEdit}
        onClickCapture={(e) => {
          // 固定見出しを閉じて元の位置が画面外に戻ったときだけ、見出しを表示する。
          if (!(e.target instanceof Element)) return;
          const heading = e.target.closest("details[open] > summary");
          if (!heading) return;
          requestAnimationFrame(() => {
            if (
              heading.isConnected &&
              !heading.parentElement?.hasAttribute("open") &&
              heading.getBoundingClientRect().top < 0
            ) {
              heading.scrollIntoView({ block: "nearest", behavior: "instant" });
            }
          });
        }}
        onPointerDownCapture={(e) => {
          // 入力を離れた瞬間にエラー行が増えても、押し始めた見出しでクリックを受け取る。
          if (
            e.button !== 0 ||
            !e.isPrimary ||
            !(document.activeElement instanceof HTMLInputElement) ||
            !(e.target instanceof Element)
          )
            return;
          e.target
            .closest("summary, .editor-row > button")
            ?.setPointerCapture(e.pointerId);
        }}
      >
        <div className="workspace">
          <div className="controls" id="inputs">
            <div className="edit-actions">
              {store.library.plans.length > 1 && (
                <label className="switch-plan">
                  プラン{" "}
                  <select
                    aria-label="編集中のプラン"
                    value={store.plan.id}
                    disabled={store.failure}
                    onChange={(e) => {
                      const activeId = e.target.value;
                      store.change((lib) => ({ ...lib, activeId }));
                    }}
                  >
                    {store.library.plans.map((p, i) => (
                      <option value={p.id} key={p.id}>
                        {i + 1}. {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                disabled={!store.canUndo}
                onClick={store.undo}
              >
                <Undo2 />
                1つ前に戻す
              </button>
              <button
                type="button"
                title="戻した操作をもう一度適用します"
                disabled={!store.canRedo}
                onClick={store.redo}
              >
                <Redo2 />
                やり直す
              </button>
            </div>
            {!single && (
              <section
                className="panel conditions"
                aria-labelledby="conditions"
              >
                <div className="panel-heading">
                  <h2 id="conditions">共通の運用条件</h2>
                  {backToResults}
                </div>
                {periodFields}
                {startField}
                {timingFields}
                {openingFields}
              </section>
            )}
            <section className="panel assets" aria-labelledby="assets-heading">
              <div className="panel-heading">
                <h2 id="assets-heading">
                  {single ? "積立の設定" : "資産の設定"}
                </h2>
                {single ? backToResults : addButton}
              </div>
              {!single && (
                <>
                  <ContributionTotal assets={assets} />
                  <AssetList
                    assets={display}
                    active={activeAsset}
                    errors={result.ok ? undefined : result.errors}
                    select={setEditingAsset}
                  />
                </>
              )}
              {display.map((asset, index) => (
                <div
                  id={"asset-editor-" + index}
                  key={asset.id}
                  hidden={!single && activeAsset !== asset.id}
                >
                  <AssetEditor
                    asset={asset}
                    periodFields={single ? periodFields : undefined}
                    startField={single ? startField : undefined}
                    timingFields={single ? timingFields : undefined}
                    nisaOptions={nisaOptions(asset)}
                    nisaOpening={single ? openingFields : undefined}
                    onSplit={(id) => splitPurchase(asset, id)}
                    assets={availableAssets}
                    index={index}
                    position={index}
                    count={assets.length}
                    onCopy={() => addAsset(asset)}
                    onMove={(delta) => moveAsset(index, delta)}
                    startMonth={input.startMonth}
                    endMonth={endMonth}
                    errors={result.ok ? undefined : result.errors.get(asset.id)}
                    onEdit={(patch) =>
                      setAssets((previous) =>
                        previous.map((item) =>
                          item.id === asset.id ? { ...item, ...patch } : item,
                        ),
                      )
                    }
                    onRemove={
                      assets.length > 1
                        ? () => {
                            if (
                              window.confirm(
                                `「${asset.name}」とその予定を削除しますか？`,
                              )
                            ) {
                              store.edit((p) => ({
                                ...p,
                                assets: p.assets.filter(
                                  (item) => item.id !== asset.id,
                                ),
                                displayOrder: p.displayOrder?.filter(
                                  (id) => id !== asset.id,
                                ),
                              }));
                            }
                          }
                        : undefined
                    }
                  />
                </div>
              ))}

              {single && <div className="add-another">{addButton}</div>}
            </section>
            <WithdrawalEditor
              assets={availableAssets}
              rules={withdrawals}
              error={result.ok ? undefined : result.withdrawal}
              startMonth={input.startMonth}
              endMonth={endMonth}
              onChange={(value) =>
                store.edit((p) => ({ ...p, withdrawals: value }))
              }
            />

            <a href="#results" className="primary mobile-back">
              <ArrowDown />
              試算結果を見る
            </a>
          </div>
          {result.ok ? (
            trend && (
              <div className="results-stack">
                <div className="overview" id="results">
                  {!firstStep && (
                    <Summary
                      result={result}
                      withdrawals={withdrawals}
                      onDetail={showTransactions}
                    />
                  )}
                  <section
                    className="panel trend"
                    aria-label={firstStep ? "試算結果" : "資産推移"}
                  >
                    <ProjectionChart
                      result={result}
                      trend={trend}
                      onExample={canTryExample ? tryExample : undefined}
                      onStart={
                        firstStep
                          ? () =>
                              document.getElementById("first-monthly")?.focus()
                          : undefined
                      }
                      onAsset={setDetailId}
                      onNet={setNet}
                    />
                    {!firstStep && (
                      <KeyFigures result={result} asset={trend.selected} />
                    )}
                    <GoalCard
                      result={result}
                      goal={goal}
                      onGoal={(goal) => {
                        store.edit((p) => ({ ...p, goal }));
                        if (goal.yen) {
                          setDetailId("");
                          setNet(goal.basis === "afterTax");
                        }
                      }}
                    >
                      <GoalSolver
                        plan={store.plan}
                        result={result}
                        apply={(id, n) =>
                          setAssets((prev) =>
                            prev.map((a) =>
                              a.id === id ? { ...a, monthlyYen: String(n) } : a,
                            ),
                          )
                        }
                      />
                    </GoalCard>
                    {!firstStep && (
                      <>
                        {canZoom && (
                          <details className="chart-range">
                            <summary>
                              グラフの表示期間
                              {from !== input.startMonth || until !== last
                                ? "（" + from + " 〜 " + until + "）"
                                : ""}
                            </summary>
                            <YearMonthField
                              label="グラフ開始年月"
                              min={input.startMonth}
                              max={last}
                              value={from}
                              onChange={(v) =>
                                setRange({
                                  from: v,
                                  until: v > until ? last : until,
                                })
                              }
                            />
                            <YearMonthField
                              label="グラフ終了年月"
                              min={from}
                              max={last}
                              value={until}
                              onChange={(v) => setRange({ from, until: v })}
                            />
                            <button
                              className="text-button"
                              type="button"
                              onClick={() => setRange({ from: "", until: "" })}
                            >
                              全期間に戻す
                            </button>
                          </details>
                        )}
                        <MonthlyTable
                          result={result}
                          assetId={trend.selected?.id}
                          display={monthly}
                          onDisplay={(patch) =>
                            setMonthly((previous) => ({
                              ...previous,
                              ...patch,
                            }))
                          }
                          rows={
                            result.assets.length === 1
                              ? result.assets[0]!.rows
                              : (trend.selected?.rows ?? result.rows)
                          }
                        />
                        {(result.rows.length > 1 || result.nisa.length > 0) && (
                          <Yearly result={result} asset={trend.selected} />
                        )}
                        <Calendar items={events} />
                      </>
                    )}
                  </section>
                  <a className="mobile-link edit-jump" href="#inputs">
                    条件を編集
                    <ArrowUp />
                  </a>
                </div>
                <div className="report">
                  {(result.records.length > 0 ||
                    result.cashPurchases.length > 0 ||
                    result.nisa.length > 0) && (
                    <section
                      id="transactions"
                      tabIndex={-1}
                      className="panel transactions"
                      aria-label="取引明細"
                    >
                      <SettlementDetails
                        result={result}
                        selected={transactionMonth}
                        onSelect={setTransactionMonth}
                      />
                    </section>
                  )}
                  {!firstStep && (
                    <div className="more-details">
                      {result.assets.length > 1 && (
                        <details open={allocation.open}>
                          <summary
                            onClick={(e) => {
                              e.preventDefault();
                              setAllocation((prev) => ({
                                ...prev,
                                open: !prev.open,
                              }));
                            }}
                          >
                            資産構成比
                          </summary>
                          <Allocation
                            result={result}
                            display={allocation}
                            onDisplay={setAllocation}
                          />
                        </details>
                      )}
                      <AssetComparison result={result} />
                      <details>
                        <summary>試算の内訳</summary>
                        <BalanceDetails result={result} />
                        <Inflation
                          plan={store.plan}
                          result={result}
                          onChange={(inflation) =>
                            store.edit((p) => ({ ...p, inflation }))
                          }
                        />
                      </details>
                    </div>
                  )}
                  <section className="panel references">
                    <PolicyDetails />
                  </section>
                </div>
              </div>
            )
          ) : (
            <section className="invalid-result" id="results">
              {result.errors.size === 0 &&
              !result.withdrawal &&
              !errors.duration &&
              !errors.startMonth ? (
                <>
                  <p role="alert" className="error">
                    {result.message}
                  </p>
                  {result.nisaOverflow && (
                    <button
                      className="secondary nisa-option"
                      type="button"
                      onClick={() => setOverflow(result.nisaAssetId!, "skip")}
                    >
                      残り枠に合わせて購入額を調整する
                    </button>
                  )}
                </>
              ) : (
                <div className="result-pending" role="status">
                  {result.withdrawal && !pendingWithdrawal ? (
                    <>
                      {result.message}{" "}
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          const field = document.getElementById(
                            "withdraw-" + result.withdrawal!.id,
                          );
                          field
                            ?.closest(".editor-row")
                            ?.querySelector<HTMLButtonElement>(
                              'button[aria-expanded="false"]',
                            )
                            ?.click();
                          requestAnimationFrame(() => {
                            field?.focus({ preventScroll: true });
                            field
                              ?.closest("fieldset")
                              ?.scrollIntoView({ block: "center" });
                          });
                        }}
                      >
                        取り崩しを修正
                      </button>
                    </>
                  ) : pendingWithdrawal ? (
                    (pendingWithdrawal.kind === "rate"
                      ? "年間取り崩し率"
                      : pendingWithdrawal.unit === "net"
                        ? "手取り額"
                        : "売却額") + "を入力してください。"
                  ) : (
                    "入力を確認すると試算が更新されます。"
                  )}
                </div>
              )}
              {previous && (
                <>
                  <p className="stale-label">
                    前回の試算です。現在の入力は反映されていません。
                  </p>
                  <div className="last-result" inert aria-hidden="true">
                    <Summary result={previous.result} />
                    <div className="trend">
                      <TrendChart trend={previous.trend} />
                      <KeyFigures
                        result={previous.result}
                        asset={previous.trend.selected}
                      />
                    </div>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
        <p className="note">
          将来の運用成果を保証するものではありません。税額は概算です。{" "}
          <a href="./guide.html#change">積立額を途中で変える試算例と計算方法</a>
        </p>
      </main>
      {result.ok && trend && (
        <PrintReport
          plan={{ ...store.plan, assets: display }}
          result={result}
          trend={trend}
        />
      )}
    </>
  );
}

export default function App() {
  const store = usePlanLibrary();
  return <Simulator key={store.plan.id} store={store} />;
}
