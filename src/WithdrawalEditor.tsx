import { useState } from "react";
import EditorRow, { amountLabel } from "./EditorRow";
import { japaneseMonth } from "./YearMonthField";
import { Plus, Trash2, X } from "lucide-react";
import YearMonthField from "./YearMonthField";
import { AmountField } from "./InputFields";
import { isCash, isTaxable, type Asset } from "./engine/portfolio";
import {
  switchWithdrawalPeriod,
  type Withdrawal,
  type WithdrawalSource,
} from "./engine/withdrawals";

export function SourceEditor({
  assets,
  label = "補充元",
  sources,
  weighted,
  onChange,
}: {
  assets: readonly Asset[];
  label?: string;
  sources: WithdrawalSource[];
  weighted: boolean;
  onChange: (v: WithdrawalSource[]) => void;
}) {
  const next = assets.find((a) => !sources.some((s) => s.assetId === a.id));
  function edit(i: number, patch: Partial<WithdrawalSource>) {
    onChange(sources.map((s, j) => (i === j ? { ...s, ...patch } : s)));
  }
  return (
    <div className="source-list">
      {sources.map((s, i) => {
        const available = assets.filter(
          (a) => !sources.some((other, j) => i !== j && other.assetId === a.id),
        );
        const selected = available.find((a) => a.id === s.assetId);
        const caption = label + (sources.length > 1 ? i + 1 : "");
        return (
          <div className="source-row" key={i}>
            {available.length === 1 && selected ? (
              <div className="fixed-source">
                <span>{caption}</span>
                <strong>
                  {selected.name}（{selected.account}）
                </strong>
              </div>
            ) : available.length === 0 ? (
              <span>対象資産がありません。</span>
            ) : (
              <label>
                {caption}
                <select
                  value={s.assetId}
                  onChange={(e) => edit(i, { assetId: e.target.value })}
                >
                  {!selected && (
                    <option value={s.assetId} disabled>
                      資産を選び直してください
                    </option>
                  )}
                  {available.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}（{a.account}）
                    </option>
                  ))}
                </select>
              </label>
            )}
            {weighted && (
              <label>
                割合{i + 1}（%）
                <input
                  type="text"
                  inputMode="decimal"
                  value={s.weight}
                  onChange={(e) => edit(i, { weight: e.target.value })}
                />
              </label>
            )}
            {!weighted && i > 0 && (
              <button
                type="button"
                className="secondary"
                aria-label={`原資${i + 1}の順位を上げる`}
                onClick={() => {
                  const reordered = [...sources];
                  [reordered[i - 1], reordered[i]] = [
                    reordered[i]!,
                    reordered[i - 1]!,
                  ];
                  onChange(reordered);
                }}
              >
                上へ
              </button>
            )}
            {(sources.length > 1 || label === "補充元") && (
              <button
                type="button"
                className="secondary"
                aria-label={`原資${i + 1}を外す`}
                onClick={() => onChange(sources.filter((_, j) => i !== j))}
              >
                外す
              </button>
            )}
          </div>
        );
      })}
      {next && (
        <button
          type="button"
          className="secondary"
          onClick={() =>
            onChange([
              ...sources,
              { assetId: next.id, weight: sources.length ? "" : "100" },
            ])
          }
        >
          <Plus />
          {label}を追加
        </button>
      )}
    </div>
  );
}

const methods = [
  { kind: "monthly", text: "毎月定額" },
  { kind: "rate", text: "毎月定率" },
  { kind: "once", text: "一括" },
] as const;

type Kind = Withdrawal["kind"];

function Methods({
  value,
  choose,
  allowNone,
}: {
  value?: Kind;
  choose: (kind?: Kind) => void;
  allowNone: boolean;
}) {
  return (
    <div className="segments methods" role="group" aria-label="取り崩し方法">
      {allowNone && (
        <button
          type="button"
          aria-pressed={value === undefined}
          onClick={() => choose()}
        >
          なし
        </button>
      )}
      {methods.map((m) => (
        <button
          type="button"
          key={m.kind}
          aria-pressed={value === m.kind}
          onClick={() => choose(m.kind)}
        >
          {m.text}
        </button>
      ))}
    </div>
  );
}

