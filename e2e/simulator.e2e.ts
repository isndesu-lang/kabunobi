import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const click = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const assetName = (page: Page) =>
  page.getByLabel("資産名", { exact: true }).first();
async function rename(page: Page, name: string) {
  if (!(await assetName(page).isVisible()))
    await page.locator(".asset-advanced > summary").first().click();
  await assetName(page).fill(name);
}
async function month(page: Page, label: string, year: string, m: string) {
  await page
    .getByRole("combobox", { name: label + "年", exact: true })
    .selectOption(year);
  await page
    .getByRole("combobox", { name: label + "月", exact: true })
    .selectOption(m);
}
test("預金の年利と運用終了翌月からの取り崩しをグラフに反映", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2027", "1");
  await page.getByLabel("口座区分").selectOption("預金");
  await page.getByLabel("初期資産額（円）").fill("100000");
  await page.getByLabel("税引後の年利（%）").fill("1");
  await click(page, "毎月定額");
  await page.getByLabel("運用終了の翌月から取り崩す").check();
  await page.getByLabel("取り崩し額（円）", { exact: true }).fill("25000");
  await expect(page.locator(".total-value").first()).toContainText("101,000円");
  await expect(page.locator(".trend .projection-note")).toContainText(
    "2028年5月に総資産が0円",
  );
  await page.getByLabel("運用期間の年").fill("2");
  await expect(page.locator(".trend .projection-note")).toContainText(
    "2029年5月に総資産が0円",
  );
});
test("口座をまたいで同じ種類の資産をまとめられる", async ({ page }) => {
  await page.goto("/");
  await page.locator(".asset-advanced > summary").click();
  await page.getByLabel("資産の種類").selectOption("ETF");
  await page.getByLabel("初期資産額（円）").fill("100000");
  await click(page, "資産を追加");
  await page.getByLabel("口座区分").last().selectOption("NISA成長投資枠");
  await page.getByLabel("資産の種類").last().selectOption("ETF");
  await page.getByLabel("初期資産額（円）").last().fill("200000");
  await page.getByText("資産構成比", { exact: true }).click();
  await page.getByLabel("種類別にまとめる").check();
  const groups = page.locator(".allocation li");
  await expect(groups).toHaveCount(1);
  await expect(groups).toContainText("ETF100.0%300,000円");
  await expect(page.locator(".asset-list .editor-row").first()).toContainText(
    "100,000円",
  );
  await page.getByLabel("資産の種類").last().selectOption("その他");
  await page.getByLabel("種類名", { exact: true }).fill("コモディティ");
  await expect(page.getByLabel("口座区分").last()).toHaveValue("その他");
  await page.getByLabel("想定税率（%）").fill("0");
  await expect(page.getByLabel("種類別にまとめる")).toBeChecked();
  await expect(groups.last()).toBeVisible();
  await expect(groups.last()).toContainText("コモディティ");
});
test("その他の税率と種類名を復元し、総資産は円表示だけにする", async ({
  page,
}) => {
  await page.goto("/");
  const account = page.getByLabel("口座区分");
  await account.selectOption("その他");
  await page.getByLabel("種類名", { exact: true }).fill("BTC");
  const tax = page.getByLabel("想定税率（%）");
  await expect(tax).toHaveValue("");
  await tax.fill("30");
  await page.getByLabel("初期資産額（円）").fill("1000000");
  await page.getByLabel("想定年利（%）").fill("10");
  await expect(page.locator(".after-tax strong")).toHaveText("1,070,000円");
  await expect(page.locator(".balances")).not.toContainText("万円");
  await saved(page);
  await page.reload();
  await expect(tax).toHaveValue("30");
  await expect(page.getByLabel("種類名", { exact: true })).toHaveValue("BTC");
  await account.selectOption("課税口座");
  await expect(page.locator(".after-tax strong")).toHaveText("1,079,685円");
  await account.selectOption("その他");
  await expect(tax).toHaveValue("30");
  await expect(page.locator(".after-tax strong")).toHaveText("1,070,000円");
  await tax.fill("101");
  await expect(page.getByText(/税率は0〜100/).first()).toBeVisible();
  await tax.fill("0");
  await expect(page.locator(".total-value")).toHaveText("1,100,000円");
  await expect(page.locator(".after-tax")).toHaveCount(0);
  await account.selectOption("課税口座");
  await expect(tax).toHaveCount(0);
  await expect(page.locator(".after-tax strong")).toHaveText("1,079,685円");
});

test("年ごとの表を下まで送っても列名と見出しが残り、▼で閉じられる", async ({
  page,
}) => {
  await page.goto("/");
  await click(page, "毎月3万円・年5％・20年で試す");
  await page.getByLabel("口座区分").selectOption("NISAつみたて投資枠");
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    const head = page.locator(".yearly > summary");
    await head.click();
    const body = page.locator(".yearly .disclosure-scroll");
    await expect(body).toBeVisible();
    await head.evaluate((el) => el.scrollIntoView({ block: "start" }));
    const oldTop = (await head.boundingBox())!.y;
    const test = await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      const top = el.getBoundingClientRect().top;
      const row = el
        .querySelector("table:last-of-type thead th")!
        .getBoundingClientRect();
      return {
        moved: el.scrollTop > 0,
        sticky: Math.abs(row.top - top) < 2,
        noOverflow: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    expect(test).toEqual({ moved: true, sticky: true, noOverflow: true });
    const box = (await head.boundingBox())!;
    expect(box.y).toBeCloseTo(oldTop, 0);
    await head.click({ position: { x: box.width - 10, y: box.height / 2 } });
    await expect(body).not.toBeVisible();
  }
});

test("320pxの年次表では金額を折り返さず、年月を残して表だけを横に送れる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await page.goto("/");
  await month(page, "運用開始", "2027", "1");
  await page.getByLabel("口座区分").selectOption("その他");
  await page.getByLabel("想定税率（%）").fill("30");
  await page.getByLabel("初期資産額（円）").fill("1000000000");
  await page.getByLabel("毎月の積立額（円）").fill("30000");
  await page.getByLabel("想定年利（%）").fill("5");
  await page.getByLabel("運用期間の年").fill("40");
  await page.locator(".yearly > summary").click();
  const table = page.locator(".yearly .disclosure-scroll");
  await expect(table.locator("tbody tr").last()).toContainText(
    "7,084,464,450円",
  );
  const layout = await table.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    const row = el.querySelector("tbody tr:last-child")!;
    const first = row.querySelector("th")!;
    const left = first.getBoundingClientRect().left;
    el.scrollLeft = el.scrollWidth;
    const amountFits = [...row.querySelectorAll("td")].every((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return (
        range.getClientRects().length === 1 &&
        cell.scrollWidth <= cell.clientWidth + 1
      );
    });
    return {
      amountFits,
      datePinned: Math.abs(first.getBoundingClientRect().left - left) < 1,
      lastVisible:
        row.lastElementChild!.getBoundingClientRect().right <=
        el.getBoundingClientRect().right + 1,
      pageFits: document.documentElement.scrollWidth <= innerWidth,
    };
  });
  expect(layout).toEqual({
    amountFits: true,
    datePinned: true,
    lastVisible: true,
    pageFits: true,
  });
});

test.describe("スマホの予定欄", () => {
  test.use({ hasTouch: true });
  test("ボーナスを3件追加し末尾から閉じても見出しが画面内に残る", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 820 });
    await page.goto("/");
    await month(page, "運用開始", "2027", "1");
    await page.getByLabel("毎月の積立額（円）").fill("30000");
    await page.getByLabel("口座区分").selectOption("NISAつみたて投資枠");
    await page.locator(".nisa-details > summary").tap();
    for (let i = 0; i < 3; i++) {
      await click(page, "ボーナス投資を追加");
      await page
        .getByLabel("適用月", { exact: true })
        .last()
        .selectOption(String(4 + i));
      await page
        .getByLabel("一括投資額（円）")
        .last()
        .fill(String(10000 * (1 + i)));
    }
    const head = page
      .locator(".asset-events > summary")
      .filter({ hasText: "条件変更・積立停止" });
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 820 });
      await page
        .locator(".add-event")
        .evaluate((el) => el.scrollIntoView({ block: "end" }));
      const box = (await head.boundingBox())!;
      expect(box.y).toBeCloseTo(0, 0);
      await page.touchscreen.tap(
        box.x + box.width - 10,
        box.y + box.height / 2,
      );
      await expect(page.locator(".plan-event").first()).toBeHidden();
      await expect(head).toBeInViewport({ ratio: 0.98 });
      if (width === 320) await head.tap();
    }
  });
});

