import { isCash } from "./engine/portfolio";
import YearMonthField from "./YearMonthField";
import type { Projection } from "./engine/results";
import { nisaBucket } from "./engine/nisa";
import { nisaLimits, taxSources } from "./engine/taxPolicy";
import { shortageYen, yen } from "./settlementDisplay";
import { zero } from "./engine/monthly";

function PurchaseSummary({
  result,
  index,
}: {
  result: Projection;
  index: number;
}) {
  const limits = result.nisa[index]!;
  const bought = { regular: zero, growth: zero, taxable: zero, other: zero };
  for (const asset of result.assets) {
    if (isCash(asset.account)) continue;
    const row = asset.rows[index]!;
    const key =
      asset.account === "その他"
        ? "other"
        : (nisaBucket(asset.account) ?? "taxable");
    bought[key] = bought[key].plus(row.contribution).plus(row.lumpSum);
  }
  const skipped = result.nisaAdjustments.reduce(
    (sum, a) => (a.yearMonth === limits.yearMonth ? sum.plus(a.skipped) : sum),
    zero,
  );
  const total = bought.regular
    .plus(bought.growth)
    .plus(bought.taxable)
    .plus(bought.other);
  const annual = [
    [
      "つみたて枠",
      bought.regular,
      limits.regularAnnual,
      nisaLimits.annual.regular,
    ],
    ["成長枠", bought.growth, limits.growthAnnual, nisaLimits.annual.growth],
  ] as const;
  return (
    <>
      <div className="purchase-total">
        この月の購入額<strong>{yen(total)}</strong>
      </div>
      <table className="nisa-totals" aria-label="口座別の購入額と年間枠の残り">
        <thead>
          <tr>
            <th scope="col">購入先</th>
            <th scope="col">購入額</th>
            <th scope="col">年間枠の残り</th>
          </tr>
        </thead>
        <tbody>
          {annual.map(([name, amount, left, limit]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{yen(amount)}</td>
              <td>
                {yen(left)}
                <progress
                  aria-label={name + "の年間枠の残り"}
                  max={limit.toNumber()}
                  value={left.toNumber()}
                />
              </td>
            </tr>
          ))}
          {bought.other.gt(0) && (
            <tr>
              <th scope="row">その他</th>
              <td>{yen(bought.other)}</td>
              <td>—</td>
            </tr>
          )}
          {bought.taxable.gt(0) && (
            <tr>
              <th scope="row">課税口座</th>
              <td>{yen(bought.taxable)}</td>
              <td>—</td>
            </tr>
          )}
        </tbody>
      </table>
      {skipped.gt(0) && (
        <p className="purchase-skipped">
          枠不足で見送り <strong>{shortageYen(skipped)}</strong>
        </p>
      )}
      {limits.total.lt(limits.regularAnnual.plus(limits.growthAnnual)) && (
        <p className="hint">
          両枠を合わせて使えるのは、保有限度額の残り{yen(limits.total)}
          までです。
        </p>
      )}
      {limits.growth.lt(limits.growthAnnual) &&
        limits.growth.lt(limits.total) && (
          <p className="hint">
            成長投資枠は保有限度額まで残り{yen(limits.growth)}です。
          </p>
        )}
      <details className="nisa-cap">
        <summary>
          保有限度額の残り <span>{yen(limits.total)}</span>
        </summary>
        <p className="hint">
          うち成長投資枠の残り {yen(limits.growth)}
          。購入できるのは年間枠と保有限度額の両方が残っている範囲です。
        </p>
        {annual.map(([name, , left, limit]) => (
          <p className="hint" key={name}>
            {name}の年間使用額 {yen(limit.minus(left))} ／ {yen(limit)}
          </p>
        ))}
      </details>
    </>
  );
}

export default function SettlementDetails({
  result,
  selected,
  onSelect,
}: {
  result: Projection;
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
  const index = result.nisa.findIndex((n) => n.yearMonth === month);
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
          <div className="transaction-heading">
            <h3>取引明細{result.nisa.length > 0 && "・NISA枠"}</h3>
            {month && (
              <YearMonthField
                label="明細の年月"
                value={month}
                choices={months}
                onChange={onSelect}
              />
            )}
          </div>
          {index >= 0 && <PurchaseSummary result={result} index={index} />}
          {(adjustments.length > 0 || purchases.length > 0) && (
            <details className="purchase-lines">
              <summary>資産ごとの購入明細</summary>
              {adjustments.map((a, i) => (
                <p className="hint" key={i}>
                  {names.get(a.asset)}の
                  {a.kind === "lumpSum" ? "一括投資" : "積立"}
                  <br />
                  {[
                    a.amount.gt(0) && yen(a.amount) + "を購入",
                    a.regular.gt(0) &&
                      "つみたて投資枠で" + yen(a.regular) + "を購入",
                    a.growth.gt(0) && "成長投資枠で" + yen(a.growth) + "を購入",
                    a.taxable.gt(0) && "課税口座で" + yen(a.taxable) + "を購入",
                    a.skipped.gt(0) && shortageYen(a.skipped) + "を見送り",
                  ]
                    .filter(Boolean)
                    .join("、")}
                  （{a.reason}）
                </p>
              ))}
              {purchases.map((p, i) => (
                <p className="hint" key={i}>
                  {names.get(p.source)}から{names.get(p.asset)}を
                  {p.kind === "lumpSum" ? "一括購入" : "積立購入"}{" "}
                  {yen(p.amount)}
                  {p.shortage.gt(0) &&
                    "（不足 " + shortageYen(p.shortage) + "）"}
                </p>
              ))}
            </details>
          )}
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
                  <table className="sale-table">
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
                          <td data-label="売却・出金額">{yen(l.gross)}</td>
                          <td data-label="概算税額">{yen(l.tax)}</td>
                          <td data-label="手取り額">{yen(l.net)}</td>
                          <td data-label="売却分の取得額">
                            {l.cash ? "—" : yen(l.soldBasis)}
                          </td>
                          <td data-label="実現損益">
                            {l.cash ? "—" : yen(l.realized)}
                          </td>
                          {r.allocation === "weighted" && (
                            <td data-label="割当の不足">
                              {shortageYen(l.shortage)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    {r.lines.length > 1 && (
                      <tfoot>
                        <tr>
                          <th scope="row">合計</th>
                          {(["gross", "tax", "net"] as const).map((k) => (
                            <td
                              key={k}
                              data-label={
                                {
                                  gross: "売却・出金額",
                                  tax: "概算税額",
                                  net: "手取り額",
                                }[k]
                              }
                            >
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
        「その他」は入力した想定税率を売却益に適用します。年ごとの所得に応じた税率の変化は含みません。
      </p>
      <p>
        2026年12月12日に確認した制度では、課税口座の譲渡益の税率は2047年まで20.315%、2048年以降は防衛特別所得税が続く前提で20.15%です。成人向けの2024年以降のNISAを対象とします。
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
