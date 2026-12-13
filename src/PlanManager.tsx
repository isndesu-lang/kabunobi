import { useRef, useState } from "react";
import {
  CircleHelp,
  Download,
  Printer,
  FileSpreadsheet,
  X,
} from "lucide-react";
import {
  decodeLibrary,
  importSizeLimit,
  newLibrary,
  replaceWorkingPlan,
  type Library,
  type Plan,
} from "./plans";
import type { usePlanLibrary } from "./usePlanLibrary";
import type { Projection } from "./engine/results";
import { monthlyCsv } from "./monthlyCsv";
import mark from "./mark.svg";

function download(content: string, name: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Store = ReturnType<typeof usePlanLibrary>;

function Backup({ store, close }: { store: Store; close: () => void }) {
  const [file, setFile] = useState<Library | null>(null);
  const [issue, setIssue] = useState("");
  const archived = store.library.plans.filter((p) => p.id !== store.plan.id);
  const request = useRef(0);
  async function read(file?: File) {
    if (!file) return;
    const id = ++request.current;
    setFile(null);
    setIssue("");
    try {
      if (file.size > importSizeLimit)
        throw new Error("ファイルが16 MiBを超えています。");
      const raw = await file.text();
      if (request.current === id) setFile(decodeLibrary(raw));
    } catch (error) {
      if (request.current === id)
        setIssue(
          error instanceof Error && !(error instanceof SyntaxError)
            ? error.message
            : "JSONの形式を読み取れません。",
        );
    }
  }
  function restore(plan: Plan) {
    if (
      !window.confirm(
        "「" +
          plan.name +
          "」で現在の入力を置き換えます。元に戻せません。復元しますか？",
      )
    )
      return;
    store.change((lib) => replaceWorkingPlan(lib, plan));
    close();
  }
  return (
    <details className="settings-backup">
      <summary>入力データのバックアップ・復元</summary>
      <p>別の端末で編集を続ける場合は、入力条件をJSONで保存してください。</p>
      <button
        className="secondary"
        onClick={() =>
          download(
            JSON.stringify(newLibrary(store.plan), null, 2),
            "asset-plan.json",
          )
        }
      >
        入力条件を保存（JSON）
      </button>
      <label className="stack">
        バックアップから復元（JSON）
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void read(file);
          }}
        />
      </label>
      {issue && (
        <p className="error" role="alert">
          {issue}
        </p>
      )}
      {file && (
        <ul className="restore-list">
          {file.plans.map((p, i) => (
            <li key={p.id}>
              <span>
                {i + 1}. {p.name}（{p.period.startMonth}〜）
              </span>
              <button
                className="secondary"
                disabled={store.failure}
                onClick={() => restore(p)}
              >
                復元する
              </button>
            </li>
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <>
          <h3>以前の保存データ</h3>
          <p>
            旧版や別のタブで保存したデータです。開いても今の入力は残ります。
          </p>
          <ul className="restore-list">
            {archived.map((p, i) => (
              <li key={p.id}>
                <span>
                  {i + 1}. {p.name}（{p.period.startMonth}〜）
                </span>
                <button
                  className="secondary"
                  disabled={store.failure}
                  onClick={() => {
                    store.change((lib) => ({ ...lib, activeId: p.id }));
                    close();
                  }}
                >
                  開く
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

export default function PlanManager({
  store,
  result,
  onReset,
}: {
  store: Store;
  result?: Projection;
  onReset: () => void;
}) {
  const [panel, setPanel] = useState<"help" | "export" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  function show(key: "help" | "export") {
    setPanel(key);
    dialog.current?.showModal();
  }
  function close() {
    dialog.current?.close();
  }
  return (
    <>
      <header className="site-header">
        <div className="page-width header-inner">
          <h1 className="brand">
            <img src={mark} alt="" width={40} height={40} />
            株のび
          </h1>
          <p className="site-description">株式・投資信託シミュレーター</p>
          <div className="header-actions">
            {!store.failure && (
              <span className="save-state" role="status">
                {store.status.startsWith("未保存")
                  ? "自動保存（上書き）"
                  : store.status}
              </span>
            )}
            <div className="edit-actions">
              <button
                type="button"
                disabled={!store.canUndo}
                onClick={store.undo}
                title="直前の編集を1回だけ取り消します"
              >
                1つ前に戻す
              </button>
              <button type="button" className="reset-plan" onClick={onReset}>
                入力をすべて消す
              </button>
            </div>
            <button type="button" onClick={() => show("help")}>
              <CircleHelp />
              使い方
            </button>
            <button
              type="button"
              className="export-button"
              onClick={() => show("export")}
            >
              <Download />
              保存・印刷
            </button>
          </div>
        </div>
      </header>
      {store.failure && (
        <div className="page-width banner">
          <p className="error" role="alert">
            {store.status}
          </p>
          <div className="actions">
            {!store.conflict && (
              <button className="secondary" onClick={store.retry}>
                今すぐ保存
              </button>
            )}
            <button className="secondary" onClick={store.reload}>
              保存内容を再読み込み
            </button>
            {store.conflict && (
              <button
                className="secondary"
                onClick={() => void store.preserveCopy()}
              >
                編集中の計画を別名で保存
              </button>
            )}
            {store.originalRaw && (
              <button
                className="secondary"
                onClick={() =>
                  download(store.originalRaw!, "asset-plans-original.json")
                }
              >
                元の保存データを書き出す
              </button>
            )}
            <button className="secondary" onClick={() => show("export")}>
              バックアップ・復元
            </button>
          </div>
        </div>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="dialog-title"
        className="app-dialog"
        onClose={() => setPanel(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div className="dialog-body">
          <div className="panel-heading">
            <h2 id="dialog-title">
              {panel === "help" ? "使い方" : "保存・印刷"}
            </h2>
            <button
              type="button"
              className="icon-button plain"
              aria-label="閉じる"
              onClick={close}
            >
              <X />
            </button>
          </div>
          {panel === "export" && (
            <>
              <p>
                このブラウザに1件を自動保存します。サイトデータを消すと入力も消えます。条件を残すにはバックアップを取ってください。
              </p>
              <div className="file-options">
                <button
                  type="button"
                  disabled={!result}
                  onClick={() => {
                    if (result)
                      download(
                        monthlyCsv(result),
                        "資産推移_" + result.yearMonth + ".csv",
                        "text/csv;charset=utf-8",
                      );
                  }}
                >
                  <FileSpreadsheet />
                  <span>
                    月別データを保存（CSV）
                    <small>全資産の月末残高・元本・税額など</small>
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!result}
                  onClick={() => {
                    close();
                    window.print();
                  }}
                >
                  <Printer />
                  <span>
                    印刷・PDF保存
                    <small>試算結果と表示中のグラフ</small>
                  </span>
                </button>
              </div>
              {!result && (
                <p className="hint">試算結果が出ると保存・印刷できます。</p>
              )}
              <Backup store={store} close={close} />
            </>
          )}
          {panel === "help" && (
            <>
              <a href="./guide.html">株のびの使い方と試算例</a>
              {result?.principal.isZero() &&
                result.balance.isZero() &&
                store.plan.assets.length === 1 &&
                !store.plan.withdrawals.length &&
                !store.plan.assets[0]!.events.length &&
                store.plan.assets[0]!.account === "課税口座" && (
                  <p>
                    <button
                      className="secondary"
                      type="button"
                      onClick={() => {
                        store.endFieldEdit();
                        store.edit((p) => ({
                          ...p,
                          period: { ...p.period, years: "20", months: "0" },
                          assets: p.assets.map((a) => ({
                            ...a,
                            monthlyYen: "30000",
                            annualPercent: "5.0",
                          })),
                        }));
                        close();
                        document.getElementById("results")?.scrollIntoView();
                      }}
                    >
                      毎月3万円・年5％・20年で試す
                    </button>
                  </p>
                )}
              <h3>積立を試す</h3>
              <p>
                開始年月と期間を指定し、資産ごとに金額と年利を入力します。グラフの実線は資産額、破線は投資元本です。
              </p>
              <p>年利はバーで0.1%刻み、直接入力で小数第6位まで指定できます。</p>
              <h3>保有中の資産を入力する</h3>
              <p>
                100万円で買った投信が今150万円なら、初期資産額に150万円、「購入時の金額」に100万円を入力します。指定しなければ両方を同額とみなします。
              </p>
              <h3>途中で条件を変える</h3>
              <p>
                資産の「条件変更・積立停止/再開・一括投資」で、年利や積立額の変更、停止・再開、一括投資の年月を選べます。
              </p>
              <h3>取り崩す</h3>
              <p>
                方法を選び、金額または年率と時期を指定します。手取りは通常、生活費として資産から差し引きます。別に現金資産があれば、そこに移すこともできます。
              </p>
              <h3>試算結果の見方</h3>
              <p>
                税引後は、その月末に残りをすべて売った場合の概算です。運用損益は、評価額にこれまでの支出額を足し、投資元本を引いたものです。税引前の損益には支払った税金も足し戻します。
              </p>
              <p>
                売却額は投資資産を売った金額です。支出額は実際に使った金額で、現金として残した分は含みません。
              </p>
              <h3>入力を残す</h3>
              <p>
                このブラウザに自動保存します。「1つ前に戻す」は直前の1回だけです。サイトデータを消す前に「保存・印刷」からバックアップを取ってください。
              </p>
              <h3>不具合・改善のご連絡</h3>
              <p>
                <a
                  href="https://github.com/isndesu-lang/kabunobi/issues"
                  target="_blank"
                  rel="noreferrer"
                >
                  GitHubで報告する
                </a>
                （投稿は公開されます。個人情報や実際の資産額は書かないでください）
              </p>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
