import { Trash2 } from "lucide-react";
import { AmountField, RangeField } from "./InputFields";
import { readRate } from "./engine/planInputs";
import { assetColor } from "./settlementDisplay";
import EventEditor from "./EventEditor";
import { SourceEditor } from "./WithdrawalEditor";
import { accounts, type Asset, type AssetErrors } from "./engine/portfolio";

interface Props {
  asset: Asset;
  assets: readonly Asset[];
  index: number;
  errors?: AssetErrors;
  startMonth: string;
  endMonth?: string;
  onEdit: (patch: Partial<Omit<Asset, "id">>) => void;
  onRemove?: () => void;
}

export default function AssetEditor({
  asset,
  assets,
  index,
  errors,
  startMonth,
  endMonth,
  onEdit,
  onRemove,
}: Props) {
  const cash = asset.account === "現金";

  const rate = readRate(asset.annualPercent);
  return (
    <fieldset className="investment">
      <legend className="sr-only">資産{index + 1}</legend>
      <div className="asset-title">
        <div className="asset-name">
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
        </div>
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
      <AmountField
        label="初期資産額"
        labelNote={cash ? undefined : "現在の評価額"}
        emptyAsZero
        value={asset.initialYen}
        unit="円"
        error={errors?.initialYen}
        onChange={(initialYen) => onEdit({ initialYen })}
      />
      {!cash && (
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
      <EventEditor
        cash={cash}
        events={asset.events}
        errors={errors?.events}
        startMonth={startMonth}
        endMonth={endMonth}
        onChange={(events) => onEdit({ events })}
      />
      {errors?.balance && <p className="error">{errors.balance}</p>}
    </fieldset>
  );
}