test("スマホで見出し右端を押すと入力エラーや再描画後も閉じたままになる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("/");
  await click(page, "毎月3万円・年5％・20年で試す");
  for (const selector of [
    ".goal",
    ".monthly-disclosure",
    ".yearly",
    ".asset-advanced",
  ]) {
    const section = page.locator(selector).first();
    const summary = section.locator(":scope > summary");
    await summary.click();
    await expect(section).toHaveJSProperty("open", true);
    if (selector === ".asset-advanced") await assetName(page).fill("");
    const size = (await summary.boundingBox())!;
    await summary.click({
      position: { x: size.width - 8, y: size.height / 2 },
    });
    await expect(section).toHaveJSProperty("open", false);
    await page.getByLabel("毎月の積立額（円）").first().fill("10000");
    await expect(section).toHaveJSProperty("open", false);
  }
});

test("初回不足と期間の不足合計を分け、運用後の定額取り崩しでは満額の月数を表示", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2027", "1");
  const balance = page.getByLabel("初期資産額（円）");
  const years = page.getByLabel("運用期間の年");
  await balance.fill("20000000");
  await years.fill("20");
  await click(page, "毎月定額");
  const amount = page.getByLabel("売却額（税引前）（円）");
  await amount.fill("150000");
  const summary = page.locator(".withdrawal-overview");
  await expect(summary).toContainText("11年1か月");
  await expect(page.locator(".shortfall-amounts strong")).toHaveText([
    "初回の不足額 100,000円",
    "運用期間の不足合計 16,000,000円",
  ]);
  await balance.fill("30000000");
  await years.fill("10");
  await amount.fill("200000");
  await page.getByLabel("運用終了の翌月から取り崩す").check();
  await expect(summary).toContainText("月20万円");
  await expect(summary).toContainText("12年6か月");
  await expect(summary).toContainText("2049年6月に総資産が0円");
  await page.getByText("月ごとの明細を見る", { exact: true }).click();
  await click(page, "取り崩し");
  await page.getByLabel("取り崩し年").selectOption("2049");
  await expect(page.locator(".monthly-table tbody tr")).toHaveCount(6);
  await expect(page.locator(".monthly-table .net-paid").last()).toHaveText(
    "200,000円",
  );
  await balance.fill("29999999");
  await expect(summary).toContainText("12年5か月");
  await expect(summary).toContainText("最終月は一部不足");
  await expect(page.locator(".monthly-table .net-paid").last()).toHaveText(
    "199,999円",
  );
});

test("目標月末の不足を示し、税区分が違うグラフには目標線を出さない", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2027", "1");
  const amount = page.getByLabel("毎月の積立額（円）");
  await amount.fill("3万円");
  await expect(page.getByText(/「30000」と入力/).first()).toBeVisible();
  await amount.fill("30000");
  await page.getByText("目標資産額・積立額の逆算").click();
  const goal = page.getByLabel("全資産の目標額（円）");
  await goal.fill("300000");
  await page.getByLabel("目標月", { exact: true }).selectOption("5");
  await expect(page.locator(".goal-value")).toContainText("あと150,000円");
  await goal.fill("150001");
  await expect(page.locator(".goal-meter")).not.toContainText("100.0%");
  await expect(page.locator(".goal-value")).toContainText("あと1円");
  await click(page, "税引前");
  await expect(page.locator(".chart-key")).toContainText(
    "目標線は税引後で表示",
  );
  await saved(page);
  await page.reload();
  await expect(page.getByLabel("目標月", { exact: true })).toHaveValue("5");
  await expect(page.locator(".goal-value")).toContainText("あと1円");
});

async function backup(page: Page) {
  await click(page, "保存・印刷");
  await page
    .getByText("入力データのバックアップ・復元", { exact: true })
    .click();
}
async function sample(page: Page) {
  await page.goto("/");
  await month(page, "運用開始", "2027", "1");
  await page.getByLabel("運用期間の月数").selectOption("1");
  await page.getByLabel("運用期間の年").fill("0");
  await page.getByLabel("初期資産額（円）").fill("1500000");
  await page.getByLabel("購入時の金額が現在の評価額と違う").check();
  await page.getByLabel("購入時の金額（円）").fill("1000000");
  await page.getByLabel("毎月の積立額（円）").fill("0");
  await page.getByLabel("想定年利（%）").fill("0");
  await click(page, "一括");
  await page.getByLabel("売却額（税引前）（円）").fill("300000");
}
const saved = (page: Page) =>
  expect(page.getByText("保存済み", { exact: true })).toBeVisible();
const sales = (page: Page) =>
  page.getByRole("region", { name: "取り崩し1の売却明細", exact: true });

test("公開先が /kabunobi/ でも、その配下のファイルだけで試算できる", async ({
  page,
  baseURL,
}) => {
  const prefix = baseURL + "/kabunobi/";
  const unexpected: string[] = [];
  // ブラウザからはサブディレクトリに見えるまま、配信用の dist をローカルで返す。
  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (!url.startsWith(prefix)) {
      unexpected.push(url);
      return route.abort();
    }
    return route.continue({ url: url.replace(prefix, baseURL + "/") });
  });
  await page.goto("/kabunobi/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("株のび");
  await expect(page.locator(".brand img")).toHaveJSProperty("complete", true);
  expect(
    await page
      .locator(".brand img")
      .evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);
  await page.getByLabel("毎月の積立額（円）").fill("10000");
  await expect(page.locator(".total-value")).toHaveText("120,000円");
  await expect(page.getByRole("heading", { name: "資産推移" })).toBeVisible();
  const chart = await page.locator(".chart-wrap").boundingBox();
  const figures = await page.locator(".key-figures").boundingBox();
  expect(figures!.y).toBeGreaterThanOrEqual(chart!.y + chart!.height);
  expect(unexpected).toEqual([]);
});

test("JavaScriptなしでも株のびと試算例を読み取れ、サイトマップと正規URLが一致する", async ({
  browser,
  baseURL,
  request,
}) => {
  const site = "https://isndesu-lang.github.io/kabunobi/";
  const page = await browser.newPage({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 320, height: 720 },
  });
  try {
    const map = await request.get("/sitemap.xml");
    expect(map.ok()).toBe(true);
    const xml = await map.text();
    for (const path of ["", "guide.html"]) {
      await page.goto("/" + path);
      await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
        "href",
        site + path,
      );
      expect(xml).toContain("<loc>" + site + path + "</loc>");
      await expect(page.locator("link[rel=icon]")).toHaveAttribute(
        "href",
        /favicon\.png$/,
      );
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        "株のび",
      );
      await expect(page.locator("main")).toContainText("取り崩し");
      expect(
        await page.locator("html").evaluate((el) => el.scrollWidth),
      ).toBeLessThanOrEqual(320);
    }
    await page.getByRole("link", { name: "試算画面へ" }).click();
    await expect(page).toHaveURL("/");
    await expect(
      page.locator("meta[name=google-site-verification]"),
    ).toHaveAttribute("content", /\S+/);
    const notices = page.locator("[data-nosnippet]");
    // Playwright のテキスト検索は noscript 自体を除外するため、表示される段落を検証する。
    const message = notices.locator("noscript > p");
    await expect(message).toBeVisible();
    await expect(message).toContainText("JavaScript");
    await expect(notices.locator("#loading-failed")).toHaveCount(1);
    await expect(
      notices.getByRole("link", { name: "入力せずに試算例を見る" }),
    ).toHaveAttribute("href", "./guide.html");
    await page.getByRole("link", { name: "使い方" }).click();
    await expect(page).toHaveURL("/guide.html");
  } finally {
    await page.close();
  }
});

