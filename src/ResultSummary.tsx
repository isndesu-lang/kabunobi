import { withdrawalDuration, withdrawalShortfalls } from "./withdrawalDisplay";
import type { Withdrawal } from "./engine/withdrawals";
import { isCash } from "./engine/portfolio";
import type { Decimal } from "decimal.js";
import type { Projection } from "./engine/results";
import { shortageYen, yen } from "./settlementDisplay";
import { japaneseMonth } from "./YearMonthField";
import { zero } from "./engine/monthly";

function durationLabel(months: number) {
  if (!months) return "0か月";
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
  const shortages = withdrawalShortfalls(result);
  const reserve = result.records.find((r) => r.reserve && r.shortage.gt(0));
  const cash = result.cashPurchases.find((p) => p.shortage.gt(0));
  const first = result.nisaAdjustments[0];
  const adjusted = first && result.assets.find((a) => a.id === first.asset);
  if (!shortages.length && !reserve && !cash && !first) return null;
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
      {shortages.map((s) => (
        <div className="shortfall" key={s.unit}>
          <b>
            指定した資産での取り崩し不足（
            {s.unit === "net" ? "手取り" : "売却・出金"}）
          </b>
          <div className="shortfall-amounts">
            <strong>
              初回の不足額 <span>{shortageYen(s.first)}</span>
            </strong>
            <strong>
              運用期間の不足合計 <span>{shortageYen(s.total)}</span>
            </strong>
          </div>
          {japaneseMonth(s.yearMonth)}は指定{yen(s.target)}に対して
          {yen(s.target.minus(s.first))}を確保。{detail(s.yearMonth)}
        </div>
      ))}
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
          {first.skipped.gt(0) && (
            <>
              {result.assets.length > 1 &&
                adjusted &&
                "「" + adjusted.name + "」の"}
              この月の{first.kind === "contribution" ? "積立" : "一括投資"}は
              {yen(
                first.amount
                  .plus(first.regular)
                  .plus(first.growth)
                  .plus(first.taxable),
              )}
              購入。設定額は変わりません。
            </>
          )}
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

function WithdrawalOverview({
  result,
  rules,
}: {
  result: Projection;
  rules: readonly Withdrawal[];
}) {
  const run = withdrawalDuration(result, rules);
  if (!run) {
    const tail = result.extension;
    const last = tail?.rows.at(-1);
    if (
      !tail ||
      !last ||
      !rules.some((r) => r.kind !== "once" && !r.endMonth && !r.destination)
    )
      return null;
    return (
      <div className="withdrawal-overview">
        <h2>取り崩しを続けた場合</h2>
        <strong>
          {japaneseMonth(last.yearMonth)}に
          {tail.stopped === "empty"
            ? "総資産が0円"
            : tail.stopped === "unavailable"
              ? "指定資産からの取り崩し停止"
              : "残高" + yen(last.balance)}
        </strong>
        <p>
          {japaneseMonth(result.yearMonth)}
          の運用終了後は積立なし・年利0％（最長100年）
        </p>
      </div>
    );
  }
  const { amount, months, short, partial, empty, start, lastFull } = run;
  const perMonth = amount.mod(10000).isZero()
    ? amount.div(10000).toNumber().toLocaleString("ja-JP") + "万円"
    : yen(amount);
  const capped = !!lastFull && !short && !empty;
  return (
    <div className="withdrawal-overview">
      <h2>
        月{perMonth}を満額で取り崩せる期間
        {run.unit === "net"
          ? "（手取り）"
          : result.assets.some((a) => !isCash(a.account))
            ? "（売却・出金額）"
            : ""}
      </h2>
      <strong>
        {durationLabel(months)}
        {capped && "分を確認"}
      </strong>
      <p>
        {japaneseMonth(start)}開始。
        {capped && lastFull && japaneseMonth(lastFull) + "までの試算。"}
        {empty && japaneseMonth(empty) + "に総資産が0円。"}
        {short &&
          (partial && short === empty
            ? "最終月は一部不足。"
            : japaneseMonth(short) + "に指定した資産で不足。")}
        {!short && !lastFull && "開始時点で残高がありません。"}
      </p>
      {result.extension && (
        <small>
          {japaneseMonth(result.yearMonth)}の運用終了後は積立なし・年利0％
        </small>
      )}
    </div>
  );
}

export function Summary({
  withdrawals = [],
  result,
  id,
  onDetail,
}: {
  result: Projection;
  withdrawals?: readonly Withdrawal[];
  id?: string;
  onDetail?: DetailLink;
}) {
  const duration = durationLabel(result.rows.length);
  const amount = yen(result.balance).slice(0, -1);
  const netAmount = yen(result.afterTax).slice(0, -1);
  const same = amount === netAmount;
  return (
    <section className="summary-panel panel" id={id} aria-label="試算結果">
      <WithdrawalOverview result={result} rules={withdrawals} />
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
              運用終了時の手取り<span>（全資産を売却）</span>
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
          <dt>
            {asset
              ? isCash(asset.account)
                ? "累計元本"
                : "累計投資元本"
              : result.assets.some((a) => isCash(a.account))
                ? "累計元本（現金・預金含む）"
                : "累計投資元本"}
          </dt>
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
