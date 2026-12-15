import { useState, type ReactNode } from "react";
import { amountLabel } from "./EditorRow";
import { ChevronDown, Trash2 } from "lucide-react";
import { AmountField } from "./InputFields";
import { readBaseYen } from "./engine/planInputs";
import { zero } from "./engine/monthly";
import { yen } from "./settlementDisplay";
import { assetColor } from "./settlementDisplay";
import EventEditor from "./EventEditor";
import { SourceEditor } from "./WithdrawalEditor";
import {
  accounts,
  assetKinds,
  isCash,
  type Asset,
  type AssetErrors,
} from "./engine/portfolio";

interface Props {
  onCopy: () => void;
  onSplit: (id: string) => void;
  onMove: (delta: number) => void;
  count: number;
  position: number;
  asset: Asset;
  periodFields?: ReactNode;
  startField?: ReactNode;
  timingFields?: ReactNode;
  nisaOptions?: ReactNode;
  nisaOpening?: ReactNode;
  assets: readonly Asset[];
  index: number;
  errors?: AssetErrors;
  startMonth: string;
  endMonth?: string;
  onEdit: (patch: Partial<Omit<Asset, "id">>) => void;
  onRemove?: () => void;
}

export function ContributionTotal({ assets }: { assets: readonly Asset[] }) {
  let saving = zero,
    total = zero,
    external = zero;
  for (const a of assets) {
    const amount = readBaseYen(a.monthlyYen);
    if (!amount) return null;
    if (isCash(a.account)) saving = saving.plus(amount);
    else total = total.plus(amount);
    if (isCash(a.account) || !a.fundingCashId) external = external.plus(amount);
  }
  return (
    <div className="monthly-budget">
      <div>
        毎月の投資額 <b>{yen(total)}</b>
      </div>
      {saving.gt(0) && (
        <div>
          現金・預金への積立 <b>{yen(saving)}</b>
        </div>
      )}
      {(saving.gt(0) || !external.eq(total)) && (
        <div>
          毎月の外部入金合計 <b>{yen(external)}</b>
        </div>
      )}
      <small>予定変更・枠調整前。購入は登録順です。</small>
    </div>
  );
}