test("試算例のとおり3か月休んで積立を再開すると年末に27万円になる", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2027", "1");
  await page.getByLabel("毎月の積立額（円）").fill("30000");
  await expect(page.locator(".total-value")).toHaveText("360,000円");
  await page
    .getByText("条件変更・積立停止/再開・一括投資", { exact: true })
    .click();
  await click(page, "予定を追加");
  await page.getByLabel("内容", { exact: true }).selectOption("pause");
  await page.getByLabel("休止開始月", { exact: true }).selectOption("4");
  await page.getByLabel("休止終了月", { exact: true }).selectOption("6");
  await expect(page.locator(".total-value")).toHaveText("270,000円");
  await page.getByLabel("休止終了の翌月から元の額で再開").uncheck();
  await expect(page.locator(".total-value")).toHaveText("90,000円");
  await click(page, "1つ前に戻す");
  await page.reload();
  await expect(page.locator(".total-value")).toHaveText("270,000円");
});

test("試算例のNISAと課税口座で実際の納税と全売却後の手取りを区別する", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2027", "1");
  await click(page, "資産を追加");
  const rows = page.locator(".assets .editor-row > button");
  await expect(rows.last()).toHaveAttribute("aria-expanded", "true");
  await rows.first().click();
  await page.getByLabel("口座区分").first().selectOption("NISA成長投資枠");
  for (const i of [0, 1]) {
    if (i) await rows.nth(i).click();
    await page.getByLabel("初期資産額（円）").nth(i).fill("1000000");
    await page.getByLabel("想定年利（%）").nth(i).fill("10");
  }
  await expect(page.locator(".total-value")).toHaveText("2,200,000円");
  await expect(page.locator(".after-tax strong")).toHaveText("2,179,685円");
  await expect(page.locator(".breakdown dd").last()).toHaveText("0円");
});

test("保存容量不足でも入力を保ち、再試行で最後の編集を保存できる", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (
        key === "jp.asset-plan-simulator.library.v1" &&
        sessionStorage.getItem("quota-test") !== "allow"
      )
        throw new DOMException("Storage full", "QuotaExceededError");
      return write.call(this, key, value);
    };
  });
  await page.goto("/");
  await rename(page, "容量回復");
  await expect(page.getByText(/保存できませんでした/)).toBeVisible();
  await expect(assetName(page)).toHaveValue("容量回復");
  await page.evaluate(() => sessionStorage.setItem("quota-test", "allow"));
  await page.getByRole("button", { name: "今すぐ保存" }).click();
  await saved(page);
  await page.reload();
  await expect(assetName(page)).toHaveValue("容量回復");
});

test("NISA枠超過の月を知らせ、入力を修正すると結果が戻る", async ({ page }) => {
  await page.goto("/");
  await month(page, "運用開始", "2039", "1");
  await page.getByLabel("初期資産額（円）", { exact: true }).fill("0");
  await page
    .getByLabel("口座区分", { exact: true })
    .selectOption("NISAつみたて投資枠");
  await page.getByLabel("毎月の積立額（円）", { exact: true }).fill("1200001");
  await expect(page.getByRole("region", { name: "試算結果" })).toContainText(
    "2039年1月につみたて投資枠の年間投資枠を超えます",
  );
  await expect(page.getByText("超過分の設定を変更")).toHaveCount(0);
  await page.locator(".nisa-details:visible > summary").click();
  await page.getByLabel("NISA枠を超えた分").selectOption("strict");
  await expect(page.getByText(/2039-01.*年間投資枠を1円/)).toBeVisible();
  await expect(page.getByRole("img", { name: /の推移/ })).toHaveCount(0);
  await page.getByLabel("毎月の積立額（円）", { exact: true }).fill("100000");
  await expect(page.getByRole("img", { name: /の推移/ })).toBeVisible();
  await expect(page.getByLabel("明細の年", { exact: true })).toHaveCount(0);
  await page.getByLabel("明細の月", { exact: true }).selectOption("12");
  await expect(
    page.locator(".nisa-totals tbody tr").first().locator("td").last(),
  ).toHaveText("0円");
  const heading = page.getByRole("heading", { name: "取引明細・NISA枠" });
  await expect(heading).toBeVisible();
  await expect(heading.locator("svg")).toHaveCount(0);
  const policy = page.getByText("税額とNISA枠の計算条件", { exact: true });
  await expect(policy.locator("svg")).toHaveCount(0);
  await policy.click();
  await expect(page.getByText(/利益にだけ課税します/)).toBeVisible();
});

test("画面で指定資産の税額・手取りを確認し、手取り指定とNISAに切り替える", async ({
  page,
}) => {
  await sample(page);
  await expect(
    sales(page).getByRole("cell", { name: "20,315円", exact: true }),
  ).toBeVisible();
  await expect(
    sales(page).getByRole("cell", { name: "279,685円", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".reporting")).toContainText("101,575円");
  await expect(page.locator(".reporting")).toContainText("800,000円");
  const basis = page.getByLabel("指定する金額の基準");
  page.once("dialog", (dialog) => dialog.dismiss());
  await basis.selectOption("net");
  await expect(basis).toHaveValue("gross");
  await expect(sales(page)).toContainText("279,685円");
  page.once("dialog", (dialog) => dialog.accept());
  await basis.selectOption("net");
  await page
    .getByLabel("手取り額（税引後）（円）", { exact: true })
    .fill("279685");
  await expect(
    sales(page).getByRole("cell", { name: "300,000円", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("口座区分", { exact: true })
    .selectOption("NISA成長投資枠");
  await expect(
    sales(page).getByRole("cell", { name: "0円", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "グラフの評価基準" }),
  ).toHaveCount(0);
  await click(page, "毎月定率");
  await page.getByLabel("年間取り崩し率（%）").fill("4");
  await expect(
    sales(page).getByRole("cell", { name: "5,000円", exact: true }),
  ).toHaveCount(2);
  await click(page, "毎月定額");
  await page.getByLabel("取り崩し額（円）", { exact: true }).fill("100000");
  await expect(
    sales(page).getByRole("cell", { name: "100,000円", exact: true }),
  ).toHaveCount(2);
});

test("ブラウザに1件だけ自動保存し、目標・入力・結果を再開する", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: /プラン比較|新規プラン|プランの管理/ }),
  ).toHaveCount(0);
  await expect(page.getByLabel("グラフ・明細の対象")).toHaveCount(0);
  await expect(page.getByLabel("目標の基準")).toHaveCount(0);
  await page.getByLabel("初期資産額（円）").fill("1000000");
  await page.getByText("目標資産額・積立額の逆算").click();
  await page.getByLabel("全資産の目標額（円）").fill("1000000");
  await expect(page.getByText(/運用開始時に到達/)).toBeVisible();
  await page.getByLabel("毎月の積立額（円）").fill("20000");
  await saved(page);
  await page.reload();
  await expect(page.getByLabel("毎月の積立額（円）")).toHaveValue("20000");
  await expect(page.getByLabel("全資産の目標額（円）")).toHaveValue("1000000");
  await expect(page.getByRole("region", { name: "試算結果" })).toContainText(
    "1,240,000円",
  );
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("jp.asset-plan-simulator.library.v1")!)
          .plans.length,
    ),
  ).toBe(1);
});

test("実際のJSON書き出し・再取込みと未知の制度版の拒否", async ({ page }) => {
  await sample(page);
  await backup(page);
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "入力条件を保存（JSON）" }).click();
  const file = await downloading,
    path = await file.path();
  const raw = await readFile(path!);
  await click(page, "閉じる");
  await page.getByLabel("売却額（税引前）（円）").fill("50000");
  await backup(page);
  const upload = page.getByLabel(/バックアップから復元/);
  await upload.setInputFiles({
    name: "plan.json",
    mimeType: "application/json",
    buffer: raw,
  });
  page.once("dialog", (d) => d.dismiss());
  await click(page, "復元する");
  await expect(page.getByLabel("売却額（税引前）（円）")).toHaveValue("50000");
  page.once("dialog", (d) => d.accept());
  await click(page, "復元する");
  await saved(page);
  await expect(sales(page)).toContainText("279,685円");
  await backup(page);
  const invalid = JSON.parse(raw.toString());
  invalid.plans[0].policyVersion = "unknown";
  await upload.setInputFiles({
    name: "unsupported.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(invalid)),
  });
  await expect(page.getByText(/税制の版が異なる/)).toBeVisible();
  await expect(page.getByRole("button", { name: "復元する" })).toHaveCount(0);
  await click(page, "閉じる");
  await expect(sales(page)).toContainText("279,685円");
});

