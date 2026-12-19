import { bucketNames, buckets, type NisaOpening } from "./engine/nisa";

const fields = {
  bought: "開始前の年内購入額",
  sold: "開始前の年内売却分の取得額",
  outside: "計画外の保有分の取得額",
};
export default function NisaOpeningEditor({
  value,
  startMonth,
  onChange,
}: {
  value: NisaOpening;
  startMonth: string;
  onChange: (v: NisaOpening) => void;
}) {
  const january = startMonth.endsWith("-01");
  return (
    <details className="asset-events">
      <summary>開始時点ですでに使っているNISA枠</summary>
      <p className="hint">
        {startMonth.slice(0, 4)}
        年の購入・売却は、開始月の直前までの計画内外の合計です。「計画外」には、この画面に登録した資産を含めません。
      </p>
      {buckets.map((b) => (
        <fieldset className="asset" key={b}>
          <legend>{bucketNames[b]}</legend>
          <div className="fields">
            {(Object.keys(fields) as (keyof typeof fields)[]).map((key) =>
              january &&
              key !== "outside" &&
              (value[b]?.[key] === undefined ||
                value[b]?.[key] === "0") ? null : (
                <label key={key}>
                  {key !== "outside" && startMonth.slice(0, 4) + "年・"}
                  {fields[key]}（円）
                  <input
                    type="text"
                    inputMode="numeric"
                    value={value[b]?.[key] ?? "0"}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        [b]: { ...value[b], [key]: e.target.value },
                      })
                    }
                  />
                </label>
              ),
            )}
          </div>
        </fieldset>
      ))}
    </details>
  );
}
