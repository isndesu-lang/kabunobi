import YearMonthField from "./YearMonthField";
import { useState } from "react";
import type { PortfolioResult } from "./engine/portfolio";
import { taxSources } from "./engine/taxPolicy";
import { shortageYen, yen } from "./settlementDisplay";
import { zero } from "./engine/monthly";

export default function SettlementDetails({
  result,
}: {
  result: Extract<PortfolioResult, { ok: true }>;
}) {
  const [selected, setSelected] = useState("");
  const months = result.nisa.length
    ? result.nisa.map((n) => n.yearMonth)
    : [
        ...new Set(
          [...result.records, ...result.cashPurchases].map((r) => r.yearMonth),
        ),
      ].sort();
  const month = months.includes(selected)
    ? selected
    : (result.records[0]?.yearMonth ?? months.at(-1));
  const records = result.records.filter((r) => r.yearMonth === month);
  const purchases = result.cashPurchases.filter((r) => r.yearMonth === month);
  const missingPurchase = result.cashPurchases.find((r) => r.shortage.gt(0));
  const limits = result.nisa.find((n) => n.yearMonth === month);
  const names = new Map(
    result.assets.map((a, i) => [a.id, a.name + "（資産" + (i + 1) + "）"]),
  );
  const firstShort = result.records.find((r) => !r.reserve && r.shortage.gt(0));
  const firstReserveShort = result.records.find(
    (r) => r.reserve && r.shortage.gt(0),
  );
  return (
    <>
      {months.length > 0 && (
        <>
          <h3>取引明細{result.nisa.length > 0 && "・NISA枠"}</h3>
          {missingPurchase && (
            <p className="error">
              {missingPurchase.yearMonth}に購入資金が不足します（
              {names.get(missingPurchase.asset)}、
              {shortageYen(missingPurchase.shortage)}）。
            </p>
          )}
          {firstShort && (
            <p className="error">
              取り崩しの最初の不足は{firstShort.yearMonth}（{firstShort.label}、
              {shortageYen(firstShort.shortage)}）です。
            </p>
          )}
          {firstReserveShort && (
            <p className="error">
              現金の最低額に初めて届かない月は{firstReserveShort.yearMonth}（
              {names.get(firstReserveShort.destination)}、
              {shortageYen(firstReserveShort.shortage)}不足）です。
            </p>
          )}
          {month && (
            <YearMonthField
              label="明細の年月"
              value={month}
              choices={months}
              onChange={setSelected}
            />
          )}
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
              <div>
                <dt>つみたて枠の年内残り</dt>
                <dd>{yen(limits.regularAnnual)}</dd>
              </div>
              <div>
                <dt>成長枠の年内残り</dt>
                <dd>{yen(limits.growthAnnual)}</dd>
              </div>
              <div>
                <dt>非課税保有限度額の残り</dt>
                <dd>{yen(limits.total)}</dd>
              </div>
              <div>
                <dt>うち成長投資枠の残り</dt>
                <dd>{yen(limits.growth)}</dd>
              </div>
            </dl>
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