test("別タブの同時編集を検知し、編集分を別名で復元する", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await rename(page, "元の計画");
  await saved(page);
  const other = await context.newPage();
  await other.goto("/");
  await rename(page, "先に保存");
  await saved(page);
  await expect(other.getByText(/別のタブの更新があります/)).toBeVisible();
  await rename(other, "別タブの編集");
  await other.getByRole("button", { name: "編集中の計画を別名で保存" }).click();
  await expect(
    other.getByText("別名で保存済み", { exact: true }),
  ).toBeVisible();
  await other.reload();
  await expect(assetName(other)).toHaveValue("別タブの編集");
  await backup(other);
  await other.getByRole("button", { name: "開く", exact: true }).click();
  await expect(assetName(other)).toHaveValue("先に保存");
});

test("スマートフォン幅でグラフ・構成比・数値表を使い、通信先はローカルのみ", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const external: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith(baseURL! + "/")) external.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "資産を追加", exact: true }).click();
  await page.getByLabel("資産名", { exact: true }).nth(1).fill("生活費の現金");
  await page
    .getByLabel("口座区分", { exact: true })
    .nth(1)
    .selectOption("現金");
  await page
    .getByLabel("初期資産額（円）", { exact: true })
    .nth(1)
    .fill("500000");
  await page.getByText("資産構成比", { exact: true }).click();
  await expect(
    page.getByText("終了時の資産構成比", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "資産構成比" })).toContainText(
    "生活費の現金",
  );
  await page.getByLabel("グラフ・明細の対象").selectOption({ index: 2 });
  const chart = page.getByRole("img", { name: /生活費の現金の推移/ });
  await expect(chart).toBeVisible();
  expect(
    await chart.evaluate((e) => {
      const c = e as HTMLCanvasElement;
      return (
        c.width > 0 &&
        c.height > 0 &&
        c
          .getContext("2d")!
          .getImageData(0, 0, c.width, c.height)
          .data.some((v) => v > 0)
      );
    }),
  ).toBe(true);
  await page.getByText("月ごとの明細を見る", { exact: true }).click();
  const monthly = page.getByRole("region", { name: "月次明細" });
  await expect(monthly).toContainText("500,000円");
  await expect(monthly.getByRole("rowheader").first()).toHaveText(
    /^\d{4}-\d{2}$/,
  );
  await expect(monthly).not.toContainText("か月目");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(external).toEqual([]);
});

test("カレンダーを使わずに期間内の一括投資と取り崩しの年月を選べる", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("input[type=month]")).toHaveCount(0);
  await expect(
    page.getByText("入力データのバックアップ・復元", { exact: true }),
  ).not.toBeVisible();
  await page.getByLabel("初期資産額（円）").fill("1000000");
  await page.getByLabel("毎月の積立額（円）").fill("10000");
  await page.getByLabel("想定年利（%）").fill("5");
  await month(page, "運用開始", "2032", "9");
  await expect(page.getByText(/運用終了 2033年8月/)).toHaveCount(0);
  await page
    .getByText("条件変更・積立停止/再開・一括投資", { exact: true })
    .click();
  await click(page, "予定を追加");
  await page.getByLabel("内容", { exact: true }).selectOption("lumpSum");
  await page.getByLabel("一括投資額（円）").fill("250000");
  await expect(
    page.getByLabel("適用月", { exact: true }).locator('option[value="8"]'),
  ).toBeDisabled();
  await month(page, "適用", "2033", "1");
  await expect(
    page.getByLabel("適用月", { exact: true }).locator('option[value="9"]'),
  ).toBeDisabled();
  await click(page, "毎月定額");
  await page.getByLabel("売却額（税引前）（円）").fill("50000");
  await month(page, "開始", "2033", "4");
  await page.getByLabel("終了月を指定しない").uncheck();
  await expect(page.getByLabel("終了年", { exact: true })).toHaveCount(0);
  await page.getByLabel("終了月", { exact: true }).selectOption("5");
  await expect(page.locator(".key-figures")).toContainText("1,370,000円");
  await page.getByText("試算の内訳", { exact: true }).click();
  await expect(
    page.locator(".breakdown").getByText("100,000円", { exact: true }).first(),
  ).toBeVisible();
  await saved(page);
  await page.reload();
  await expect(page.getByLabel("開始月", { exact: true })).toHaveValue("4");
  await expect(page.getByLabel("終了月", { exact: true })).toHaveValue("5");
  await click(page, "取り崩しを追加");
  await page
    .locator(".next-rule")
    .getByRole("button", { name: "一括", exact: true })
    .click();
  await expect(
    page.locator(".withdrawals .editor-row > button").first(),
  ).toHaveAttribute("aria-expanded", "false");
  await page.getByLabel("売却額（税引前）（円）").last().fill("10000");
  await month(page, "実行", "2033", "6");
  await expect(
    page.getByRole("region", { name: "取引明細", exact: true }),
  ).toBeVisible();
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "この取り崩しを削除" }).last().click();
  await click(page, "なし");
  await expect(page.getByLabel("売却額（税引前）（円）")).toHaveCount(0);
});

test("利回りを再入力してもグラフで選択した税引後表示を維持する", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2035", "6");
  await page.getByLabel("初期資産額（円）").fill("10000");
  await page.getByLabel("運用期間の年").fill("2");
  await page.getByText("グラフの表示期間", { exact: true }).click();
  await expect(page.getByLabel("グラフ終了年", { exact: true })).toHaveValue(
    "2037",
  );
  await expect(page.getByLabel("グラフ終了月", { exact: true })).toHaveValue(
    "5",
  );

  await expect(page.getByLabel("運用期間の年")).toHaveValue("2");
  await click(page, "税引後");
  const rate = page.getByLabel("想定年利（%）");
  await rate.fill("-");
  await expect(page.locator(".last-result canvas")).toBeVisible();
  await expect(page.locator(".stale-label")).toContainText("前回の試算");
  await rate.fill("-2.5");
  await expect(page.getByRole("region", { name: "資産推移" })).toContainText(
    "評価額（税引後）",
  );
  await click(page, "税引前");
  await expect(page.getByRole("region", { name: "資産推移" })).toContainText(
    "評価額（税引前）",
  );
});

