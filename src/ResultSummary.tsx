import type { Decimal } from "decimal.js";
import type { Projection } from "./engine/results";
import { shortageYen, yen } from "./settlementDisplay";
import { japaneseMonth } from "./YearMonthField";
import { zero } from "./engine/monthly";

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

type DetailLink = (month: string) => void;

function Notices({
  result,
  onDetail,
}: {
  result: Projection;
  onDetail?: DetailLink;
}) {
  const short = result.records.find((r) => !r.reserve && r.shortage.gt(0));
  const reserve = result.records.find((r) => r.reserve && r.shortage.gt(0));
  const cash = result.cashPurchases.find((p) => p.shortage.gt(0));
  const first = result.nisaAdjustments[0];
  if (!short && !reserve && !cash && !first) return null;
  function detail(month: string) {
    return (
      onDetail && (
        <button
          type="button"
          className="text-button"
          aria-label={japaneseMonth(month) + "の明細"}
          onClick={() => onDetail(month)}
        >
          明細を見る
        </button>
      )
    );
  }
  return (
    <div className="notices" role="status">
      {short && (
        <p>
          <strong>取り崩しが{shortageYen(short.shortage)}不足</strong>
          <span>
            最初の不足は{japaneseMonth(short.yearMonth)}。
            {short.unit === "net" ? "手取り" : "売却・出金"}は指定
            {yen(short.target)}に対して{yen(short.target.minus(short.shortage))}
            です。
          </span>
          {detail(short.yearMonth)}
        </p>
      )}
      {reserve && (
        <p>
          <strong>現金の最低額まで{shortageYen(reserve.shortage)}不足</strong>（
          {japaneseMonth(reserve.yearMonth)}）{detail(reserve.yearMonth)}
        </p>
      )}
      {cash && (
        <p>
          <strong>購入資金が{shortageYen(cash.shortage)}不足</strong>（
          {japaneseMonth(cash.yearMonth)}）{detail(cash.yearMonth)}
        </p>
      )}
      {first && (
        <p>
          NISA枠に合わせて{japaneseMonth(first.yearMonth)}
          から購入を調整。期間中に見送った金額は
          <b>
            {shortageYen(
              result.nisaAdjustments.reduce(
                (sum, r) => sum.plus(r.skipped),
                zero,
              ),
            )}
          </b>
          です。{detail(first.yearMonth)}
        </p>
      )}
    </div>
  );
}

export function Summary({
  result,
  id,
  onDetail,
}: {
  result: Projection;
  id?: string;
  onDetail?: DetailLink;
}) {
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
          <h2>
            運用終了時の手取り<span>（全売却）</span>
          </h2>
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
      <Notices result={result} onDetail={onDetail} />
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
          <dt>累計支出額</dt>
          <dd>{yen(result.spent)}</dd>
        </div>
        <div>
          <dt>累計納税額</dt>
          <dd>{yen(result.tax)}</dd>
        </div>
      </dl>
      {result.sold.gt(0) && (
        <p className="hint">
          売却額は税引前の合計です。手取りのうち現金に移した分は、支出に含みません。
        </p>
      )}
      <p className="hint">
        税引後の金額には、全売却時の追加税額 {yen(remainingTax)}{" "}
        を反映しています。
      </p>
    </>
  );
}
