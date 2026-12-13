import { useEffect, useMemo, useState } from "react";
import type { Decimal } from "decimal.js";
import EditorRow, { amountLabel } from "./EditorRow";
import AssetEditor from "./AssetEditor";
import NisaOpeningEditor from "./NisaOpeningEditor";
import WithdrawalEditor from "./WithdrawalEditor";
import SettlementDetails, { PolicyDetails } from "./SettlementDetails";
import ProjectionChart, { Allocation, GoalCard } from "./ProjectionChart";
import { nisaBucket } from "./engine/nisa";
import { newAsset, newPlan } from "./plans";
import { usePlanLibrary } from "./usePlanLibrary";
import PlanManager from "./PlanManager";
import PrintReport from "./PrintReport";
import { Summary, Breakdown, KeyFigures } from "./ResultSummary";
import { buildTrend } from "./trend";
import { formatRate, yen } from "./settlementDisplay";
import {
  calculatePortfolio,
  overflowMode,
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

import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import YearMonthField, { japaneseMonth } from "./YearMonthField";
import { RangeField } from "./InputFields";
import type { Projection } from "./engine/results";

type MonthlyDisplay = {
  open: boolean;
  year: number;
  view: "balance" | "cost" | "payments";
};

function MonthlyTable({
  rows,
  display,
  onDisplay,
}: {
  rows: (TotalRow & { annualPercent?: Decimal })[];
  display: MonthlyDisplay;
  onDisplay: (patch: Partial<MonthlyDisplay>) => void;
}) {
  const withRate = rows[0]?.annualPercent !== undefined;
  const { view, year: selectedYear, open } = display;
  const views = [
    ["balance", "評価額"],
    ["cost", "元本・税額"],
    ["payments", withRate ? "入金・年利" : "入金"],
  ] as const;
  const yearCount = Math.ceil(rows.length / 12);
  const year = Math.min(selectedYear, yearCount);
  const visible = rows.slice((year - 1) * 12, year * 12);
  return (
    <details
      className="monthly-disclosure"
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (next !== open) onDisplay({ open: next });
      }}
    >
      <summary>月ごとの明細を見る</summary>
      <div className="monthly-options">
        {yearCount > 1 && (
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
          className="segments monthly-switch"
          role="group"
          aria-label="明細の表示項目"
        >
          {views.map(([key, label]) => (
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
      </div>
    </details>
  );
}

function BalanceDetails({ result }: { result: Projection }) {
  return (
    <section className="panel reporting">
      <Breakdown result={result} />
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

// スマホで編集中にグラフが消えても、入力欄の位置を保つ。無効な条件で古い金額は表示しない。
function rememberOverview(node: HTMLDivElement | null) {
  if (!node) return;
  const workspace = node.closest<HTMLElement>(".workspace");
  const observer = new ResizeObserver(() => {
    workspace?.style.setProperty("--overview-height", node.offsetHeight + "px");
  });
  observer.observe(node);
  return () => observer.disconnect();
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
  } = store.plan;
  const mode = overflowMode(store.plan);
  const hasRegular = assets.some((a) => nisaBucket(a.account) === "regular");
  const availableAssets = withOverflowAccounts(assets, mode);
  function setAssets(f: (previous: Asset[]) => Asset[]) {
    store.edit((p) => ({ ...p, assets: f(p.assets) }));
  }
  const [detailId, setDetailId] = useState("");
  const [net, setNet] = useState(false);
  const [transactionMonth, setTransactionMonth] = useState("");
  function showTransactions(month: string) {
    setTransactionMonth(month);
    document.getElementById("transactions")?.focus();
  }
  function setOverflow(value: string) {
    store.edit((p) => ({
      ...p,
      autoLimitNisa: value !== "strict",
      taxableOverflow: value === "taxable",
      growthOverflow: value === "growth",
    }));
  }
  // 入力中に試算が一時的に非表示になっても、見ていた明細に戻す。
  const [monthly, setMonthly] = useState<MonthlyDisplay>({
    open: false,
    year: 1,
    view: "balance",
  });
  const hasNisa = assets.some((a) => nisaBucket(a.account));
  const result = useMemo(
    () =>
      calculatePortfolio(input, assets, {
        withdrawals,
        autoLimitNisa,
        taxableOverflow,
        growthOverflow,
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
    ],
  );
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
  const trend = useMemo(
    () => (result.ok ? buildTrend(result, detailId, net) : null),
    [result, detailId, net],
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
    store.edit((p) => ({ ...p, period: { ...p.period, [key]: value } }));
  }

  const [editingAsset, setEditingAsset] = useState<string | null>(null);
  const activeAsset =
    assets.some((a) => a.id === editingAsset) || editingAsset === ""
      ? editingAsset
      : assets[0]?.id;
  function addAsset() {
    const asset = newAsset(assets.length + 1);
    setEditingAsset(asset.id);
    setAssets((previous) => [...previous, asset]);
    requestAnimationFrame(() =>
      document.getElementById(asset.id + "-name")?.focus(),
    );
  }
  function reset() {
    if (
      !window.confirm(
        "この計画の資産・取り崩し・目標などの入力をすべて消して初期状態に戻しますか？ 以前の保存データは残ります。",
      )
    )
      return;
    store.endFieldEdit();
    store.edit((p) => ({ ...newPlan(), id: p.id }));
    setDetailId("");
    setTransactionMonth("");
    setNet(false);
    setMonthly({ open: false, year: 1, view: "balance" });

    setEditingAsset(null);
    window.scrollTo({ top: 0 });
  }
  return (
    <>
      <PlanManager
        onReset={reset}
        store={store}
        result={result.ok ? result : undefined}
      />
      <main className="page-width" onBlur={store.endFieldEdit}>
        <div className="workspace">
          <div className="controls" id="inputs">
            <section className="panel conditions" aria-labelledby="conditions">
              <div className="panel-heading">
                <h2 id="conditions">運用条件</h2>
                <a className="mobile-link" href="#results">
                  <ArrowUp />
                  試算結果
                </a>
              </div>
              <YearMonthField
                label="運用開始年月"
                value={input.startMonth}
                onChange={(v) => update("startMonth", v)}
                error={errors.startMonth}
              />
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
                        monthValid && durationError
                          ? "duration-error"
                          : undefined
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
              <RangeField
                label="運用年数を調整"
                min={Number(input.months) ? 0 : 1}
                max={Number(input.months) ? 99 : 100}
                value={
                  input.years.trim()
                    ? Number(input.years.normalize("NFKC"))
                    : NaN
                }
                unit="年"
                step={1}
                onChange={(v) => update("years", String(v))}
              />
              {durationError ? (
                <p
                  id="duration-error"
                  className="error duration-error"
                  role="alert"
                >
                  {durationError}
                </p>
              ) : (
                endMonth && (
                  <p className="until">運用終了 {japaneseMonth(endMonth)}</p>
                )
              )}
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
            </section>
            <section className="panel assets" aria-labelledby="assets-heading">
              <div className="panel-heading">
                <h2 id="assets-heading">資産の設定</h2>
                <button
                  className="text-button"
                  type="button"
                  onClick={addAsset}
                >
                  <Plus />
                  資産を追加
                </button>
              </div>
              {firstStep && (
                <p className="hint start-hint">
                  まずは毎月の積立額と想定年利を入力してください。
                </p>
              )}
              {assets.map((asset, index) => (
                <EditorRow
                  key={asset.id}
                  single={assets.length === 1}
                  open={asset.id === activeAsset}
                  toggle={() =>
                    setEditingAsset(activeAsset === asset.id ? "" : asset.id)
                  }
                  invalid={!result.ok && result.errors.has(asset.id)}
                  title={
                    <>
                      {index + 1}. {asset.name || "名前未入力"}・{asset.account}
                    </>
                  }
                  detail={
                    amountLabel(asset.initialYen) +
                    " ／ 毎月" +
                    amountLabel(asset.monthlyYen) +
                    (asset.account === "現金"
                      ? ""
                      : " ／ 年" + (asset.annualPercent || "―") + "%") +
                    (asset.events.length
                      ? " ／ 予定" + asset.events.length + "件"
                      : "")
                  }
                >
                  <AssetEditor
                    asset={asset}
                    assets={availableAssets}
                    index={index}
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
                              setAssets((previous) =>
                                previous.filter((item) => item.id !== asset.id),
                              );
                            }
                          }
                        : undefined
                    }
                  />
                </EditorRow>
              ))}

              {hasNisa && (
                <>
                  <label className="stack nisa-option">
                    NISA枠を超えた分
                    <select
                      value={mode === "growth" && !hasRegular ? "skip" : mode}
                      onChange={(e) => setOverflow(e.target.value)}
                    >
                      <option value="skip">購入を見送る</option>
                      {hasRegular && (
                        <option value="growth">成長投資枠で購入する</option>
                      )}
                      <option value="taxable">課税口座で購入する</option>
                      <option value="strict">試算を止めて確認する</option>
                    </select>
                  </label>
                  {mode === "growth" && hasRegular && (
                    <p className="hint">
                      両方の枠で買える商品を想定し、つみたて投資枠を優先します。両枠を超えた分は見送ります。
                    </p>
                  )}
                  {mode === "taxable" && (
                    <p className="hint">
                      同じ年利で別の課税口座に積み立てます。取り崩しは「枠超過分」を指定できます。
                    </p>
                  )}
                  <NisaOpeningEditor
                    january={input.startMonth.endsWith("-01")}
                    value={nisaOpening}
                    onChange={(value) =>
                      store.edit((p) => ({ ...p, nisaOpening: value }))
                    }
                  />
                </>
              )}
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
              <ArrowUp />
              試算結果に戻る
            </a>
          </div>
          {result.ok ? (
            trend && (
              <div className="results-stack">
                <div className="overview" ref={rememberOverview}>
                  <Summary
                    result={result}
                    id="results"
                    onDetail={showTransactions}
                  />
                  <section className="panel trend" aria-label="資産推移">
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
                    <KeyFigures result={result} />
                    <MonthlyTable
                      display={monthly}
                      onDisplay={(patch) =>
                        setMonthly((previous) => ({ ...previous, ...patch }))
                      }
                      rows={
                        result.assets.length === 1
                          ? result.assets[0]!.rows
                          : (trend.selected?.rows ?? result.rows)
                      }
                    />
                  </section>
                  <a className="mobile-link edit-jump" href="#inputs">
                    条件を編集
                    <ArrowDown />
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
                  <div
                    className={result.assets.length > 1 ? "pair" : "goal-only"}
                  >
                    {result.assets.length > 1 && <Allocation result={result} />}
                    <GoalCard
                      result={result}
                      goal={goal}
                      onGoal={(goal) => store.edit((p) => ({ ...p, goal }))}
                    />
                  </div>
                  <BalanceDetails result={result} />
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
                      onClick={() => setOverflow("skip")}
                    >
                      残り枠に合わせて購入額を調整する
                    </button>
                  )}
                </>
              ) : (
                <div className="result-pending" role="status">
                  <span>入力を確認すると試算が更新されます</span>
                </div>
              )}
            </section>
          )}
        </div>
        <p className="note">
          想定利回りに基づく試算で、将来の運用成果を保証するものではありません。税額は概算です。
        </p>
      </main>
      {result.ok && trend && (
        <PrintReport plan={store.plan} result={result} trend={trend} />
      )}
    </>
  );
}

export default function App() {
  const store = usePlanLibrary();
  return <Simulator key={store.plan.id} store={store} />;
}