test("狭い画面でも予定と取り崩しの年月を枠内で操作できる", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await page.goto("/");
  await page
    .getByText("条件変更・積立停止/再開・一括投資", { exact: true })
    .click();
  await click(page, "予定を追加");
  await page.getByLabel("内容", { exact: true }).selectOption("pause");
  await click(page, "毎月定率");
  await page.getByLabel("年間取り崩し率（%）").fill("4");
  await page.getByLabel("終了月を指定しない").uncheck();
  await expect(
    page.getByRole("region", { name: "取引明細", exact: true }),
  ).toBeVisible();
  for (const width of [320, 390, 856, 994, 1440]) {
    await page.setViewportSize({ width, height: 780 });
    const dates = page.locator(".controls .date-field");
    await expect(dates).toHaveCount(5);
    await expect
      .poll(() =>
        dates.evaluateAll((sets) =>
          sets.every((field) => {
            const box = field.getBoundingClientRect();
            return Array.from(field.querySelectorAll("select")).every((el) => {
              const rect = el.getBoundingClientRect();
              return (
                rect.width >= 60 &&
                rect.left >= box.left - 1 &&
                rect.right <= box.right + 1
              );
            });
          }),
        ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
  }
});

test("開始年の直接入力で月が変わらず、以前の予定も勝手に移動しない", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2035", "9");
  await click(page, "一括");
  await page.getByLabel("売却額（税引前）（円）").fill("10000");
  await page.getByLabel("運用開始年", { exact: true }).selectOption("input");
  const year = page.getByRole("textbox", { name: "運用開始年", exact: true });
  await year.fill("");
  await year.pressSequentially("2150");
  await click(page, "一覧");
  await expect(page.getByLabel("運用開始月", { exact: true })).toHaveValue("9");
  await expect(page.getByLabel("実行年", { exact: true })).toHaveValue("2035");
  await expect(page.locator(".result-pending")).toContainText(
    "取り崩しの年月が運用期間外",
  );
  await click(page, "取り崩しを修正");
  await month(page, "実行", "2150", "9");
  await expect(page.getByRole("region", { name: "試算結果" })).toBeVisible();
});
test("確定した項目は選ばせず、現金を追加したときだけ売却代金の使い道を選べる", async ({
  page,
}) => {
  await sample(page);
  const src = page.getByRole("combobox", { name: "取り崩す資産", exact: true });
  const dest = page.getByLabel("売却代金の使い道");
  await expect(src).toHaveCount(0);
  await expect(dest).toHaveCount(0);
  await expect(page.getByLabel("実行月", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("明細の月", { exact: true })).toHaveCount(0);
  await expect(page.locator(".withdrawals")).toContainText("資産1（課税口座）");
  await click(page, "資産を追加");
  await page.getByLabel("口座区分").last().selectOption("NISA成長投資枠");
  await expect(src.locator("option")).toHaveCount(2);
  await expect(dest).toHaveCount(0);
  await src.selectOption({ index: 1 });
  await expect(page.getByLabel("指定する金額の基準")).toHaveCount(0);
  await src.selectOption({ index: 0 });
  await page.getByLabel("口座区分").last().selectOption("現金");
  await expect(dest).toHaveValue("");
  await expect(page.getByRole("region", { name: "試算結果" })).toContainText(
    "1,200,000円",
  );
  await dest.selectOption({ index: 1 });
  await expect(src).toHaveCount(0);
  await expect(page.getByRole("region", { name: "試算結果" })).toContainText(
    "1,479,685円",
  );
  await dest.selectOption("");
  await src.selectOption({ index: 1 });
  await expect(dest).toHaveCount(0);
});
test("残高のCSVと印刷用レポートは同じ計算結果を使う", async ({ page }) => {
  await sample(page);
  await expect(page).toHaveTitle(
    "株のび | 株式・投資信託の積立・取り崩しシミュレーター",
  );
  await expect(page.locator(".key-figures dd")).toHaveText([
    "1,000,000円",
    "+500,000円",
    "+398,425円",
  ]);
  await expect(page.locator(".breakdown dd")).toHaveText([
    "1,500,000円",
    "300,000円",
    "279,685円",
    "20,315円",
  ]);
  await expect(
    page.locator(".reporting .hint").filter({ hasText: "追加税額" }),
  ).toContainText("81,260円");
  await expect(page.getByRole("banner")).toContainText("株のび");
  await click(page, "保存・印刷");
  await expect(page.getByRole("dialog")).not.toContainText("任意");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: /月別データを保存/ }).click();
  const csv = await readFile((await (await downloading).path())!, "utf-8");
  expect(csv).toContain(
    "2027-01,0,0,1000000,1200000,1118740,500000,300000,279685,20315,800000,100000",
  );
  await page.evaluate(() => {
    window.print = () => window.dispatchEvent(new Event("beforeprint"));
  });
  await page.getByRole("button", { name: /印刷・PDF保存/ }).click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-report h1")).toContainText("株のび");
  await expect(page.locator(".print-report")).toContainText("1,118,740円");
  await expect(page.locator(".print-report canvas")).toBeVisible();
  await expect(page.locator(".print-report .key-figures")).toContainText(
    "+398,425円",
  );
  await expect(page.locator(".print-report")).toContainText("300,000円");
  await expect(page.locator("main")).toBeHidden();
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  await page.emulateMedia({ media: "screen" });
  await expect(page.locator("main")).toBeVisible();
});
test("期間エラーは原因1件だけを示し、不正な値を出力しない", async ({
  page,
}) => {
  await page.goto("/");
  const years = page.getByLabel("運用期間の年");
  const months = page.getByLabel("運用期間の月数");
  await expect(months.locator("option")).toHaveCount(12);
  await years.fill("0");
  await expect(page.locator(".error")).toHaveText([
    "運用期間は1か月以上です。",
  ]);
  await months.selectOption("1");
  await expect(page.locator(".error")).toHaveCount(0);
  await years.fill("100");
  await expect(page.locator(".error")).toHaveText([
    "運用期間が100年を超えています。",
  ]);
  await click(page, "保存・印刷");
  await expect(
    page.getByRole("button", { name: /月別データを保存/ }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /印刷・PDF保存/ }),
  ).toBeDisabled();
  await click(page, "閉じる");
  await months.selectOption("0");
  await expect(months).toHaveCount(0);
  await expect(page.getByRole("region", { name: "試算結果" })).toBeVisible();
  await years.fill("1");
  await page.getByLabel("初期資産額（円）").fill("-100");
  await expect(page.locator(".error")).toHaveText([
    "金額にマイナスは使えません。",
  ]);
  await page.getByLabel("初期資産額（円）").fill("0");
  await page.getByLabel("想定年利（%）").fill("-100");
  await expect(page.locator(".error")).toHaveText([
    "年利は−100%以下にできません。",
  ]);
});

test("入力途中で警告を繰り返さず、欄を離れたら該当する理由を表示する", async ({
  page,
}) => {
  await page.goto("/");
  const year = page.getByLabel("運用期間の年");
  await year.fill("");
  await expect(page.locator(".error:visible")).toHaveCount(0);
  await year.blur();
  await expect(page.locator(".error:visible")).toHaveText([
    "年数が未入力です。",
  ]);
  await year.fill("3");
  await click(page, "毎月定率");
  await expect(page.locator(".error:visible")).toHaveCount(0);
  const amount = page.getByLabel("年間取り崩し率（%）");
  await amount.fill("-");
  await expect(page.locator(".error:visible")).toHaveCount(0);
  await amount.fill("-3");
  await expect(page.locator(".error:visible")).toHaveText([
    "取り崩し率が0%未満です。",
  ]);
  await amount.fill("4");
  await expect(page.getByRole("region", { name: "試算結果" })).toBeVisible();
});

test("原資を2件とも使う場合は選び直さずに優先順位・割合を変更できる", async ({
  page,
}) => {
  await sample(page);
  await click(page, "資産を追加");
  await page.getByLabel("初期資産額（円）").last().fill("500000");
  await click(page, "取り崩す資産を追加");
  await expect(
    page.getByRole("combobox", { name: /取り崩す資産/ }),
  ).toHaveCount(0);
  await click(page, "原資2の順位を上げる");
  await expect(sales(page).locator("tbody tr").first()).toContainText("資産2");
  await page.getByLabel("売却する順番・割合").selectOption("weighted");
  await page.getByLabel("割合1（%）").fill("40");
  await page.getByLabel("割合2（%）").fill("60");
  await expect(sales(page).locator("tbody tr").first()).toContainText(
    "120,000円",
  );
  await expect(sales(page).locator("tbody tr").last()).toContainText(
    "180,000円",
  );
});

test("旧版の複数プランを消さずに自動保存し、以前のデータを開ける", async ({
  page,
}) => {
  await page.goto("/");
  await rename(page, "従来の入力");
  await saved(page);
  await page.evaluate(() => {
    const key = "jp.asset-plan-simulator.library.v1";
    const old = JSON.parse(localStorage.getItem(key)!);
    const second = structuredClone(old.plans[0]);
    second.name = "旧プラン";
    second.assets[0].name = "以前の資産";
    second.id = "p2";
    old.plans.push(second);
    localStorage.setItem(key, JSON.stringify(old));
  });
  await page.reload();
  await rename(page, "現在の入力");
  await saved(page);
  await backup(page);
  await expect(
    page.locator(".restore-list").getByText(/旧プラン/),
  ).toBeVisible();
  await click(page, "開く");
  await expect(assetName(page)).toHaveValue("以前の資産");
  await saved(page);
  await backup(page);
  await click(page, "開く");
  await expect(assetName(page)).toHaveValue("現在の入力");
});

