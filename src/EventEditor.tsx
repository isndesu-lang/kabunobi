import { Plus, Trash2 } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { AmountField } from "./InputFields";
import YearMonthField from "./YearMonthField";
import type { EventError, EventKind, PlanEvent } from "./engine/planEvents";

const labels: Record<EventKind, string> = {
  rate: "年利を変更",
  contribution: "積立額を変更",
  pause: "積立を休む",
  resume: "積立を再開",
  lumpSum: "一括投資",
  bonus: "積立を増額（つみたて投資枠）",
  taxableLumpSum: "一括投資（課税口座）",
  minimum: "現金最低額を変更",
};

const valueLabels = {
  rate: "変更後の年利",
  contribution: "変更後の積立額",
  resume: "再開する積立額",
  lumpSum: "一括投資額",
  taxableLumpSum: "一括投資額",
  bonus: "この月だけ加える額",
  minimum: "変更後の現金最低額",
};

function isExtra(kind: string) {
  return kind === "lumpSum" || kind === "taxableLumpSum" || kind === "bonus";
}

interface Props {
  onSplit: (id: string) => void;
  renderSettings: (bonus: ReactNode) => ReactNode;
  cash?: boolean;
  deposit?: boolean;
  regular?: boolean;
  events: readonly PlanEvent[];
  errors?: readonly EventError[];
  startMonth: string;
  endMonth?: string;
  onChange: (events: PlanEvent[]) => void;
}

