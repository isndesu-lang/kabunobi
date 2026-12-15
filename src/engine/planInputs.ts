import { Amount } from "./monthly";

const yenPattern = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/;

// 入力が不正な場合に、該当する理由を1つだけ返す。
export function moneyError(value: string, positive = false) {
  const text = normalize(value);
  if (!value.trim()) return "金額が未入力です。";
  if (text.startsWith("-")) return "金額にマイナスは使えません。";
  const man = /^(\d{1,9}(?:\.\d{1,4})?)万(?:円)?$/.exec(text);
  if (man) {
    const amount = new Amount(man[1]!).times(10000);
    if (amount.lte("1e12"))
      return "円単位で「" + amount.toFixed(0) + "」と入力してください。";
    return "金額が1兆円を超えています。";
  }
  if (!yenPattern.test(text)) return "金額は円単位の整数です。";
  if (positive && /^0+$/.test(text.replaceAll(",", "")))
    return "金額は1円以上です。";
  return "金額が1兆円を超えています。";
}
export function rateError(value: string) {
  const text = normalize(value);
  if (!value.trim()) return "利率が未入力です。";
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text))
    return "利率が数値ではありません。";
  if ((text.split(".")[1]?.length ?? 0) > 6) return "利率は小数第6位までです。";
  return "年利は−100%以下にできません。";
}
export const lastCalendarMonth = 9999 * 12 + 11;

function normalize(value: string) {
  return value.length <= 64
    ? value.normalize("NFKC").trim().replaceAll("−", "-")
    : "";
}

export function readYen(value: string) {
  const text = normalize(value);
  if (!yenPattern.test(text)) return null;
  const amount = new Amount(text.replaceAll(",", ""));
  return amount.lte("1e12") ? amount : null;
}

// 初期残高と通常の積立だけは、金額を消しても試算を続ける。
export function readBaseYen(value: string) {
  return readYen(value.trim() || "0");
}

export function readRate(value: string) {
  const text = normalize(value);
  if (!/^[+-]?(?:\d+(?:\.\d{1,6})?|\.\d{1,6})$/.test(text)) return null;
  const rate = new Amount(text);
  return rate.gt(-100) ? rate : null;
}

function checkDuration(years: string, months: string) {
  const yearText = normalize(years);
  const monthText = normalize(months);
  if (!years.trim()) return { duration: null, error: "年数が未入力です。" };
  if (!/^\d+$/.test(yearText))
    return { duration: null, error: "年数は0以上の整数です。" };
  if (!/^\d+$/.test(monthText) || Number(monthText) > 11)
    return { duration: null, error: "月数は0〜11の整数です。" };
  const duration = Number(yearText) * 12 + Number(monthText);
  if (duration === 0)
    return { duration: null, error: "運用期間は1か月以上です。" };
  if (duration > 1200)
    return { duration: null, error: "運用期間が100年を超えています。" };
  return { duration, error: undefined };
}

export function readDuration(years: string, months: string) {
  return checkDuration(years, months).duration;
}

// 年月を連番にすると、12月から翌年1月への加算にも時刻を使わずに済む。
export function readYearMonth(value: string) {
  const text = normalize(value);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) return null;
  const year = Number(text.slice(0, 4));
  return year > 0 ? year * 12 + Number(text.slice(5)) - 1 : null;
}

export function toYearMonth(index: number) {
  const year = String(Math.floor(index / 12)).padStart(4, "0");
  return `${year}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export function readPeriod(startMonth: string, years: string, months: string) {
  const start = readYearMonth(startMonth);
  const { duration, error: durationError } = checkDuration(years, months);
  const end = start !== null && duration !== null ? start + duration - 1 : null;
  return { start, duration, end, durationError };
}