test("初回は積立欄へ移動でき、連続入力を1回で戻せる。試算例は同じタブで開く", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/");
  const input = page.getByLabel("毎月の積立額（円）");
  const undo = page.getByRole("button", { name: "1つ前に戻す" });
  await expect(page.locator(".controls .edit-actions button")).toHaveText([
    "1つ前に戻す",
    "やり直す",
  ]);
  await expect(undo).toBeDisabled();
  await click(page, "毎月3万円・年5％・20年で試す");
  await expect(page.locator(".key-figures dd").first()).toHaveText(
    "7,200,000円",
  );
  await undo.click();
  await expect(input).toHaveValue("0");
  await click(page, "積立額を入力する");
  await expect(input).toBeFocused();
  await input.pressSequentially("30000");
  await expect(page.locator(".total-value")).toHaveText("360,000円");
  await undo.click();
  await expect(input).toHaveValue("0");
  await expect(undo).toBeDisabled();
  await input.fill("5000");
  const rate = page.getByLabel("想定年利（%）");
  await rate.fill("8");
  await rate.blur();
  await undo.click();
  await expect(rate).toHaveValue("0.0");
  await expect(input).toHaveValue("5000");
  await click(page, "使い方");
  await expect(page.locator('a[href="./guide.html"]')).toHaveCount(1);
  await page.getByRole("link", { name: "株のびの使い方と試算例" }).click();
  await expect(page).toHaveURL("/guide.html");
  await page.getByRole("link", { name: "試算画面へ" }).click();
  await expect(input).toHaveValue("5000");
  await expect(undo).toBeDisabled();
  await click(page, "使い方");
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "株のびの使い方と試算例" })
    .click();
  await expect(page).toHaveURL("/guide.html");
});

test("自動調整前の計画でも超過月からワンクリックで試算し、実際の入金だけが反映される", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2039", "1");
  await page.getByLabel("口座区分").selectOption("NISAつみたて投資枠");
  await page.getByLabel("毎月の積立額（円）").fill("250000");
  const key = "jp.asset-plan-simulator.library.v1";
  await expect
    .poll(() =>
      page.evaluate(
        (k) =>
          JSON.parse(localStorage.getItem(k)!).plans[0].assets[0].monthlyYen,
        key,
      ),
    )
    .toBe("250000");
  await page.evaluate((k) => {
    const data = JSON.parse(localStorage.getItem(k)!);
    delete data.plans[0].autoLimitNisa;
    localStorage.setItem(k, JSON.stringify(data));
  }, key);
  await page.reload();
  await expect(page.locator(".invalid-result")).toContainText("2039-05");
  await click(page, "残り枠に合わせて購入額を調整する");
  await expect(page.locator(".total-value")).toHaveText("1,200,000円");
  await expect(page.locator(".notices")).toContainText("1,800,000円");
  await page.getByLabel("明細の月", { exact: true }).selectOption("12");
  await click(page, "2039年5月の明細");
  await expect(page.locator(".purchase-total strong")).toHaveText("200,000円");
  await expect(page.locator(".purchase-skipped strong")).toHaveText("50,000円");
  await expect(page.locator(".transactions")).toBeFocused();
  await page.reload();
  await expect(page.getByLabel("毎月の積立額（円）")).toHaveValue("250000");
  await expect(page.getByLabel("NISA枠を超えた分")).toHaveValue("skip");
  await expect(page.locator(".total-value")).toHaveText("1,200,000円");
});

test("つみたて枠から成長枠への振り分けと見送りを同時に表示し、再読込でも維持する", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/");
  await month(page, "運用開始", "2039", "1");
  await page.getByLabel("口座区分").selectOption("NISAつみたて投資枠");
  await page.getByLabel("毎月の積立額（円）").fill("350000");
  await page.locator(".nisa-details:visible > summary").click();
  const mode = page.getByLabel("NISA枠を超えた分");
  await mode.selectOption("growth");
  await expect(page.locator(".total-value")).toHaveText("3,600,000円");
  await expect(page.locator(".notices")).toContainText(
    "成長投資枠で2,400,000円購入、600,000円見送り",
  );
  await expect(page.locator(".balances")).toContainText("税引前・税引後共通");
  await expect(page.locator(".key-figures dd")).toHaveText([
    "3,600,000円",
    "0円",
  ]);
  await expect(page.locator(".after-tax")).toHaveCount(0);
  await page.getByRole("button", { name: "2039年4月の明細" }).click();
  await expect(
    page.locator(".nisa-totals tbody tr").nth(1).locator("td").first(),
  ).toHaveText("200,000円");
  await page.getByLabel("明細の月", { exact: true }).selectOption("11");
  await expect(page.locator(".purchase-total strong")).toHaveText("100,000円");
  await expect(page.locator(".purchase-skipped strong")).toHaveText(
    "250,000円",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.reload();
  await expect(mode).toHaveValue("growth");
  await expect(page.locator(".total-value")).toHaveText("3,600,000円");
  await page.getByLabel("口座区分").selectOption("NISA成長投資枠");
  await expect(mode.locator('option[value="growth"]')).toHaveCount(0);
  await expect(page.locator(".total-value")).toHaveText("2,400,000円");
});

test("積立の基本項目から両枠と課税口座を一度に設定し、残り枠と購入先を照合できる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/");
  await expect(assetName(page)).not.toBeVisible();
  await page.getByLabel("毎月の積立額（円）").fill("350000");
  await month(page, "運用開始", "2039", "1");
  await page.getByLabel("口座区分").selectOption("NISAつみたて投資枠");
  await page.locator(".nisa-details:visible > summary").click();
  const mode = page.getByLabel("NISA枠を超えた分");
  await mode.selectOption({ label: "成長投資枠 → 残りは課税口座" });
  await expect(page.locator(".total-value")).toHaveText("4,200,000円");
  await expect(page.locator(".notices")).toContainText(
    "成長投資枠で2,400,000円購入、課税口座で600,000円購入",
  );
  await page.getByLabel("明細の月", { exact: true }).selectOption("11");
  await expect(page.locator(".purchase-total strong")).toHaveText("350,000円");
  await expect(page.locator(".nisa-totals tbody td")).toHaveText([
    "0円",
    "0円",
    "100,000円",
    "0円",
    "250,000円",
    "—",
  ]);
  await expect(page.locator(".purchase-skipped")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await saved(page);
  await page.reload();
  await expect(mode).toHaveValue("growth-taxable");
  await expect(page.locator(".total-value")).toHaveText("4,200,000円");
});

test("枠超過分を課税口座へ振り分け、再読込、初期化と取り消し", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2039", "1");
  await page.getByLabel("口座区分").selectOption("NISAつみたて投資枠");
  await page.getByLabel("毎月の積立額（円）").fill("250000");
  await page.locator(".nisa-details:visible > summary").click();
  await page.getByLabel("NISA枠を超えた分").selectOption("taxable");
  await expect(page.locator(".total-value")).toHaveText("3,000,000円");
  await expect(page.locator(".notices")).toContainText(
    "課税口座で1,800,000円購入",
  );
  await saved(page);
  await page.reload();
  await expect(page.getByLabel("NISA枠を超えた分")).toHaveValue("taxable");
  await click(page, "一括");
  await page
    .getByRole("combobox", { name: "取り崩す資産", exact: true })
    .selectOption({ index: 1 });
  await page.getByLabel("実行月", { exact: true }).selectOption("5");
  await page.getByLabel("売却額（税引前）（円）").fill("3000");
  page.once("dialog", (d) => d.dismiss());
  await click(page, "保存・印刷");
  await click(page, "入力をすべて消す");
  await expect(page.locator(".total-value")).toHaveText("2,997,000円");
  page.once("dialog", (d) => d.accept());
  await click(page, "保存・印刷");
  await click(page, "入力をすべて消す");
  await expect(page.locator(".total-value")).toHaveCount(0);
  await click(page, "1つ前に戻す");
  await expect(page.locator(".total-value")).toHaveText("2,997,000円");
});

test("不足額は上部と印刷に表示し、不足月に移動できる。取引明細では資産名と口座を表示する", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2027", "1");
  await page.getByLabel("初期資産額（円）").fill("530000");
  await click(page, "毎月定額");
  await page.getByLabel("売却額（税引前）（円）").fill("500000");
  await expect(page.locator(".notices")).toContainText("470,000円");
  await expect(page.locator(".notices")).toContainText("30,000円");
  await click(page, "2027年2月の明細");
  await expect(page.locator(".transactions")).toContainText("不足 470,000円");
  await expect(sales(page)).toContainText("資産1（課税口座）");
  await expect(sales(page)).not.toContainText("資産1（資産1）");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByLabel("指定する金額の基準").selectOption("net");
  await expect(page.getByLabel("手取り額（税引後）（円）")).toHaveValue(
    "500000",
  );
  await expect(page.locator(".notices")).toContainText("手取り");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(".print-report")).toContainText("470,000円");
});

