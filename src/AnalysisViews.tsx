import { isCash } from "./engine/portfolio";
import { useEffect, useState, useRef } from "react";
import type { Projection } from "./engine/results";
import { readRate, readYen } from "./engine/planInputs";
import { nisaLimits } from "./engine/taxPolicy";
import type { Plan } from "./plans";
import { yen } from "./settlementDisplay";
import {
  requiredMonthly,
  purchasingPower,
  type TimelineItem,
} from "./insights";
import { japaneseMonth } from "./YearMonthField";
import { AmountField } from "./InputFields";

type AssetResult = Projection["assets"][number];

export function Yearly({
  result,
  asset,
}: {
  result: Projection;
  asset?: AssetResult;
}) {
  const rows = asset?.rows ?? result.rows;
  const [open, setOpen] = useState(false);
  const ends = rows.filter(
    (row, i) => row.yearMonth.endsWith("-12") || i === rows.length - 1,
  );
  return (
    <details
      className="yearly"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        年ごとの推移{result.nisa.length > 0 && !asset && "・NISA使用額"}
      </summary>
      {open && (
        <div
          className="disclosure-scroll"
          role="region"
          tabIndex={0}
          aria-label="年ごとの推移の表"
        >
          <table className="comparison">
            <thead>
              <tr>
                <th>年月</th>
                <th>元本</th>
                <th>税引前</th>
                <th>税引後</th>
              </tr>
            </thead>
            <tbody>
              {ends.map((row) => (
                <tr key={row.month}>
                  <th>{row.yearMonth}</th>
                  <td>{yen(row.principal)}</td>
                  <td>{yen(row.balance)}</td>
                  <td>{yen(row.afterTax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!asset && result.nisa.length > 0 && (
            <>
              <h4>NISAの年間使用額</h4>
              <table className="comparison">
                <thead>
                  <tr>
                    <th>年</th>
                    <th>つみたて枠</th>
                    <th>成長枠</th>
                  </tr>
                </thead>
                <tbody>
                  {ends.map((r) => {
                    const n = result.nisa[r.month - 1]!;
                    return (
                      <tr key={r.month}>
                        <th>{r.yearMonth.slice(0, 4)}年</th>
                        <td>
                          {yen(
                            nisaLimits.annual.regular.minus(n.regularAnnual),
                          )}
                        </td>
                        <td>
                          {yen(nisaLimits.annual.growth.minus(n.growthAnnual))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="hint">
                開始前の年内購入分を含み、最終年は運用終了月までです。
              </p>
            </>
          )}
        </div>
      )}
    </details>
  );
}

export function Calendar({ items }: { items: TimelineItem[] }) {
  if (!items.length) return null;
  const automatic = items.filter((item) => item.automatic).length;
  return (
    <details className="timeline">
      <summary>
        全資産の予定（{items.length - automatic}件
        {automatic > 0 && "＋自動再開" + automatic + "件"}）
      </summary>
      <ol>
        {items.map((item, i) => (
          <li key={i}>
            <time>{japaneseMonth(item.month)}</time>
            <div>
              {item.label}
              <small>{item.name}</small>
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}

export function AssetComparison({ result }: { result: Projection }) {
  if (result.assets.length < 2) return null;
  return (
    <details>
      <summary>資産ごとの評価額と損益</summary>
      <div
        className="disclosure-scroll"
        role="region"
        tabIndex={0}
        aria-label="資産ごとの評価額と損益の表"
      >
        <table className="comparison">
          <thead>
            <tr>
              <th>運用終了時</th>
              <th>
                評価額
                <br />
                （税引前）
              </th>
              <th>
                運用損益
                <br />
                （税引前）
              </th>
            </tr>
          </thead>
          <tbody>
            {result.assets.map((a) => (
              <tr key={a.id}>
                <th>
                  {a.name}
                  <small>{a.account}</small>
                </th>
                <td>{yen(a.balance)}</td>
                <td className={a.gain.lt(0) ? "loss" : undefined}>
                  {yen(a.gain)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function Inflation({
  plan,
  result,
  onChange,
}: {
  plan: Plan;
  result: Projection;
  onChange: (rate: string) => void;
}) {
  const rate = readRate(plan.inflation ?? "0");
  const valid = rate && rate.abs().lte(100);
  const [open, setOpen] = useState(Boolean(plan.inflation && !valid));
  return (
    <details open={open}>
      <summary
        onClick={(e) => {
          e.preventDefault();
          setOpen((v) => !v);
        }}
      >
        物価上昇を考慮した金額
      </summary>
      <AmountField
        label="年平均インフレ率"
        unit="%"
        annualRate
        value={plan.inflation ?? "0.0"}
        onChange={onChange}
        error={
          !valid ? "−100%より大きく100%以下で入力してください。" : undefined
        }
      />
      {valid && (
        <p className="hint">
          終了時の手取りを開始時の物価に換算すると{" "}
          <strong>
            {yen(purchasingPower(result.afterTax, rate, result.rows.length))}
          </strong>{" "}
          です。取り崩し額や残高は変わりません。
        </p>
      )}
    </details>
  );
}

export function GoalSolver({
  plan,
  result,
  apply,
}: {
  plan: Plan;
  result: Projection;
  apply: (id: string, amount: number) => void;
}) {
  const assets = plan.assets.filter(
    (a) => isCash(a.account) || !a.fundingCashId,
  );
  const [id, setId] = useState("");
  const asset = assets.find((a) => a.id === id) ?? assets[0];
  const date = plan.goal.month ?? result.yearMonth;
  const [answer, setAnswer] = useState<{
    plan: Plan;
    date: string;
    id: string;
    value: Awaited<ReturnType<typeof requiredMonthly>> | "busy";
  }>();
  const token = useRef(0);
  useEffect(
    () => () => {
      token.current++;
    },
    [plan, date, asset?.id],
  );
  if (!readYen(plan.goal.yen)?.gt(0) || !asset) return null;
  const shown =
    answer?.plan === plan && answer.date === date && answer.id === asset.id
      ? answer.value
      : undefined;
  async function solve() {
    if (!asset) return;
    const task = ++token.current;
    const input = { plan, id: asset.id, date };
    setAnswer({ ...input, value: "busy" });
    try {
      const value = await requiredMonthly(
        plan,
        asset.id,
        date,
        () => task !== token.current,
      );
      if (task === token.current) setAnswer({ ...input, value });
    } catch {
      if (task === token.current) setAnswer({ ...input, value: null });
    }
  }
  return (
    <div className="solver">
      {assets.length > 1 && (
        <label className="stack">
          変更する資産
          <select value={asset.id} onChange={(e) => setId(e.target.value)}>
            {assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}（{a.account}）
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="hint">
        「{asset.name}
        」の当初の月額を逆算します。積立の変更予定や枠の制限も反映します。
      </p>
      <button
        className="secondary"
        type="button"
        disabled={shown === "busy"}
        onClick={solve}
      >
        {shown === "busy" ? "計算中…" : "必要額を計算"}
      </button>
      <div role="status">
        {shown === null && (
          <p>
            条件内で目標に届く月額が見つかりません。期間や購入枠を確認してください。
          </p>
        )}
        {shown && shown !== "busy" && (
          <>
            <p>
              月額の目安 <b>{shown.amount.toLocaleString("ja-JP")}円</b>
              <br />
              {japaneseMonth(date)}末の資産額 {yen(shown.balance)}
            </p>
            <p className="hint">
              変更範囲は運用開始から
              {date < result.yearMonth ? "目標月の後も含めて" : ""}
              運用終了までです。途中の積立変更・休止はそのまま適用します。
            </p>
            <button
              className="text-button"
              type="button"
              onClick={() => apply(asset.id, shown.amount)}
            >
              この積立額を反映
            </button>
          </>
        )}
      </div>
    </div>
  );
}