export default function WithdrawalEditor({
  assets,
  rules,
  startMonth,
  endMonth,
  error,
  onChange,
}: {
  assets: readonly Asset[];
  rules: Withdrawal[];
  startMonth: string;
  endMonth?: string;
  error?: { id: string; reason: string; amount: boolean };
  onChange: (v: Withdrawal[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const active =
    rules.some((r) => r.id === editing) || editing === ""
      ? editing
      : rules[0]?.id;
  const cash = assets.filter((a) => isCash(a.account));
  function create(kind?: Kind) {
    if (!kind) return;
    const id = crypto.randomUUID();
    setEditing(id);
    onChange([
      ...rules,
      {
        id,
        kind,
        startMonth,
        endMonth: "",
        value: "",
        unit: "gross",
        allocation: "priority",
        sources: [{ assetId: assets[0]!.id, weight: "100" }],
        destination: "",
      },
    ]);
    setAdding(false);
    requestAnimationFrame(() =>
      document.getElementById("withdraw-" + id)?.focus(),
    );
  }
  function edit(id: string, patch: Partial<Withdrawal>) {
    onChange(rules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function remove(rule: Withdrawal) {
    if (!rule.value || window.confirm("この取り崩し設定を削除しますか？")) {
      onChange(rules.filter((r) => r.id !== rule.id));
      setAdding(false);
    }
  }
  return (
    <section className="panel withdrawals" aria-labelledby="withdrawals">
      <div className="panel-heading">
        <h2 id="withdrawals">取り崩し</h2>
        {rules.length > 0 && (
          <button
            type="button"
            className="text-button"
            aria-expanded={adding}
            onClick={() => setAdding(!adding)}
          >
            {adding ? (
              <>
                <X />
                キャンセル
              </>
            ) : (
              <>
                <Plus />
                取り崩しを追加
              </>
            )}
          </button>
        )}
      </div>
      {!rules.length && <Methods allowNone choose={create} />}
      {rules.length > 0 && adding && (
        <div className="next-rule">
          <Methods choose={create} allowNone={false} />
        </div>
      )}
      {rules.map((r, i) => {
        const once = r.kind === "once";
        const rate = r.kind === "rate";
        const multiple = r.sources.length > 1;
        const destinations = cash.filter(
          (a) => !r.sources.some((s) => s.assetId === a.id),
        );
        const canTax = r.sources.some((s) => {
          const a = assets.find((a) => a.id === s.assetId);
          return a && isTaxable(a.account);
        });
        return (
          <EditorRow
            key={r.id}
            single={rules.length === 1}
            open={active === r.id}
            toggle={() => setEditing(active === r.id ? "" : r.id)}
            invalid={error?.id === r.id}
            title={
              <>
                {i + 1}. {once ? "一括" : rate ? "毎月定率" : "毎月定額"}・
                {rate
                  ? "年" + (r.value || "―") + "%"
                  : r.value
                    ? amountLabel(r.value)
                    : "未入力"}
                {canTax && r.unit === "net" && "（手取り）"}
              </>
            }
            detail={
              (r.afterPeriod
                ? "運用終了の翌月から"
                : japaneseMonth(r.startMonth) +
                  (once
                    ? ""
                    : "〜" + (r.endMonth ? japaneseMonth(r.endMonth) : ""))) +
              " ／ " +
              r.sources
                .map(
                  (s) =>
                    assets.find((a) => a.id === s.assetId)?.name ?? "未選択",
                )
                .join("、")
            }
          >
            <fieldset className="withdrawal">
              <legend className="sr-only">取り崩し{i + 1}</legend>
              <Methods
                value={r.kind}
                allowNone={rules.length === 1}
                choose={(kind) => {
                  if (!kind) {
                    remove(r);
                    return;
                  }
                  if (kind !== r.kind)
                    edit(r.id, {
                      kind,
                      ...(kind === "once" && r.afterPeriod
                        ? switchWithdrawalPeriod(r, false)
                        : {}),
                      value: kind === "rate" || rate ? "" : r.value,
                    });
                }}
              />
              <div className="fields stack-fields">
                {canTax && (
                  <label>
                    指定する金額の基準
                    <select
                      value={r.unit}
                      onChange={(e) => {
                        const unit = e.target.value as Withdrawal["unit"];
                        const basis =
                          unit === "net"
                            ? "税引後の手取り額"
                            : "税引前の売却額";
                        if (
                          r.value.trim() &&
                          !window.confirm(
                            (rate ? "年率から計算した月額" : r.value + "円") +
                              "を" +
                              basis +
                              "として再計算します。売却額や残高が変わる場合があります。変更しますか？",
                          )
                        )
                          return;
                        edit(r.id, { unit });
                      }}
                    >
                      <option value="gross">売却額（税引前）</option>
                      <option value="net">手取り額（税引後）</option>
                    </select>
                  </label>
                )}
                <AmountField
                  key={r.kind}
                  inputId={"withdraw-" + r.id}
                  error={
                    error?.id === r.id && error.amount && r.value.trim()
                      ? error.reason
                      : undefined
                  }
                  label={
                    rate
                      ? "年間取り崩し率"
                      : !canTax
                        ? "取り崩し額"
                        : r.unit === "net"
                          ? "手取り額（税引後）"
                          : "売却額（税引前）"
                  }
                  unit={rate ? "%" : "円"}
                  value={r.value}
                  placeholder={rate ? "例 4" : "例 50,000"}
                  onChange={(value) => edit(r.id, { value })}
                />
                {!r.value.trim() && (
                  <p className="hint">
                    {rate
                      ? "年間取り崩し率"
                      : !canTax
                        ? "取り崩し額"
                        : r.unit === "net"
                          ? "手取り額"
                          : "売却額"}
                    を入力してください。
                  </p>
                )}
                {rate && (
                  <p className="hint">
                    取り崩す直前の残高に年率を掛け、12で割った金額を毎月計算します。
                  </p>
                )}
                {!once && (
                  <label className="check-line">
                    <input
                      type="checkbox"
                      checked={!!r.afterPeriod}
                      onChange={(e) =>
                        edit(r.id, switchWithdrawalPeriod(r, e.target.checked))
                      }
                    />
                    運用終了の翌月から取り崩す
                  </label>
                )}
                {!r.afterPeriod && (
                  <YearMonthField
                    label={once ? "実行年月" : "開始年月"}
                    value={r.startMonth}
                    min={startMonth}
                    max={endMonth}
                    onChange={(month) => edit(r.id, { startMonth: month })}
                  />
                )}
                {!once && !r.afterPeriod && (
                  <>
                    <label className="check-line">
                      <input
                        type="checkbox"
                        checked={!r.endMonth}
                        onChange={(e) =>
                          edit(r.id, {
                            endMonth: e.target.checked
                              ? ""
                              : endMonth || r.startMonth,
                          })
                        }
                      />
                      終了月を指定しない
                    </label>
                    {r.endMonth && (
                      <YearMonthField
                        label="終了年月"
                        value={r.endMonth}
                        min={r.startMonth}
                        max={endMonth}
                        onChange={(endMonth) => edit(r.id, { endMonth })}
                      />
                    )}
                  </>
                )}
                {!once && !r.endMonth && (
                  <p className="hint">
                    運用終了後は積立なし・年利0％で、残高がなくなるまでグラフを延長します（最長100年）。
                  </p>
                )}
                <SourceEditor
                  label="取り崩す資産"
                  assets={assets.filter((a) => a.id !== r.destination)}
                  sources={r.sources}
                  weighted={r.allocation === "weighted"}
                  onChange={(sources) =>
                    edit(
                      r.id,
                      sources.length === 1
                        ? { sources, allocation: "priority" }
                        : { sources },
                    )
                  }
                />
                {(multiple || r.allocation === "weighted") && (
                  <label>
                    売却する順番・割合
                    <select
                      value={r.allocation}
                      onChange={(e) =>
                        edit(r.id, {
                          allocation: e.target
                            .value as Withdrawal["allocation"],
                        })
                      }
                    >
                      <option value="priority">上から優先順</option>
                      <option value="weighted">割合で指定</option>
                    </select>
                  </label>
                )}
                {(destinations.length > 0 || r.destination !== "") && (
                  <label>
                    売却代金の使い道
                    <select
                      value={r.destination}
                      onChange={(e) =>
                        edit(r.id, { destination: e.target.value })
                      }
                    >
                      <option value="">生活費などに使う</option>
                      {r.destination &&
                        !destinations.some((a) => a.id === r.destination) && (
                          <option value={r.destination} disabled>
                            移動先を選び直してください
                          </option>
                        )}
                      {destinations.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}に移す（{a.account}）
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {error?.id === r.id && !error.amount && (
                  <p role="alert" className="error">
                    {error.reason}
                  </p>
                )}
                {rules.length > 1 && (
                  <button
                    type="button"
                    className="remove-event"
                    onClick={() => remove(r)}
                  >
                    <Trash2 />
                    この取り崩しを削除
                  </button>
                )}
              </div>
            </fieldset>
          </EditorRow>
        );
      })}
      {rules.length > 1 && (
        <p className="hint">
          一括を先に、毎月の設定は登録順に実行します。期間が重なる月には両方の設定が適用されます。
        </p>
      )}
    </section>
  );
}
