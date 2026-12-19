import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { Plan } from "./plans";
import type { Projection } from "./engine/results";
import { goalStatus } from "./engine/results";
import { readRate, readYen } from "./engine/planInputs";
import {
  categoryName,
  isCash,
  overflowMode,
  withOverflowAccounts,
} from "./engine/portfolio";
import { nisaBucket, buckets, bucketNames } from "./engine/nisa";
import { japaneseMonth } from "./YearMonthField";
import { formatRate, yen } from "./settlementDisplay";
import { Summary, Breakdown, KeyFigures } from "./ResultSummary";
import { TrendChart } from "./ProjectionChart";
import type { Trend } from "./trend";

const eventNames = {
  rate: "年利変更",
  contribution: "積立額変更",
  pause: "積立停止",
  resume: "積立再開",
  lumpSum: "一括投資",
  bonus: "つみたて枠の増額",
  taxableLumpSum: "一括投資（課税口座）",
  minimum: "現金最低額変更",
};
function rateLabel(value: string) {
  const rate = readRate(value);
  return rate ? formatRate(rate) + "%" : "未設定";
}

function amount(s: string) {
  const value = readYen(s);
  return value ? yen(value) : "未設定";
}

export default function PrintReport({
  plan,
  result,
  trend,
}: {
  plan: Plan;
  result: Projection;
  trend: Trend;
}) {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const begin = () => flushSync(() => setPrinting(true));
    const finish = () => setPrinting(false);
    window.addEventListener("beforeprint", begin);
    window.addEventListener("afterprint", finish);
    return () => {
      window.removeEventListener("beforeprint", begin);
      window.removeEventListener("afterprint", finish);
    };
  }, []);
  if (!printing) return null;
  const accounts = withOverflowAccounts(
    plan.assets,
    overflowMode(plan),
    result.assets,
  );
  const compact =
    accounts.length > 1 ||
    plan.withdrawals.length > 0 ||
    plan.assets.some((a) => a.events.length > 0);
  const label = (id: string) => accounts.find((a) => a.id === id)?.name;
  const hasNotices =
    result.nisaAdjustments.length > 0 ||
    result.records.some((r) => r.shortage.gt(0)) ||
    result.cashPurchases.some((r) => r.shortage.gt(0));
  return (
    <article
      className={compact ? "print-report compact-report" : "print-report"}
    >
      <header>
        <h1>株のび | 株式・投資信託シミュレーター</h1>
        <p>
          {japaneseMonth(plan.period.startMonth)} 〜{" "}
          {japaneseMonth(result.yearMonth)}
          {" ／ "}
          {plan.period.timing === "start" ? "月初" : "月末"}に積立・一括投資
        </p>
      </header>
      <Summary result={result} withdrawals={plan.withdrawals} />
      <section className="print-trend">
        <h2>
          資産推移
          {(trend.months[0] !== result.rows[0]!.yearMonth ||
            trend.months.at(-1) !== result.yearMonth) && (
            <span>
              （{trend.months[0]}〜{trend.months.at(-1)}）
            </span>
          )}
          {result.assets.length > 1 && (
            <span>
              {" "}
              ／{" "}
              {trend.selected
                ? trend.selected.name + "（" + trend.selected.account + "）"
                : "全資産"}
            </span>
          )}
        </h2>
        <TrendChart
          trend={trend}
          printHeight={
            hasNotices || accounts.length > 3 ? 150 : compact ? 185 : 255
          }
        />
        <KeyFigures result={result} asset={trend.selected} />
      </section>
      <section className="reporting">
        <Breakdown result={result} />
        {plan.goal.yen && (
          <p>
            目標資産額 {amount(plan.goal.yen)}（
            {plan.goal.basis === "balance" ? "税引前" : "税引後"}）{" "}
            {goalStatus(result, plan.goal)}
          </p>
        )}
      </section>
      <h2>資産別の条件と結果</h2>
      <table>
        <thead>
          <tr>
            <th>資産・口座</th>
            <th>初期資産額</th>
            <th>毎月の積立額</th>
            <th>想定年利</th>
            <th>評価額（税引前）</th>
            <th>評価額（税引後）</th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((a, i) => (
            <tr key={a.id}>
              <th>
                {a.name}
                <small>
                  {a.account === "その他"
                    ? (categoryName(a) ?? "その他") +
                      "・税率" +
                      a.taxPercent +
                      "%"
                    : (!isCash(a.account) && a.category
                        ? categoryName(a) + "・"
                        : "") + a.account}
                </small>
              </th>
              <td>{amount(a.initialYen.trim() || "0")}</td>
              <td>
                {i < plan.assets.length
                  ? amount(a.monthlyYen.trim() || "0")
                  : "別枠で購入"}
              </td>
              <td>
                {rateLabel(a.annualPercent)}
                {a.account === "預金" && "（税引後）"}
              </td>
              <td>{yen(result.assets[i]!.balance)}</td>
              <td>{yen(result.assets[i]!.afterTax)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {plan.assets.map((a) => (
        <div key={a.id}>
          {!isCash(a.account) && a.initialCostYen !== undefined && (
            <p>
              {a.name} 購入時の金額 {amount(a.initialCostYen)}
            </p>
          )}
          {isCash(a.account) && a.minimumYen && (
            <p>
              {a.name} 最低額 {amount(a.minimumYen)} 補充元{" "}
              {a.refillFrom?.map(label).join(" → ") || "なし"}
            </p>
          )}
          {!isCash(a.account) && a.fundingCashId && (
            <p>
              {a.name} 購入原資 {label(a.fundingCashId)}
            </p>
          )}
          {a.events.map((e) => (
            <p key={e.id}>
              {e.month} {a.name} {eventNames[e.kind]}
              {e.growthPurchase && a.account === "NISAつみたて投資枠"
                ? "（成長投資枠）"
                : ""}{" "}
              {e.kind === "pause"
                ? e.endMonth
                  ? e.endMonth + "まで"
                  : ""
                : e.kind === "rate"
                  ? rateLabel(e.value)
                  : amount(e.value)}
            </p>
          ))}
        </div>
      ))}
      {plan.assets.some((a) => nisaBucket(a.account)) &&
        buckets.map((b) => {
          const n = plan.nisaOpening[b];
          return (
            n && (
              <p key={b}>
                開始時の{bucketNames[b]} 年内購入 {amount(n.bought ?? "0")}{" "}
                年内売却分の取得額 {amount(n.sold ?? "0")} その他の保有分{" "}
                {amount(n.outside ?? "0")}
              </p>
            )
          );
        })}
      {plan.withdrawals.length > 0 && <h2>取り崩し</h2>}
      {plan.withdrawals.map((r) => (
        <p key={r.id}>
          {r.afterPeriod
            ? "運用終了の翌月から毎月"
            : r.startMonth +
              (r.kind === "once" ? " 一括" : "〜" + r.endMonth + " 毎月")}{" "}
          {r.kind === "rate" ? "年率" + r.value + "%" : amount(r.value)}（
          {r.unit === "net" ? "手取り額" : "売却額"}）
          {r.sources
            .map(
              (s) =>
                label(s.assetId) +
                (r.allocation === "weighted" ? " " + s.weight + "%" : ""),
            )
            .join(r.allocation === "weighted" ? "、" : " → ")}{" "}
          ／ {r.destination ? label(r.destination) + "へ移動" : "支出"}
        </p>
      ))}
      <footer>
        想定利回りに基づく試算です。将来の運用成果を保証するものではありません。税額は概算です。
      </footer>
    </article>
  );
}
