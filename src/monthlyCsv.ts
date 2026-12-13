import type { Projection } from "./engine/results";

// 自由入力の資産名は含めず、計算した年月と数値だけを出力する。丸めは画面と同じく最後に行う。
export function monthlyCsv(result: Projection, assetId = "") {
  const asset = result.assets.find((a) => a.id === assetId);
  if (assetId && !asset) throw new Error("出力する資産を選び直してください。");
  const header =
    "年月,積立額（円）,一括投資額（円）,投資元本（円）,月末評価額・税引前（円）,全売却後の手取り（円）,運用損益・税引前（円）,累計売却額（円）,累計支出額（円）,累計納税額（円）,残存取得額（円）,累計実現損益（円）";
  const data = (asset?.rows ?? result.rows).map((row) => {
    const gain = asset
      ? row.balance.minus(row.basis).plus(row.realized)
      : row.balance.plus(row.spent).plus(row.tax).minus(row.principal);
    const values = [
      row.contribution,
      row.lumpSum,
      row.principal,
      row.balance,
      row.afterTax,
      gain,
      row.sold,
      row.spent,
      row.tax,
      row.basis,
      row.realized,
    ];
    return [row.yearMonth, ...values.map((v) => v.toFixed(0))].join(",");
  });
  // Excelで日本語が文字化けしないようにUTF-8 BOMとCRLFを付ける。
  return "\uFEFF" + [header, ...data].join("\r\n") + "\r\n";
}
