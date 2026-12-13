import { useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { AmountField, RangeField } from "./InputFields";
import { readRate } from "./engine/planInputs";
import { readBaseYen } from "./engine/planInputs";
import { zero } from "./engine/monthly";
import { yen } from "./settlementDisplay";
import { assetColor } from "./settlementDisplay";
import EventEditor from "./EventEditor";
import { SourceEditor } from "./WithdrawalEditor";
import { accounts, type Asset, type AssetErrors } from "./engine/portfolio";

interface Props {
  onCopy: () => void;
  onMove: (delta: number) => void;
  count: number;
  position: number;
  asset: Asset;
  periodFields?: ReactNode;
  timingFields?: ReactNode;
  nisaOptions?: ReactNode;
  assets: readonly Asset[];
  index: number;
  errors?: AssetErrors;
  startMonth: string;
  endMonth?: string;
  onEdit: (patch: Partial<Omit<Asset, "id">>) => void;
  onRemove?: () => void;
}

export function ContributionTotal({ assets }: { assets: readonly Asset[] }) {
  let total = zero,
    external = zero;
  for (const a of assets) {
    const amount = readBaseYen(a.monthlyYen);
    if (!amount) return null;
    if (a.account !== "現金") total = total.plus(amount);
    if (a.account === "現金" || !a.fundingCashId)
      external = external.plus(amount);
  }
  return (
    <div className="monthly-budget">
      毎月の積立設定 <b>{yen(total)}</b>
      {!external.eq(total) && (
        <small>外部からの入金（現金を含む） {yen(external)}</small>
      )}
      <small>予定変更・枠調整前。購入の優先順は登録順です。</small>
    </div>
  );
}

export default function AssetEditor({
  onCopy,
  onMove,
  count,
  position,
  asset,
  periodFields,
  timingFields,
  nisaOptions,
  assets,
  index,
  errors,
  startMonth,
  endMonth,
  onEdit,
  onRemove,
}: Props) {
  const cash = asset.account === "現金";
  const tools = (
    <div className="asset-tools">
      <button type="button" className="text-button" onClick={onCopy}>
        この資産を複製
      </button>
      {count > 1 && (
        <>
          <button
            type="button"
            className="text-button"
            disabled={!position}
            onClick={() => onMove(-1)}
          >
            上へ移動
          </button>
          <button
            type="button"
            className="text-button"
            disabled={position === count - 1}
            onClick={() => onMove(1)}
          >
            下へ移動
          </button>
        </>
      )}
    </div>
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const rate = readRate(asset.annualPercent);
  const nameField = (
    <>
      <div className="asset-title">
        <label className="asset-name">
          <i className="color-dot" style={{ background: assetColor(index) }} />
          <input
            id={asset.id + "-name"}
            aria-label="資産名"
            type="text"
            placeholder="資産名"
            value={asset.name}
            aria-invalid={!!errors?.name}
            onChange={(e) => onEdit({ name: e.target.value })}
          />
        </label>
        {onRemove && (
          <button
            className="icon-button plain danger"
            type="button"
            aria-label={"資産" + (index + 1) + "を削除"}
            onClick={onRemove}
          >
            <Trash2 />
          </button>
        )}
      </div>
      {errors?.name && <p className="error">{errors.name}</p>}
    </>
  );
  const hasBalance =
    !!asset.initialYen.trim() &&
    Number(asset.initialYen.normalize("NFKC")) !== 0;
  return (
    <fieldset className="investment">
      <legend className="sr-only">資産{index + 1}</legend>
      {onRemove && nameField}
      <AmountField
        inputId={index === 0 ? "first-monthly" : undefined}
        label="毎月の積立額"
        emptyAsZero
        value={asset.monthlyYen}
        unit="円"
        error={errors?.monthlyYen}
        onChange={(monthlyYen) => onEdit({ monthlyYen })}
      />
      {!cash && (
        <>
          <AmountField
            label="想定年利"
            labelNote="信託報酬・手数料控除後"
            annualRate
            value={asset.annualPercent}
            unit="%"
            error={errors?.annualPercent}
            onChange={(annualPercent) => onEdit({ annualPercent })}
          />
          {rate && (
            <RangeField
              label="年利を調整"
              unit="%"
              value={rate.toNumber()}
              min={-10}
              max={20}
              step={0.1}
              onChange={(v) => onEdit({ annualPercent: v.toFixed(1) })}
            />
          )}
        </>
      )}

      {periodFields}
      <label className="account-row">
        口座区分
        <select
          aria-label="口座区分"
          value={asset.account}
          onChange={(e) => {
            const account = e.target.value as Asset["account"];
            onEdit(
              account === "現金"
                ? { account, annualPercent: "0" }
                : { account },
            );
          }}
        >
          {accounts
            .filter((a) => a !== "指定なし" || asset.account === a)
            .map((account) => (
              <option key={account} value={account}>
                {account === "指定なし" ? "指定なし（課税扱い）" : account}
              </option>
            ))}
        </select>
      </label>
      {errors?.account && <p className="error">{errors.account}</p>}
      {nisaOptions}
      <AmountField
        label="初期資産額"
        labelNote={cash || !hasBalance ? undefined : "現在の評価額"}
        emptyAsZero
        value={asset.initialYen}
        unit="円"
        error={errors?.initialYen}
        onChange={(initialYen) => onEdit({ initialYen })}
      />
      {!cash && (hasBalance || asset.initialCostYen !== undefined) && (
        <>
          <label className="check-line">
            <input
              type="checkbox"
              checked={asset.initialCostYen !== undefined}
              onChange={(e) =>
                onEdit({
                  initialCostYen: e.target.checked
                    ? asset.initialYen.trim() || "0"
                    : undefined,
                })
              }
            />
            購入時の金額が現在の評価額と違う
          </label>
          {asset.initialCostYen !== undefined && (
            <>
              <AmountField
                label="購入時の金額"
                value={asset.initialCostYen}
                unit="円"
                error={errors?.initialCostYen}
                onChange={(initialCostYen) => onEdit({ initialCostYen })}
              />
              <p className="hint">
                100万円で買って今150万円なら、初期資産額は150万円、購入時の金額は100万円です。
              </p>
            </>
          )}
        </>
      )}

      <div className="fields">
        {!cash &&
          (assets.some((a) => a.account === "現金") || asset.fundingCashId) && (
            <label>
              積立・一括購入の原資
              <select
                value={asset.fundingCashId ?? ""}
                onChange={(e) => onEdit({ fundingCashId: e.target.value })}
              >
                <option value="">外部からの追加資金</option>
                {asset.fundingCashId &&
                  !assets.some(
                    (a) => a.id === asset.fundingCashId && a.account === "現金",
                  ) && (
                    <option value={asset.fundingCashId}>
                      現金を選び直してください
                    </option>
                  )}
                {assets
                  .filter((a) => a.account === "現金")
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}（現金）
                    </option>
                  ))}
              </select>
              {errors?.fundingCashId && (
                <span className="error">{errors.fundingCashId}</span>
              )}
            </label>
          )}
      </div>
      {cash && (
        <details className="asset-events">
          <summary>
            手元に残す現金
            {asset.minimumYen && asset.minimumYen !== "0" ? "（設定済み）" : ""}
          </summary>
          <label>
            最低保有額（円）
            <input
              type="text"
              inputMode="numeric"
              value={asset.minimumYen ?? "0"}
              onChange={(e) => onEdit({ minimumYen: e.target.value })}
            />
          </label>
          <p className="hint">
            この金額を残して現金を使います。
            {assets.some((a) => a.account !== "現金") &&
              "補充元を選ぶと、月末の不足分を上から順に売って補います。"}
          </p>
          {assets.some((a) => a.account !== "現金") ||
          asset.refillFrom?.length ? (
            <SourceEditor
              assets={assets.filter((a) => a.account !== "現金")}
              sources={(asset.refillFrom ?? []).map((assetId) => ({
                assetId,
                weight: "",
              }))}
              weighted={false}
              onChange={(v) => onEdit({ refillFrom: v.map((s) => s.assetId) })}
            />
          ) : null}
        </details>
      )}
      {(errors?.minimumYen || errors?.refillFrom) && (
        <p className="error">{errors.minimumYen ?? errors.refillFrom}</p>
      )}
      {!onRemove && (
        <details
          className="asset-events asset-advanced"
          open={advancedOpen || !!errors?.name}
          onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
        >
          <summary>資産名・購入時期・複製</summary>
          {nameField}
          {timingFields}
          {tools}
        </details>
      )}
      <EventEditor
        cash={cash}
        regular={asset.account === "NISAつみたて投資枠"}
        events={asset.events}
        errors={errors?.events}
        startMonth={startMonth}
        endMonth={endMonth}
        onChange={(events) => onEdit({ events })}
      />
      {errors?.balance && <p className="error">{errors.balance}</p>}
      {onRemove && tools}
    </fieldset>
  );
}
