import YearMonthField from "./YearMonthField";
import type { PortfolioResult } from "./engine/portfolio";
import { nisaLimits, taxSources } from "./engine/taxPolicy";
import { shortageYen, yen } from "./settlementDisplay";
import { zero } from "./engine/monthly";

export default function SettlementDetails({
  result,
  selected,
  onSelect,
}: {
  result: Extract<PortfolioResult, { ok: true }>;
  selected: string;
  onSelect: (month: string) => void;
}) {
  const months = result.nisa.length
    ? result.nisa.map((n) => n.yearMonth)
    : [
        ...new Set(
          [...result.records, ...result.cashPurchases].map((r) => r.yearMonth),
        ),
      ].sort();
  const month = months.includes(selected)
    ? selected
    : (result.nisaAdjustments[0]?.yearMonth ??
      result.records[0]?.yearMonth ??
      months.at(-1));
  const records = result.records.filter((r) => r.yearMonth === month);
  const purchases = result.cashPurchases.filter((r) => r.yearMonth === month);
  const adjustments = result.nisaAdjustments.filter(
    (r) => r.yearMonth === month,
  );
  const limits = result.nisa.find((n) => n.yearMonth === month);
  const names = new Map<string, string>();
  const seen = new Set<string>();
  for (const a of result.assets) {
    const label = a.name + "（" + a.account + "）";
    names.set(a.id, seen.has(label) ? label + " #" + (names.size + 1) : label);
    seen.add(label);
  }
  return (
    <>
      {months.length > 0 && (
        <>
          <h3>取引明細{result.nisa.length > 0 && "・NISA枠"}</h3>
          {month && (
            <YearMonthField
              label="明細の年月"
              value={month}
              choices={months}
              onChange={onSelect}
            />
          )}
          {adjustments.map((a, i) => (
            <p className="hint" key={i}>
              {names.get(a.asset)}の{a.kind === "lumpSum" ? "一括投資" : "積立"}
              は、{a.reason}に合わせて
              {yen(a.amount)}を購入し、
              {a.growth.gt(0) &&
                "成長投資枠で" +
                  yen(a.growth) +
                  "を購入" +
                  (a.skipped.gt(0) ? "、" : "しました。")}
              {a.taxable.gt(0) &&
                "超過分の" + yen(a.taxable) + "を課税口座で購入しました。"}
              {a.skipped.gt(0) && shortageYen(a.skipped) + "を見送りました。"}
            </p>
          ))}
          {purchases.map((p, i) => (
            <p className="hint" key={i}>
              {names.get(p.source)}から{names.get(p.asset)}を
              {p.kind === "lumpSum" ? "一括購入" : "積立購入"} {yen(p.amount)}
              {p.shortage.gt(0) && "（不足 " + shortageYen(p.shortage) + "）"}
            </p>
          ))}
          {records.map((r, i) => (
            <div className="settlement" key={i}>
              <h4>
                {r.label} → {r.destination ? names.get(r.destination) : "支出"}
              </h4>
              <p>
                指定額（{r.unit === "net" ? "手取り額" : "売却・出金額"}）{" "}
                {yen(r.target)}
                {r.shortage.gt(0) && (
                  <strong className="error">
                    {" "}
                    不足 {shortageYen(r.shortage)}
                  </strong>
                )}
              </p>
              {r.lines.length > 0 && (
                <div
                  className="table-scroll"
                  role="region"
                  aria-label={r.label + "の売却明細"}
                  tabIndex={0}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>原資</th>
                        <th>売却・出金額</th>
                        <th>概算税額</th>
                        <th>手取り額</th>
                        <th>売却分の取得額</th>
                        <th>実現損益</th>
                        {r.allocation === "weighted" && <th>割当の不足</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {r.lines.map((l) => (
                        <tr key={l.assetId}>
                          <th scope="row">{names.get(l.assetId)}</th>
                          <td>{yen(l.gross)}</td>
                          <td>{yen(l.tax)}</td>
                          <td>{yen(l.net)}</td>
                          <td>{l.cash ? "—" : yen(l.soldBasis)}</td>
                          <td>{l.cash ? "—" : yen(l.realized)}</td>
                          {r.allocation === "weighted" && (
                            <td>{shortageYen(l.shortage)}</td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    {r.lines.length > 1 && (
                      <tfoot>
                        <tr>
                          <th scope="row">合計</th>
                          {(["gross", "tax", "net"] as const).map((k) => (
                            <td key={k}>
                              {yen(
                                r.lines.reduce(
                                  (sum, l) => sum.plus(l[k]),
                                  zero,
                                ),
                              )}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              )}
            </div>
          ))}
          {limits && (
            <dl className="totals nisa-totals">
              {(
                [
                  [
                    "つみたて枠（年間）",
                    limits.regularAnnual,
                    nisaLimits.annual.regular,
                  ],
                  [
                    "成長枠（年間）",
                    limits.growthAnnual,
                    nisaLimits.annual.growth,
                  ],
                  ["非課税保有限度額", limits.total, nisaLimits.total],
                  ["うち成長投資枠", limits.growth, nisaLimits.growth],
                ] as const
              ).map(([title, left, limit]) => {
                const used = limit.minus(left);
                return (
                  <div key={title}>
                    <dt>{title}</dt>
                    <dd>
                      残り {yen(left)}
                      <progress
                        aria-label={title + "の使用額"}
                        max={limit.toNumber()}
                        value={used.toNumber()}
                      />
                      <small>使用済み {yen(used)}</small>
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          {limits && (
            <p className="hint">
              年間枠と保有限度額の両方が残っている範囲で購入できます。自動調整時は一括投資、積立の順で、同じ種類は上の資産から枠を使います。見送った分は翌月に上乗せしません。
            </p>
          )}
        </>
      )}
    </>
  );
}

export function PolicyDetails() {
  return (
    <details>
      <summary>税額とNISA枠の計算条件</summary>
      <p>
        課税口座では、売った割合に応じて購入金額を分け、利益にだけ課税します。NISAの売却益は非課税です。売った分の購入金額は、翌年から非課税保有限度額として再利用できます。
      </p>
      <p>
        2026年12月12日に確認した制度では、譲渡益の税率は2047年まで20.315%、2048年以降は防衛特別所得税が続く前提で20.15%です。成人向けの2024年以降のNISAを対象とします。
      </p>
      <p>
        税額は円未満を保って計算し、表示時に四捨五入します。配当・外国税・損益通算・繰越控除や証券会社ごとの端数処理は対象外です。
      </p>
      <p className="source-links">
        <a href={taxSources.income}>国税庁・特定口座制度</a>{" "}
        <a href={taxSources.surtax}>財務省・付加税の適用期間</a>{" "}
        <a href={taxSources.nisa}>金融庁・NISAのしくみ</a>
      </p>
    </details>
  );
}
