import { isCash } from "./engine/portfolio";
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
function inMan(value: Decimal) {
  if (value.lt(10000)) return null;
  const n = value.div(10000);
  return (
    <small className="man-amount">
      {n.isInteger() ? "" : "約"}
      {n.toDecimalPlaces(1).toNumber().toLocaleString("ja-JP")}万円
    </small>
  );
}

function Gain({
  value,
  basis,
}: {
  value: Decimal;
  basis?: "税引前" | "税引後";
}) {
  const rounded = value.round();
  return (
    <div>
      <dt>運用損益{basis && <span>（{basis}）</span>}</dt>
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
  const totals = result.nisaAdjustments.reduce(
    (sum, a) => ({
      growth: sum.growth.plus(a.growth),
      regular: sum.regular.plus(a.regular),
      taxable: sum.taxable.plus(a.taxable),
      skipped: sum.skipped.plus(a.skipped),
    }),
    { regular: zero, growth: zero, taxable: zero, skipped: zero },
  );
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
          {(["gross", "net"] as const).map((unit) => {
            const total = result.records.reduce(
              (sum, r) =>
                !r.reserve && r.unit === unit ? sum.plus(r.shortage) : sum,
              zero,
            );
            return (
              total.gt(0) && (
                <span key={unit}>
                  期間中の不足合計（{unit === "net" ? "手取り" : "売却・出金"}）{" "}
                  {shortageYen(total)}
                </span>
              )
            );
          })}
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
          <b>
            {japaneseMonth(first.yearMonth)}に{first.reason}を超えます。
          </b>
          期間中の超過分は
          {[
            totals.regular.gt(0) &&
              "つみたて投資枠で" + shortageYen(totals.regular) + "購入",
            totals.growth.gt(0) &&
              "成長投資枠で" + shortageYen(totals.growth) + "購入",
            totals.taxable.gt(0) &&
              "課税口座で" + shortageYen(totals.taxable) + "購入",
            totals.skipped.gt(0) && shortageYen(totals.skipped) + "見送り",
          ]
            .filter(Boolean)
            .join("、")}
          。{detail(first.yearMonth)}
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
  const same = amount === netAmount;
  return (
    <section className="summary-panel panel" id={id} aria-label="試算結果">
      <div className={same ? "balances shared-balance" : "balances"}>
        <div>
          <h2>
            {duration}後の総資産額
            <span>{same ? "（税引前・税引後共通）" : "（税引前）"}</span>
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
          {inMan(result.balance)}
        </div>
        {!same && (
          <div className="after-tax">
            <h2>
              運用終了時の手取り<span>（全売却）</span>
            </h2>
            <strong className={netAmount.length > 13 ? "large-value" : ""}>
              {netAmount}
              <span>円</span>
            </strong>
            {inMan(result.afterTax)}
          </div>
        )}
      </div>
      <Notices result={result} onDetail={onDetail} />
    </section>
  );
}

export function KeyFigures({
  result,
  asset,
}: {
  result: Projection;
  asset?: Projection["assets"][number];
}) {
  const shown = asset ?? result;
  const net = asset
    ? asset.gain.minus(asset.tax).minus(asset.balance.minus(asset.afterTax))
    : result.gainAfterSale;
  const same = shown.gain.round().eq(net.round());
  return (
    <>
      {!asset && result.extension && (
        <p className="selected-label">運用終了時の合計</p>
      )}
      {asset && (
        <p className="selected-label">
          {asset.name}（{asset.account}）の運用終了時
        </p>
      )}
      <dl className="key-figures">
        <div>
          <dt>累計投資元本</dt>
          <dd>{yen(shown.principal)}</dd>
        </div>
        <Gain value={shown.gain} basis={same ? undefined : "税引前"} />
        {!same && <Gain value={net} basis="税引後" />}
      </dl>
    </>
  );
}

export function Breakdown({
  result,
  showHeading = true,
}: {
  result: Projection;
  showHeading?: boolean;
}) {
  const remainingTax = result.balance.minus(result.afterTax);
  const heldBasis = result.assets.reduce(
    (sum, a) => (isCash(a.account) ? sum : sum.plus(a.basis)),
    zero,
  );
  return (
    <>
      {showHeading && <h2>試算の内訳</h2>}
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
          保有中の株式・投信の取得額は{yen(heldBasis)}
          です。累計投資元本には売却済みの分も含みます。売却代金のうち現金に移した分は支出に含みません。
        </p>
      )}
      <p className="hint">
        全売却時の追加税額 {yen(remainingTax)}
        {result.tax.gt(0) && (
          <>
            {" "}
            ／ 納税済み分を含む税額合計{" "}
            <b>{yen(result.tax.plus(remainingTax))}</b>
          </>
        )}
      </p>
    </>
  );
}