test("初期資産・積立の空欄は0円、運用年数の未入力は入力を止めても知らせる", async ({
  page,
}) => {
  await page.goto("/");
  const initial = page.getByLabel("初期資産額（円）");
  const monthly = page.getByLabel("毎月の積立額（円）");
  const result = page.getByRole("region", { name: "試算結果" });
  await expect(initial).toHaveValue("0");
  await expect(monthly).toHaveValue("0");
  await expect(page.getByLabel("想定年利（%）")).toHaveValue("0.0");
  await initial.fill("100000");
  await monthly.fill("20000");
  await initial.clear();
  await expect(result.locator(".total-value")).toHaveText("240,000円");
  await monthly.clear();
  await expect(result.locator(".total-value")).toHaveCount(0);
  await monthly.blur();
  await expect(initial).toHaveValue("0");
  await expect(monthly).toHaveValue("0");
  const years = page.getByLabel("運用期間の年");
  await years.clear();
  await expect(page.getByText("年数が未入力です。")).toBeVisible();
  await expect(years).toBeFocused();
  await years.fill("1");
  await expect(result).toBeVisible();
});

test("購入時の金額を別に指定して再読込し、連動に戻せる", async ({ page }) => {
  await page.goto("/");
  const separate = page.getByLabel("購入時の金額が現在の評価額と違う");
  const cost = page.getByLabel("購入時の金額（円）");
  await expect(separate).toHaveCount(0);
  await expect(cost).toHaveCount(0);
  await page.getByLabel("初期資産額（円）").fill("1500000");
  await separate.check();
  await expect(cost).toHaveValue("");
  await cost.fill("1000000");
  await saved(page);
  await page.reload();
  await expect(separate).toBeChecked();
  await expect(cost).toHaveValue("1000000");
  await expect(page.locator(".after-tax strong")).toHaveText("1,398,425円");
  await separate.uncheck();
  await expect(page.locator(".after-tax")).toHaveCount(0);
  await expect(page.locator(".total-value")).toHaveText("1,500,000円");
  await expect(cost).toHaveCount(0);
});

test("年利は直接入力の6桁を保存し、変更後の年利に反映する", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 850 });
  await page.goto("/");
  const rate = page.getByLabel("想定年利（%）");
  await page.getByLabel("初期資産額（円）").fill("100000000");
  await rate.fill("8.123456");
  await rate.blur();
  await saved(page);
  await page.reload();
  await expect(rate).toHaveValue("8.123456");
  await expect(page.locator(".total-value")).toHaveText("108,123,456円");
  await page.getByText("月ごとの明細を見る", { exact: true }).click();
  const detail = page.getByRole("region", { name: "月次明細" });
  await expect(detail).toContainText("8.123456%");
  await rate.fill("8");
  await rate.blur();
  await expect(rate).toHaveValue("8.0");
  await expect(page.getByRole("slider")).toHaveCount(0);
  await rate.fill("8.1");
  await expect(rate).toHaveValue("8.1");
  await page
    .getByText("条件変更・積立停止/再開・一括投資", { exact: true })
    .click();
  await click(page, "予定を追加");
  await page.getByLabel("内容", { exact: true }).selectOption("rate");
  const next = page.getByLabel("変更後の年利（%）");
  await next.fill("-2");
  await next.blur();
  await expect(next).toHaveValue("-2.0");
  await expect(detail).toContainText("-2.0%");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(".print-report")).toContainText("-2.0%");
});

test("幅320〜1440pxで明細12か月を縦横の内部スクロールなしで読み、税額・入金も確認できる", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("初期資産額（円）").fill("1000000");
  await page.getByLabel("毎月の積立額（円）").fill("50000");
  await page.getByLabel("想定年利（%）").fill("5.65");
  await page.getByLabel("運用期間の年").fill("25");
  await page.getByText("月ごとの明細を見る", { exact: true }).click();
  await page.getByLabel("表示する年").selectOption("25");
  const detail = page.getByRole("region", { name: "月次明細" });
  await expect(detail.getByRole("rowheader")).toHaveCount(12);
  const tabs = page.getByRole("group", { name: "明細の表示項目" });
  const fits = async () => {
    expect(
      await detail.evaluate((e) => [
        e.scrollWidth - e.clientWidth,
        e.scrollHeight - e.clientHeight,
        document.documentElement.scrollWidth - innerWidth,
      ]),
    ).toEqual([0, 0, 0]);
  };
  for (const width of [1440, 1280, 994, 900, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    if (await tabs.isVisible()) await click(page, "評価額");
    await expect(
      detail.getByText("36,095,826円", { exact: true }),
    ).toBeVisible();
    await fits();
    if (await tabs.isVisible()) await click(page, "元本・税額");
    await expect(
      detail.getByRole("columnheader", { name: "累計納税額" }),
    ).toBeVisible();
    await fits();
    if (await tabs.isVisible()) await click(page, "入金・年利");
    await expect(
      detail.getByRole("columnheader", { name: "年利" }),
    ).toBeVisible();
    await fits();
  }
  const rate = page.getByLabel("想定年利（%）");
  await rate.fill("-");
  await expect(detail).toHaveCount(0);
  await rate.fill("-2.25");
  await expect(page.getByLabel("表示する年")).toHaveValue("25");
  await expect(
    detail.getByRole("columnheader", { name: "年利" }),
  ).toBeVisible();
  await expect(detail).toContainText("-2.25%");
});

test("税引後に1万円を下回っても縦軸の目盛と単位を固定し、明細も同じ基準で表示する", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2027", "1");
  await page.getByLabel("初期資産額（円）").fill("8000");
  await page.getByLabel("想定年利（%）").fill("30");
  const chart = page.locator(".projection canvas");
  // 目盛のある行を比較。文字の縁のわずかな色差は無視する。
  const readLabels = () =>
    chart.evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext("2d")!;
      const width = Math.round((canvas.width / canvas.clientWidth) * 25);
      const pixels = context.getImageData(0, 0, width, canvas.height).data;
      const lines = [];
      for (let row = 0; row < canvas.height; row++) {
        let ink = 0;
        for (let x = 0; x < width; x++)
          ink += pixels[(row * width + x) * 4 + 3]!;
        if (ink > 0) lines.push(row);
      }
      return lines;
    });
  await expect(page.locator(".axis-unit")).toHaveText("万円");
  const before = await readLabels();
  await click(page, "税引後");
  await expect(page.locator(".axis-unit")).toHaveText("万円");
  expect(before.length).toBeGreaterThan(10);
  expect(await readLabels()).toEqual(before);
  await page.getByText("月ごとの明細を見る", { exact: true }).click();
  const table = page.getByRole("region", { name: "月次明細" });
  await expect(table.locator("thead th.balance")).toHaveText([
    "月末評価額税引前",
    "月末評価額税引後",
  ]);
  await expect(table.locator("tbody tr:last-child td.balance")).toHaveText([
    "10,400円",
    "9,912円",
  ]);
});

test("毎月のつみたてとボーナスの成長枠購入を分けて保存し、年間使用額を確認できる", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2039", "1");
  await page.getByLabel("口座区分").selectOption("NISAつみたて投資枠");
  await page.getByLabel("毎月の積立額（円）").fill("100000");
  await expect(page.getByLabel("NISA枠を超えた分")).not.toBeVisible();
  await expect(page.getByText("ボーナス投資を追加")).not.toBeVisible();
  await page.locator(".nisa-details:visible > summary").click();
  await click(page, "ボーナス投資を追加");
  await expect(page.getByText(/指定した年月の1回だけ/)).toBeVisible();
  await expect(page.getByLabel("内容", { exact: true })).toHaveValue("lumpSum");
  await page.getByLabel("適用月", { exact: true }).selectOption("6");
  await page.getByLabel("一括投資額（円）").fill("500000");
  await saved(page);
  await page.reload();
  await expect(page.locator(".total-value")).toHaveText("1,700,000円");
  await page.getByText("年ごとの推移・NISA使用額").click();
  await expect(
    page.locator(".yearly table").last().locator("tbody td"),
  ).toHaveText(["1,200,000円", "500,000円"]);
  await page.getByText(/全資産の予定（1件）/).click();
  await expect(page.locator(".timeline li")).toContainText("2039年6月");
});

