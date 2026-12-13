import { useId, useState } from "react";
import { formatRate } from "./settlementDisplay";
import { readRate, readYen } from "./engine/planInputs";

type NumericProps = {
  inputId?: string;
  labelNote?: string;
  label: string;
  value: string;
  unit: "円" | "%" | "年" | "か月";
  error?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyAsZero?: boolean;
  annualRate?: boolean;
};

export function AmountField({
  inputId,
  labelNote,
  label,
  value,
  unit,
  error: problem,
  onChange,
  placeholder,
  emptyAsZero,
  annualRate,
}: NumericProps) {
  const generatedId = useId();
  const id = inputId ?? generatedId;
  const [editing, setEditing] = useState(false);
  const [visited, setVisited] = useState(false);
  const partial = /^[+−-]?(?:\d*\.)?$/.test(value.normalize("NFKC"));
  // 空の新規入力欄やマイナス記号だけを入力した瞬間にはエラーを出さない。
  const error =
    (editing && partial) || (!visited && placeholder && !value)
      ? undefined
      : problem;
  const amount = unit === "円" ? readYen(value) : null;
  // フォーカス時に input の値を書き換えると、選択範囲が消えて末尾に追記される。
  const rate = annualRate ? readRate(value) : null;
  const display = rate
    ? formatRate(rate)
    : (amount?.toNumber().toLocaleString("ja-JP") ??
      (emptyAsZero && !value.trim() ? "0" : undefined));
  return (
    <div className="amount-field">
      <label htmlFor={id}>
        {label}
        {labelNote && <small id={id + "-note"}>{labelNote}</small>}
      </label>
      <div className="unit-input">
        <input
          type="text"
          id={id}
          aria-label={label + "（" + unit + "）"}
          inputMode={unit === "%" ? "text" : "numeric"}
          value={value}
          aria-invalid={!!error}
          aria-describedby={
            error ? id + "-error" : labelNote ? id + "-note" : undefined
          }
          placeholder={placeholder}
          onFocus={(e) => {
            setEditing(true);
            if ((emptyAsZero && amount?.isZero()) || rate?.isZero())
              e.currentTarget.select();
          }}
          onBlur={() => {
            setEditing(false);
            setVisited(true);
            if (emptyAsZero && !value.trim()) onChange("0");
            if (rate && display && display !== value && display.length <= 64)
              onChange(display);
          }}
          onChange={(e) => onChange(e.target.value)}
        />
        {display && display !== value && (
          <span
            aria-hidden="true"
            className={display.length > 13 ? "grouped compact" : "grouped"}
          >
            {display}
          </span>
        )}
        <span>{unit}</span>
      </div>
      {error && (
        <p className="error" id={id + "-error"}>
          {error}
        </p>
      )}
    </div>
  );
}

export function RangeField({
  label,
  unit,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
}) {
  const valid = Number.isFinite(value) && value >= min && value <= max;
  if (!valid) return null;
  const track = ((value - min) / (max - min)) * 100 + "%";
  return (
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      aria-valuetext={(step === 0.1 ? value.toFixed(1) : value) + unit}
      style={{ backgroundSize: track + " 4px" }}
      onChange={(e) => onChange(e.target.valueAsNumber)}
    />
  );
}