export default function EventEditor({
  cash,
  renderSettings,
  deposit,
  onSplit,
  regular,
  events,
  errors,
  startMonth,
  endMonth,
  onChange,
}: Props) {
  const details = useRef<HTMLDetailsElement>(null);
  function addEvent(bonus = false) {
    const id = crypto.randomUUID();
    if (details.current) details.current.open = true;
    onChange([
      ...events,
      bonus
        ? {
            id,
            month: startMonth,
            kind: "lumpSum",
            value: "",
            growthPurchase: true,
          }
        : { id, month: startMonth, kind: "contribution", value: "" },
    ]);
    requestAnimationFrame(() => {
      if (details.current?.open) document.getElementById(id + "-kind")?.focus();
    });
  }

  function edit(id: string, patch: Partial<Omit<PlanEvent, "id">>) {
    onChange(
      events.map((event) => (event.id === id ? { ...event, ...patch } : event)),
    );
  }

  const firstError = errors?.find(
    (e) => e.kind || e.month || e.endMonth || e.value,
  );
  return (
    <>
      {renderSettings(
        regular && (
          <button
            type="button"
            className="text-button bonus-buy"
            onClick={() => addEvent(true)}
          >
            <Plus />
            ボーナス投資を追加
          </button>
        ),
      )}
      <details ref={details} className="asset-events">
        <summary>
          条件変更・積立停止/再開・一括投資
          {events.length > 0 && (
            <span className="count">{events.length}件</span>
          )}
          {firstError && (
            <span className="collapsed-error error">
              {firstError.kind ||
                firstError.month ||
                firstError.endMonth ||
                firstError.value}
            </span>
          )}
        </summary>
        <p className="hint intro">
          {events.some((e) => isExtra(e.kind))
            ? "ボーナス・一括投資は指定した年月の1回だけです。"
            : cash
              ? "最低保有額や積立は指定月から変更できます。"
              : "年利と積立額は変更月から適用します。"}
          {regular &&
            events.some((e) => isExtra(e.kind)) &&
            "「内容」で購入先を選べます。"}
          {regular &&
            events.some((e) => e.kind === "bonus") &&
            "増額はボーナス設定に対応する積立契約を想定します。"}
          {regular &&
            events.some((e) => e.kind === "lumpSum" && e.growthPurchase) &&
            "成長枠での購入は両枠の対象商品が前提です。"}
        </p>
        {events.map((event, index) => {
          const error = errors?.[index];
          const { id } = event;
          return (
            <fieldset className="plan-event" key={id}>
              <legend>予定{index + 1}</legend>
              <div className="event-fields">
                <div className="field">
                  <label htmlFor={`${id}-kind`}>内容</label>
                  <select
                    id={`${id}-kind`}
                    value={event.kind}
                    aria-invalid={Boolean(error?.kind)}
                    aria-describedby={
                      error?.kind ? `${id}-kind-error` : undefined
                    }
                    onChange={(e) =>
                      edit(id, {
                        kind: e.target.value as EventKind,
                        growthPurchase:
                          regular && e.target.value === "lumpSum"
                            ? true
                            : undefined,
                        value:
                          isExtra(event.kind) && isExtra(e.target.value)
                            ? event.value
                            : "",
                        endMonth:
                          e.target.value === "pause" ? event.month : undefined,
                      })
                    }
                  >
                    {Object.entries(labels)
                      .filter(
                        ([kind]) =>
                          (regular ||
                            event.kind === kind ||
                            (kind !== "bonus" && kind !== "taxableLumpSum")) &&
                          (kind !== "minimum" || cash || event.kind === kind) &&
                          (kind !== "rate" ||
                            !cash ||
                            deposit ||
                            event.kind === kind),
                      )
                      .map(([kind, label]) => (
                        <option key={kind} value={kind}>
                          {kind === "lumpSum" && regular
                            ? "一括投資（成長投資枠）"
                            : label}
                        </option>
                      ))}
                  </select>
                  {regular &&
                    event.kind === "lumpSum" &&
                    !event.growthPurchase && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => edit(id, { growthPurchase: true })}
                      >
                        成長投資枠で購入する
                      </button>
                    )}
                  {error?.kind && (
                    <p className="error" id={`${id}-kind-error`}>
                      {error.kind}
                    </p>
                  )}
                </div>
                <YearMonthField
                  label={event.kind === "pause" ? "休止開始年月" : "適用年月"}
                  value={event.month}
                  min={startMonth}
                  max={endMonth}
                  error={error?.month}
                  onChange={(month) =>
                    edit(id, {
                      month,
                      endMonth:
                        event.endMonth !== undefined && event.endMonth < month
                          ? month
                          : event.endMonth,
                    })
                  }
                />
                {event.kind === "pause" ? (
                  <>
                    {event.endMonth !== undefined && (
                      <YearMonthField
                        label="休止終了年月"
                        value={event.endMonth}
                        min={event.month}
                        max={endMonth}
                        error={error?.endMonth}
                        onChange={(endMonth) => edit(id, { endMonth })}
                      />
                    )}
                    <label className="check-line">
                      <input
                        type="checkbox"
                        checked={event.endMonth !== undefined}
                        onChange={(e) =>
                          edit(id, {
                            endMonth: e.target.checked
                              ? event.month
                              : undefined,
                          })
                        }
                      />
                      休止終了の翌月から元の額で再開
                    </label>
                  </>
                ) : (
                  <AmountField
                    key={event.kind}
                    label={
                      deposit && event.kind === "rate"
                        ? "変更後の税引後年利"
                        : valueLabels[event.kind]
                    }
                    value={event.value}
                    annualRate={event.kind === "rate"}
                    unit={event.kind === "rate" ? "%" : "円"}
                    error={error?.value}
                    placeholder="入力"
                    onChange={(value) => edit(id, { value })}
                  />
                )}
                {!cash &&
                  ((event.kind === "lumpSum" &&
                    (!regular || event.growthPurchase)) ||
                    (regular && event.kind === "taxableLumpSum")) && (
                    <div className="split-rate">
                      <button
                        type="button"
                        className="text-button"
                        disabled={
                          !event.value.trim() ||
                          !!error?.value ||
                          !!error?.month
                        }
                        onClick={() => onSplit(id)}
                      >
                        一括分を別の資産に分ける
                      </button>
                    </div>
                  )}
              </div>
              <button
                className="remove-event"
                type="button"
                aria-label={`予定${index + 1}を削除`}
                onClick={() =>
                  onChange(events.filter((item) => item.id !== id))
                }
              >
                <Trash2 />
                削除
              </button>
            </fieldset>
          );
        })}
        <button type="button" className="add-event" onClick={() => addEvent()}>
          <Plus />
          予定を追加
        </button>
      </details>
    </>
  );
}