export function AssetList({
  assets,
  active,
  errors,
  select,
}: {
  assets: readonly Asset[];
  active?: string | null;
  errors?: Map<string, AssetErrors>;
  select: (id: string) => void;
}) {
  return (
    <div className="asset-list">
      <div className="asset-columns" aria-hidden="true">
        <span>資産名・口座</span>
        <span>初期評価額</span>
        <span>毎月の積立</span>
      </div>
      {assets.map((a, i) => (
        <div key={a.id} className="editor-row">
          <button
            type="button"
            aria-controls={"asset-editor-" + i}
            aria-expanded={active === a.id}
            onClick={() => select(active === a.id ? "" : a.id)}
          >
            <span>
              {a.name || "名前未入力"}
              <small>
                {a.account === "その他"
                  ? (a.customCategory?.trim() || "その他") +
                    (a.taxPercent ? "・税率" + a.taxPercent + "%" : "")
                  : a.account}
              </small>
              {errors?.has(a.id) && <small className="error">入力を確認</small>}
            </span>
            <span>
              <span className="sr-only">初期評価額</span>
              {amountLabel(a.initialYen)}
            </span>
            <span>
              <span className="sr-only">毎月</span>
              {amountLabel(a.monthlyYen)}
            </span>
            <ChevronDown aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

export default function AssetEditor({
  onCopy,
  onSplit,
  onMove,
  count,
  position,
  asset,
  periodFields,
  startField,
  timingFields,
  nisaOptions,
  nisaOpening,
  assets,
  index,
  errors,
  startMonth,
  endMonth,
  onEdit,
  onRemove,
}: Props) {
  const cash = isCash(asset.account);
  const deposit = asset.account === "預金";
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
  const custom = asset.account === "その他";
  function chooseOther() {
    onEdit({
      account: "その他",
      category: "その他",
      taxPercent: asset.taxPercent ?? "",
    });
    requestAnimationFrame(() =>
      document.getElementById(asset.id + "-custom-kind")?.focus(),
    );
  }
  const kindName = (
    <label className="account-row">
      種類名
      <input
        type="text"
        id={asset.id + "-custom-kind"}
        maxLength={24}
        placeholder="例　BTC"
        value={asset.customCategory ?? ""}
        onChange={(e) => onEdit({ customCategory: e.target.value })}
      />
    </label>
  );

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
      {!cash && !custom && (
        <label className="account-row">
          資産の種類
          <select
            aria-label="資産の種類"
            value={asset.category ?? ""}
            onChange={(e) =>
              e.target.value === "その他"
                ? chooseOther()
                : onEdit({
                    category: (e.target.value ||
                      undefined) as Asset["category"],
                  })
            }
          >
            <option value="">指定なし</option>
            {assetKinds.map((kind) => (
              <option key={kind}>{kind}</option>
            ))}
          </select>
        </label>
      )}
      {!cash && !custom && asset.category === "その他" && (
        <>
          {kindName}
          <p className="hint">
            保存時の口座区分（{asset.account}）で計算しています。
          </p>
          <button type="button" className="text-button" onClick={chooseOther}>
            「その他」に切り替えて税率を指定
          </button>
        </>
      )}
      {!cash && !custom && asset.category && asset.category !== "その他" && (
        <p className="hint">
          分配金や為替変動を含めた円ベースの年利を入力してください。
        </p>
      )}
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
      {(!cash || deposit) && (
        <>
          <AmountField
            label={deposit ? "税引後の年利" : "想定年利"}
            inputId={asset.id + "-rate"}
            annualRate
            value={asset.annualPercent}
            unit="%"
            error={errors?.annualPercent}
            onChange={(annualPercent) => onEdit({ annualPercent })}
          />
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
            if (account === "その他") return chooseOther();
            onEdit({
              account,
              ...(isCash(account) ? { annualPercent: "0" } : {}),
              // 「その他」に戻したときのために税率は残す。ほかの口座の試算には使わない。
              ...(custom ? { category: undefined } : {}),
            });
          }}
        >
          {accounts
            .filter((a) => a !== "指定なし" || asset.account === a)
            .map((account) => (
              <option key={account} value={account}>
                {account === "その他"
                  ? "その他（税率を指定）"
                  : account === "指定なし"
                    ? "指定なし（課税扱い）"
                    : account}
              </option>
            ))}
        </select>
      </label>
      {errors?.account && <p className="error">{errors.account}</p>}
      {custom && (
        <>
          {kindName}
          <AmountField
            label="想定税率"
            unit="%"
            value={asset.taxPercent ?? ""}
            error={errors?.taxPercent}
            onChange={(taxPercent) => onEdit({ taxPercent })}
          />
          <p className="hint">
            売却益にだけ適用。税引後の年利を使う場合は0％。
          </p>
        </>
      )}
      {startField}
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
                  initialCostYen: e.target.checked ? "" : undefined,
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
          (assets.some((a) => isCash(a.account)) || asset.fundingCashId) && (
            <label>
              積立・一括購入の原資
              <select
                value={asset.fundingCashId ?? ""}
                onChange={(e) => onEdit({ fundingCashId: e.target.value })}
              >
                <option value="">外部からの追加資金</option>
                {asset.fundingCashId &&
                  !assets.some(
                    (a) => a.id === asset.fundingCashId && isCash(a.account),
                  ) && (
                    <option value={asset.fundingCashId}>
                      現金を選び直してください
                    </option>
                  )}
                {assets
                  .filter((a) => isCash(a.account))
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}（{a.account}）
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
            手元に残す{asset.account}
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
            この金額を残して{asset.account}を使います。
            {assets.some((a) => !isCash(a.account)) &&
              "補充元を選ぶと、月末の不足分を上から順に売って補います。"}
          </p>
          {assets.some((a) => !isCash(a.account)) ||
          asset.refillFrom?.length ? (
            <SourceEditor
              assets={assets.filter((a) => !isCash(a.account))}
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
        renderSettings={(bonus) =>
          (!onRemove || nisaOptions) && (
            <details
              className={
                "asset-events asset-advanced" +
                (nisaOptions ? " nisa-details" : "")
              }
              open={advancedOpen}
            >
              <summary
                onClick={(e) => {
                  e.preventDefault();
                  setAdvancedOpen((prev) => !prev);
                }}
              >
                {nisaOptions
                  ? bonus
                    ? "詳細設定（NISA枠・ボーナスなど）"
                    : "詳細設定（NISA枠など）"
                  : "詳細設定（資産名・購入時期など）"}
                {!onRemove && errors?.name && (
                  <span className="collapsed-error error">{errors.name}</span>
                )}
              </summary>
              {nisaOptions}
              {bonus}
              {nisaOpening}
              {!onRemove && (
                <>
                  {nameField}
                  {timingFields}
                  {tools}
                </>
              )}
            </details>
          )
        }
        onSplit={onSplit}
        cash={cash}
        deposit={deposit}
        regular={asset.account === "NISAつみたて投資枠"}
        events={asset.events}
        errors={errors?.events}
        startMonth={startMonth}
        endMonth={endMonth}
        onChange={(events) => onEdit({ events })}
      />
      {errors?.balance && <p className="error">{errors.balance}</p>}
      {onRemove && (
        <details className="asset-events">
          <summary>並べ替え・複製</summary>
          {tools}
        </details>
      )}
    </fieldset>
  );
}
