import type { Decimal } from "decimal.js";
import type { Projection } from "./engine/results";
import { yen } from "./settlementDisplay";

function durationLabel(months: number) {
  const years = Math.floor(months / 12);
  const remainder = months % 12;
  return (years ? `${years}年` : "") + (remainder ? `${remainder}か月` : "");
}

function Gain({
  value,
  basis,
}: {
  value: Decimal;
  basis: "税引前" | "税引後";
}) {
  const rounded = value.round();
  return (
    <div>
      <dt>
        運用損益<span>（{basis}）</span>
      </dt>
      <dd
        className={
          rounded.isZero() ? undefined : rounded.lt(0) ? "loss" : "profit"
        }
      >
        {rounded.gt(0) ? "+" : ""}
        {yen(rounded)}
      </dd>
    </div>
  );
}

export function Summary({ result, id }: { result: Projection; id?: string }) {
  const duration = durationLabel(result.rows.length);
  const amount = yen(result.balance).slice(0, -1);
  const netAmount = yen(result.afterTax).slice(0, -1);
  return (
    <section className="summary-panel panel" id={id} aria-label="試算結果">
      <div className="balances">
        <div>
          <h2>
            {duration}後の総資産額<span>（税引前）</span>
          </h2>
          <div
            className={
              "total-value" + (amount.length > 13 ? " large-value" : "")
            }
            aria-live="polite"
          >
            {amount}
            <span>円</span>
          </div>
        </div>
        <div className="after-tax">
          <h2>全売却後の手取り</h2>
          <strong className={netAmount.length > 13 ? "large-value" : ""}>
            {netAmount}
            <span>円</span>
          </strong>
        </div>
      </div>
      <dl className="key-figures">
        <div>
          <dt>投資元本</dt>
          <dd>{yen(result.principal)}</dd>
        </div>
        <Gain value={result.gain} basis="税引前" />
        <Gain value={result.gainAfterSale} basis="税引後" />
      </dl>
    </section>
  );
}

export function Breakdown({ result }: { result: Projection }) {
  const remainingTax = result.balance.minus(result.afterTax);
  return (
    <>
      <h2>試算の内訳</h2>
      <dl className="totals breakdown">
        <div>
          <dt>開始時の資産額</dt>
          <dd>{yen(result.openingBalance)}</dd>
        </div>
        <div>
          <dt>累計売却額</dt>
          <dd>{yen(result.sold)}</dd>
        </div>
        <div>
          <dt>累計取り崩し額</dt>
          <dd>{yen(result.spent)}</dd>
        </div>
        <div>
          <dt>累計納税額</dt>
          <dd>{yen(result.tax)}</dd>
        </div>
      </dl>
      <p className="hint">
        税引後の金額には、全売却時の追加税額 {yen(remainingTax)}{" "}
        を反映しています。
      </p>
    </>
  );
}