test("積立額の逆算を反映して複数操作を戻し、別プランと比較する", async ({
  page,
}) => {
  await page.goto("/");
  const goal = page.getByLabel("全資産の目標額（円）");
  await page.getByText("目標資産額・積立額の逆算").click();
  await goal.fill("1200000");
  await click(page, "必要額を計算");
  await click(page, "この積立額を反映");
  const amount = page.getByLabel("毎月の積立額（円）");
  await expect(amount).toHaveValue("100000");
  await click(page, "1つ前に戻す");
  await click(page, "1つ前に戻す");
  await expect(goal).toHaveValue("");
  await click(page, "やり直す");
  await click(page, "やり直す");
  await expect(amount).toHaveValue("100000");
  await click(page, "保存・印刷");
  await page.getByText(/プランを保存・比較/).click();
  await click(page, "コピーを作る");
  await amount.fill("110000");
  await click(page, "保存・印刷");
  await page.getByText(/プランを保存・比較/).click();
  await expect(page.locator(".plan-tools")).toContainText(
    "全売却後の差（編集中 − 比較先） 120,000円",
  );
  await click(page, "閉じる");
  const plans = page.getByLabel("編集中のプラン", { exact: true });
  await plans.selectOption({ index: 0 });
  await expect(amount).toHaveValue("100000");
  await backup(page);
  const download = page.waitForEvent("download");
  await click(page, "全プランを保存（JSON）");
  const file = await download;
  await page
    .getByLabel(/バックアップから復元/)
    .setInputFiles(await file.path());
  page.once("dialog", (d) => d.accept());
  await click(page, "全プランを追加復元（2件）");
  await expect(plans.locator("option")).toHaveCount(4);
  await plans.selectOption({ index: 3 });
  await expect(amount).toHaveValue("110000");
});

test("入力を同じ値に戻してもやり直し履歴が残り、編集を確定すると消える", async ({
  page,
}) => {
  await page.goto("/");
  const amount = page.getByLabel("毎月の積立額（円）");
  const years = page.getByLabel("運用期間の年");
  const redo = page.getByRole("button", { name: "やり直す" });
  await amount.fill("10000");
  await years.fill("2");
  await click(page, "1つ前に戻す");
  await amount.clear();
  await amount.pressSequentially("10000");
  await amount.blur();
  await redo.click();
  await expect(years).toHaveValue("2");
  await expect(page.locator(".total-value")).toHaveText("240,000円");
  await click(page, "1つ前に戻す");
  await amount.fill("12000");
  await expect(redo).toBeDisabled();
  await click(page, "毎月定額");
  await expect(page.locator(".last-result .total-value")).toHaveText(
    "144,000円",
  );
  await expect(page.locator(".result-pending")).toContainText("売却額を入力");
  await page.getByLabel("売却額（税引前）（円）").fill("1000");
  await expect(page.locator(".last-result")).toHaveCount(0);
});

test("ボーナス一括分だけ別年利に分け、資産ごとに超過分を選択できる", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2039", "1");
  await page.getByLabel("毎月の積立額（円）").fill("100000");
  await page.getByLabel("口座区分").selectOption("NISAつみたて投資枠");
  await page.locator(".nisa-details:visible > summary").click();
  await page.getByLabel("NISA枠を超えた分").selectOption("growth-taxable");
  await click(page, "ボーナス投資を追加");
  await page.getByLabel("一括投資額（円）").fill("500000");
  await expect(page.locator(".total-value")).toHaveText("1,700,000円");
  await click(page, "一括分を別の資産に分ける");
  await expect(page.locator(".total-value")).toHaveText("1,700,000円");
  await expect(page.getByLabel("口座区分").last()).toHaveValue(
    "NISA成長投資枠",
  );
  await page.getByLabel("想定年利（%）").last().fill("10");
  await page.locator(".nisa-details:visible > summary").click();
  await page.getByLabel("NISA枠を超えた分").last().selectOption("skip");
  await saved(page);
  await page.reload();
  await expect(page.getByLabel("NISA枠を超えた分").first()).toHaveValue(
    "growth-taxable",
  );
  await expect(page.getByLabel("NISA枠を超えた分").last()).toHaveValue("skip");
  await expect(page.getByLabel("想定年利（%）").first()).toHaveValue("0.0");
  await expect(page.locator(".total-value")).toHaveText("1,745,649円");
});

test("成長枠からつみたて枠に振り分け、複製後に表示順だけを入れ替える", async ({
  page,
}) => {
  await page.goto("/");
  await month(page, "運用開始", "2039", "1");
  await page.getByLabel("口座区分").selectOption("NISA成長投資枠");
  await page.getByLabel("毎月の積立額（円）").fill("350000");
  await page.locator(".nisa-details:visible > summary").click();
  await page.getByLabel("NISA枠を超えた分").selectOption("regular-taxable");
  await expect(page.locator(".total-value")).toHaveText("4,200,000円");
  await rename(page, "先に購入");
  await click(page, "この資産を複製");
  await page.getByLabel("想定年利（%）").last().fill("10");
  const total = await page.locator(".total-value").innerText();
  await page.getByText("並べ替え・複製").last().click();
  await click(page, "上へ移動");
  await expect(
    page.getByLabel("グラフ・明細の対象").locator("option").nth(1),
  ).toContainText("のコピー");
  await expect(
    page.getByRole("button", { name: /^先に購入/ }).first(),
  ).toContainText("のコピー");
  await expect(page.locator(".total-value")).toHaveText(total);
  await saved(page);
  await page.reload();
  await expect(page.getByLabel("NISA枠を超えた分").first()).toHaveValue(
    "regular-taxable",
  );
  await expect(
    page.getByRole("button", { name: /^先に購入/ }).first(),
  ).toContainText("のコピー");
});

test("税引後と個別資産の選択を印刷に反映し、選択した資産の元本を表示する", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("初期資産額（円）").fill("2000000");
  await click(page, "資産を追加");
  await page.getByLabel("資産名", { exact: true }).last().fill("投信B");
  await page.getByLabel("初期資産額（円）").last().fill("1000000");
  await page.getByLabel("想定年利（%）").last().fill("10");
  await page.getByLabel("グラフ・明細の対象").selectOption({ index: 2 });
  await click(page, "税引後");
  const labels = await page.locator(".projection .chart-key").textContent();
  const figures = await page.locator(".key-figures dd").allTextContents();
  expect(figures[0]).toBe("1,000,000円");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const report = page.locator(".print-report");
  await expect(report.locator(".print-trend h2")).toContainText("投信B");
  await expect(report.locator(".chart-key")).toHaveText(labels!);
  await expect(report.locator(".key-figures dd")).toHaveText(figures);
  const chart = report.getByRole("img", {
    name: /投信Bの推移、評価額（税引後）/,
  });
  expect(
    await chart.evaluate((canvas: HTMLCanvasElement) =>
      canvas
        .getContext("2d")!
        .getImageData(0, 0, canvas.width, canvas.height)
        .data.some((n) => n > 0),
    ),
  ).toBe(true);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".print-report")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "税引後" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("内訳はPCで4列、スマホで2列。損失は総資産と異なる色で表示する", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("初期資産額（円）").fill("1000000");
  await page.getByLabel("想定年利（%）").fill("-5");
  await page.getByText("試算の内訳", { exact: true }).click();
  const summary = page.locator(".overview");
  await expect(summary.locator(".loss")).toHaveCount(1);
  await expect(summary.locator(".loss").first()).toHaveText("-50,000円");
  expect(
    await summary
      .locator(".loss")
      .first()
      .evaluate((e) => getComputedStyle(e).color),
  ).not.toBe(
    await summary
      .locator(".total-value")
      .evaluate((e) => getComputedStyle(e).color),
  );
  for (const width of [1440, 994, 860, 390, 320]) {
    await page.setViewportSize({ width, height: 824 });
    await expect(page.locator(".key-figures dt")).toHaveText([
      "累計投資元本",
      "運用損益",
    ]);
    expect(
      await page
        .locator(".breakdown > div")
        .evaluateAll(
          (els) =>
            new Set(els.map((el) => el.getBoundingClientRect().top)).size,
        ),
    ).toBe(width < 430 ? 2 : 1);
  }
});
