# 株のび｜積立・取り崩しシミュレーター

株のびは、NISA・課税口座・預金をまとめて、**積立から取り崩しまでの残高と手取り**を月ごとに試算するWebアプリです。

自分の資産形成を考える中で、「途中で積立額を増やすと、将来の生活費をあと何年分まかなえるか」を知りたくて作りました。資産ごとに利回りと積立額を設定し、途中の増額や一括投資も同じ計画に組み込めます。

**[公開デモを試す](https://isndesu-lang.github.io/kabunobi/)** ・ [使い方](https://isndesu-lang.github.io/kabunobi/guide.html) ・ [売却時の手取りと運用終了後の取り崩し](https://isndesu-lang.github.io/kabunobi/guide.html#sale)

年利5％での20年後の税引前評価額は、月3万円を続けると **約1,217万円**、11年目から月5万円に増やすと **約1,526万円** です。

![架空の試算例。月3万円の積立を2037年1月から5万円に増やす設定と、20年後の税引前評価額15,261,398円までの資産推移](docs/kabunobi.png)

## 約309万円の差を元本と運用益に分ける

2027年1月に初期資産0円で開始し、課税口座で毎月末に積み立てます。想定年利は5％で固定します。

| 積立プラン | 累計元本 | 20年後の評価額（税引前） |
| --- | ---: | ---: |
| 20年間ずっと月3万円 | 7,200,000円 | 12,174,135円 |
| 最初の10年は月3万円、残りの10年は月5万円 | 9,600,000円 | 15,261,398円 |

評価額の差は **3,087,263円**。そのうち2,400,000円が追加した元本で、687,263円が運用益の差です。

[2037年1月に増額する手順](https://isndesu-lang.github.io/kabunobi/guide.html#change) ・ [複利計算との照合テスト](src/insights.test.ts#L54-L108)

## 開発での判断とAIの活用

私は要件と優先順位を決め、試作画面を使って改善点を洗い出しました。設計はCodexと相談し、実装とテストはCodexに依頼しました。公開版の操作確認にはDotsも使いました。

- **複数の資産をどう取り崩すか。** Codexは定率取り崩しと売却順の指定を公開後に追加する案を出しました。私は、残高に応じて毎月の受取額を変えたり、使う資産の順番を決めたりできるよう、両方を[初版](https://github.com/isndesu-lang/kabunobi/blob/9c5f264cd937cab35a5bcae126e5928155176890/README.md?plain=1#L11)に含めました。
- **最初の画面に何を出すか。** プランの管理で入力が煩雑になり、比較機能を一度外しました。再導入時は[プラン比較](src/PlanTools.tsx#L46-L53)を「保存・印刷」にまとめました。[税額とNISA枠の計算条件・参考資料](src/SettlementDetails.tsx#L299-L318)も必要なときだけ開けます。

## 設計と計算の流れ

1. [Reactの入力画面](src/App.tsx#L364)から、運用期間・資産・予定をTypeScriptの計算関数に渡します。
2. [`calculatePortfolio`](src/engine/portfolio.ts#L470) が購入・運用・取り崩しを月ごとに処理します。金額と利回りの計算には [decimal.js](src/engine/monthly.ts) を使います。
3. [月次結果を表示用に整形](src/trend.ts)し、[Chart.jsで評価額と元本を描画](src/ProjectionChart.tsx)します。

**保存と復元**は計算から分離しています。[入力プランをブラウザ内に保存](src/usePlanLibrary.ts)し、[復元時にデータを検証](src/plans.ts#L264)して再計算します。端末間の自動同期はなく、移行にはJSONを使います。

利回りは変更を指定するまで一定で、税額は概算です。損益通算や特定口座の年内精算は対象外です。将来の運用成果を保証するものではありません。[計算の前提と制約](docs/calculation-spec.md)

### 回帰テストの例｜月初に振り替えた預金に利息が付く問題

税引後年利1％の預金100万円を、年利0％の資産へ全額振り替えます。振替先では利息が付かないため、1か月後の総資産の差は預金の利息だけです。

| 振替時点 | 月内の処理順 | 1か月後の総資産 |
| --- | --- | ---: |
| 月初 | 全額振替 → 残高0円に対して利息を計算 | 1,000,000円 |
| 月末 | 預金100万円に対して利息を計算 → 100万円を振替 | 1,000,830円 |

[修正後の処理](src/engine/portfolio.ts#L688-L704)では、月初の振替額を利息計算の前に差し引きます。[回帰テスト](src/insights.test.ts#L334-L348)で両方の金額を確認することで、月初に余分な利息が付く場合も、月末の利息まで消える場合も検出できます。[修正差分を見る（04c1730）](https://github.com/isndesu-lang/kabunobi/commit/04c1730e20664286e8ee992b3da23ec7bf7ba033)

## ローカル開発

[Node.js 24.24.0](.node-version) と npm を使い、リポジトリ直下で実行します。

```sh
npm ci --ignore-scripts
npm run dev
```

[開発サーバー](http://127.0.0.1:5173/) を開きます。検証は別のターミナルで実行できます。

```sh
npm run format:check
npm run lint
npm test
npm run build
```

画面操作は `npm run test:e2e` で検証します。PlaywrightはWindowsではEdgeを使います。ほかの環境では、事前に `npx playwright install chromium` でChromiumを用意します。

プルリクエストと `main` へのpush時に、[CI](.github/workflows/ci.yml) で上の4項目を自動検証します。[実行結果](https://github.com/isndesu-lang/kabunobi/actions/workflows/ci.yml)はGitHub Actionsで確認できます。GitHub Pagesへの[公開処理](.github/workflows/pages.yml)は手動で実行します。
