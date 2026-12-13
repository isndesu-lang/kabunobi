import { useState } from "react";
import { readYearMonth, toYearMonth } from "./engine/planInputs";
import { policyStartYear } from "./engine/taxPolicy";

type Props = {
  label: string;
  value: string;
  onChange: (month: string) => void;
  min?: string;
  max?: string;
  choices?: readonly string[];
  error?: string;
};

export function japaneseMonth(value: string) {
  const month = readYearMonth(value);
  return month === null
    ? value
    : Math.floor(month / 12) + "年" + ((month % 12) + 1) + "月";
}

// 保存形式は従来の YYYY-MM のまま。途中で期間を短くした場合も予定の年月を勝手に変更しない。
export default function YearMonthField({
  label,
  value,
  onChange,
  min,
  max,
  choices,
  error,
}: Props) {
  const [typingYear, setTypingYear] = useState(false);
  const start = readYearMonth(min ?? "") ?? policyStartYear * 12;
  const end =
    readYearMonth(max ?? "") ?? (new Date().getFullYear() + 100) * 12 + 11;
  const current = readYearMonth(value);
  const firstYear = Math.floor(start / 12);
  const lastYear = Math.max(firstYear, Math.floor(end / 12));
  const allowed = choices ? new Set(choices) : null;
  const years = choices
    ? [...new Set(choices.map((v) => Number(v.slice(0, 4))))]
    : Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i);
  const year = current === null ? null : Math.floor(current / 12);
  if (year !== null && !years.includes(year)) {
    years.push(year);
    years.sort((a, b) => a - b);
  }
  const month = current === null ? 0 : (current % 12) + 1;
  const yearLabel = label.replace(/年月$/, "年");
  const monthLabel = label.replace(/年月$/, "月");
  function monthsFor(y: number) {
    return Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => {
      const index = y * 12 + m - 1;
      if (allowed) return allowed.has(toYearMonth(index));
      return (!min || index >= start) && (!max || index <= end);
    });
  }
  function selectYear(y: number) {
    const valid = monthsFor(y);
    const selected = valid.includes(month) ? month : (valid[0] ?? 1);
    onChange(toYearMonth(y * 12 + selected - 1));
  }
  const valid = year ? monthsFor(year) : [];
  const fixedYear =
    year !== null && years.length === 1 && !!(min || max || choices);
  const fixedMonth = valid.length === 1 && valid[0] === month;
  if (fixedYear && fixedMonth)
    return (
      <div className="fixed-row">
        <span>{label}</span>
        <strong>{japaneseMonth(value)}</strong>
        {error && <p className="error">{error}</p>}
      </div>
    );
  const manual = typingYear && !min && !max && !choices;
  return (
    <fieldset className="date-field">
      <legend>{label}</legend>
      <div className="date-inputs">
        {fixedYear ? (
          <span className="fixed-date">{year}年</span>
        ) : manual ? (
          <div className="manual-year">
            <input
              type="text"
              aria-label={yearLabel}
              autoFocus
              inputMode="numeric"
              maxLength={4}
              value={value.split("-")[0] ?? ""}
              onChange={(e) => {
                const entered = e.target.value
                  .normalize("NFKC")
                  .replace(/\D/g, "");
                onChange(entered + "-" + (value.split("-")[1] || "01"));
              }}
            />
            <button
              type="button"
              className="text-button"
              onClick={() => setTypingYear(false)}
            >
              一覧
            </button>
          </div>
        ) : (
          <select
            aria-label={yearLabel}
            aria-invalid={!!error}
            value={year ?? ""}
            onChange={(e) =>
              e.target.value === "input"
                ? setTypingYear(true)
                : selectYear(Number(e.target.value))
            }
          >
            {year === null && (
              <option value="" disabled>
                年
              </option>
            )}
            {!min && !max && !choices && (
              <option value="input">年を直接入力</option>
            )}
            {years.map((y) => (
              <option key={y} value={y}>
                {y}年
              </option>
            ))}
          </select>
        )}
        {fixedMonth ? (
          <span className="fixed-date">{month}月</span>
        ) : (
          <select
            aria-label={monthLabel}
            aria-invalid={!!error}
            disabled={!year}
            value={month || ""}
            onChange={(e) =>
              onChange(
                toYearMonth(
                  (year ?? firstYear) * 12 + Number(e.target.value) - 1,
                ),
              )
            }
          >
            {!month && (
              <option value="" disabled>
                月
              </option>
            )}
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m} disabled={!valid.includes(m)}>
                {m}月
              </option>
            ))}
          </select>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </fieldset>
  );
}
