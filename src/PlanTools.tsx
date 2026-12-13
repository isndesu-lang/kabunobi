import { useMemo, useState } from "react";
import type { usePlanLibrary } from "./usePlanLibrary";
import { appendPlans, copyPlan, newPlan } from "./plans";
import { calculatePortfolio } from "./engine/portfolio";
import type { Projection } from "./engine/results";
import { yen } from "./settlementDisplay";

export default function PlanTools({
  store,
  result,
  close,
}: {
  store: ReturnType<typeof usePlanLibrary>;
  result?: Projection;
  close: () => void;
}) {
  const { plan, library } = store;
  const others = library.plans.filter((p) => p.id !== plan.id);
  const [id, setId] = useState("");
  const [name, setName] = useState(plan.name);
  const [expanded, setExpanded] = useState(false);
  const other = others.find((p) => p.id === id) ?? others[0];
  const comparison = useMemo(
    () =>
      expanded && other
        ? calculatePortfolio(other.period, other.assets, other)
        : null,
    [expanded, other],
  );
  const common =
    comparison?.ok && result
      ? [result.yearMonth, comparison.yearMonth].sort()[0]!
      : "";
  const currentRow = result?.rows.find((r) => r.yearMonth === common);
  const otherRow = comparison?.ok
    ? comparison.rows.find((r) => r.yearMonth === common)
    : undefined;
  function create(copy: boolean) {
    const next = copy
      ? copyPlan(plan)
      : newPlan("プラン" + (library.plans.length + 1));
    store.change((lib) => appendPlans(lib, [next]));
    close();
  }
  return (
    <details
      className="plan-tools"
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>プランを保存・比較（{library.plans.length}件）</summary>
      <p>
        今のプランに自動保存します。条件を変えて比較するには、コピーを作って編集してください。
      </p>
      <fieldset disabled={store.failure} className="plan-tools-form">
        <label>
          編集中のプラン名
          <input
            type="text"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={!name.trim() || name.trim() === plan.name}
            onClick={() => store.edit((p) => ({ ...p, name: name.trim() }))}
          >
            名前を保存
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => create(true)}
          >
            コピーを作る
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => create(false)}
          >
            新規プラン
          </button>
        </div>
        {other && (
          <>
            <label>
              比較するプラン
              <select value={other.id} onChange={(e) => setId(e.target.value)}>
                {others.map((p, i) => (
                  <option key={p.id} value={p.id}>
                    {i + 1}. {p.name}（{p.period.startMonth}〜）
                  </option>
                ))}
              </select>
            </label>
            {currentRow && otherRow ? (
              <>
                <p>{common} 月末時点の比較（共通期間の最終月）</p>
                <table className="comparison">
                  <thead>
                    <tr>
                      <th>項目</th>
                      <th>編集中</th>
                      <th>比較先</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th>開始年月</th>
                      <td>{plan.period.startMonth}</td>
                      <td>{other.period.startMonth}</td>
                    </tr>
                    {(
                      [
                        ["principal", "投資元本"],
                        ["balance", "総資産"],
                        ["afterTax", "全売却後"],
                        ["spent", "累計支出"],
                      ] as const
                    ).map(([key, label]) => (
                      <tr key={key}>
                        <th>{label}</th>
                        <td>{yen(currentRow[key])}</td>
                        <td>{yen(otherRow[key])}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p>
                  全売却後の差（編集中 − 比較先）{" "}
                  {yen(currentRow.afterTax.minus(otherRow.afterTax))}
                </p>
              </>
            ) : (
              <p>
                {!result || !comparison?.ok
                  ? "入力を確認すると比較できます。"
                  : "共通の運用期間がありません。"}
              </p>
            )}
            <div className="actions">
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  store.change((lib) => ({ ...lib, activeId: other.id }));
                  close();
                }}
              >
                比較先を編集
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (
                    window.confirm(
                      "「" + other.name + "」を削除しますか？元に戻せません。",
                    )
                  )
                    store.change((lib) => ({
                      ...lib,
                      plans: lib.plans.filter((p) => p.id !== other.id),
                    }));
                }}
              >
                比較先を削除
              </button>
            </div>
          </>
        )}
      </fieldset>
    </details>
  );
}
