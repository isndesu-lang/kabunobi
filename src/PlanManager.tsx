import { useRef, useState } from "react";
import {
  CircleHelp,
  Download,
  Printer,
  FileSpreadsheet,
  X,
} from "lucide-react";
import {
  appendPlans,
  copyPlan,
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
import PlanTools from "./PlanTools";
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
  function restoreAll(data: Library) {
    if (
      !window.confirm(
        data.plans.length +
          "件すべてを追加します。今あるプランは残ります。同名のプランも別々に追加しますか？",
      )
    )
      return;
    const copies = data.plans.map((p) => copyPlan(p, p.name));
    const activeId =
      copies[data.plans.findIndex((p) => p.id === data.activeId)]!.id;
    store.change((lib) => ({ ...appendPlans(lib, copies), activeId }));
    close();
  }
  return (
    <details className="settings-backup">
      <summary>入力データのバックアップ・復元</summary>
      <p>編集中のプランだけ、または全プランをファイルに保存できます。</p>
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
      {store.library.plans.length > 1 && (
        <button
          type="button"
          className="secondary"
          onClick={() =>
            download(JSON.stringify(store.library), "kabunobi-plans.json")
          }
        >
          全プランを保存（JSON）
        </button>
      )}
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
      {file && file.plans.length > 1 && (
        <div>
          <button
            type="button"
            className="secondary"
            disabled={store.failure}
            onClick={() => restoreAll(file)}
          >
            全プランを追加復元（{file.plans.length}件）
          </button>
          <p className="hint">
            一括復元は今のプランを残します。下の「復元する」は編集中の1件を置き換えます。
          </p>
        </div>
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
            ほかのプランや旧版から引き継いだデータです。開いても今の入力は残ります。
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
  const [csvId, setCsvId] = useState("");
  const csvAsset = result?.assets.find((a) => a.id === csvId);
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
                「{store.plan.name}
                」に自動保存します。ブラウザのデータを消す前にバックアップを取ってください。
              </p>
              <PlanTools store={store} result={result} close={close} />
              {result && result.assets.length > 1 && (
                <label className="stack">
                  CSVの対象
                  <select
                    value={csvAsset?.id ?? ""}
                    onChange={(e) => setCsvId(e.target.value)}
                  >
                    <option value="">全資産</option>
                    {result.assets.map((a, i) => (
                      <option key={a.id} value={a.id}>
                        {i + 1}. {a.name}（{a.account}）
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="file-options">
                <button
                  type="button"
                  disabled={!result}
                  onClick={() => {
                    if (result)
                      download(
                        monthlyCsv(result, csvAsset?.id),
                        "資産推移_" +
                          (csvAsset
                            ? "資産" +
                              (result.assets.indexOf(csvAsset) + 1) +
                              "_"
                            : "") +
                          (result.extension?.rows.at(-1)?.yearMonth ??
                            result.yearMonth) +
                          ".csv",
                        "text/csv;charset=utf-8",
                      );
                  }}
                >
                  <FileSpreadsheet />
                  <span>
                    月別データを保存（CSV）
                    <small>
                      {csvAsset?.name ?? "全資産"}の月末残高・元本・税額など
                      {result?.extension && "（取り崩し延長分を含む）"}
                    </small>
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
              <button
                type="button"
                className="text-button reset-working"
                onClick={() => {
                  close();
                  onReset();
                }}
              >
                入力をすべて消す
              </button>
              <small>編集中のプランのみ</small>
            </>
          )}
          {panel === "help" && (
            <>
              <a href="./guide.html">株のびの使い方と試算例</a>
              <h3>積立を試す</h3>
              <p>
                毎月の積立額・想定年利・運用期間を入力します。グラフの実線は資産額、破線は投資元本です。
              </p>
              <p>
                想定年利は信託報酬・手数料を引いた後の年利を小数第6位まで入力できます。
              </p>
              <h3>NISAの両枠を使う</h3>
              <p>
                資産ごとに「口座区分」で毎月先に使う枠を選び、「詳細設定」の「NISA枠を超えた分」で次の枠とその後の購入先を選びます。両枠で積み立てられる商品を想定します。
              </p>
              <p>
                つみたて枠の「詳細設定」から「ボーナス投資を追加」を押し、「内容」で指定月だけの積立増額か、成長枠・課税口座での一括投資を選びます。増額の可否は金融機関や決済方法によります。
              </p>
              <h3>保有中の資産を入力する</h3>
              <p>
                利息のある預金は「口座区分」で「預金」を選び、税引後の年利を入力します。投資資産は「資産の種類」を選ぶと構成比を種類別にまとめられます。
              </p>
              <p>
                「その他（税率を指定）」は売却益に入力した税率を適用します。税引後の年利を使う場合は税率を0％にします。
              </p>
              <p>
                100万円で買った投信が今150万円なら、初期資産額に150万円、「購入時の金額」に100万円を入力します。指定しなければ両方を同額とみなします。
              </p>
              <h3>途中で条件を変える</h3>
              <p>
                「条件変更・積立停止/再開・一括投資」で予定を追加します。一括分の年利を変えたいときは、金額を入れ「一括分を別の資産に分ける」を押します。「積立を休む」は開始月と終了月を選ぶと、翌月に元の額で再開します。
              </p>
              <h3>取り崩す</h3>
              <p>
                方法を選び、金額または年率と時期を指定します。手取りは通常、生活費として資産から差し引きます。現金や預金に移すこともできます。
              </p>
              <p>
                毎月の取り崩しで終了月を指定しないと、運用終了後も積立なし・年利0％でグラフを延長します（最長100年）。延長分の手取りも「月ごとの明細を見る」の「取り崩し」で確認できます。
              </p>
              <h3>目標から逆算する</h3>
              <p>
                「資産推移」の「目標資産額・積立額の逆算」を開き、目標額と年月を指定します。目標月末の過不足と必要な積立額を確認できます。変更を反映した月額は、目標月を過ぎても自動では戻りません。
              </p>
              <h3>試算結果の見方</h3>
              <p>
                グラフの点は予定、目標線は全資産の目標額です。「年ごとの推移」で年末の金額とNISAの使用額を確認できます。個別資産を選ぶとグラフ下の元本・損益、月別・年別の金額が切り替わります。
              </p>
              <p>
                税引後は、その月末に残りをすべて売った場合の概算です。運用損益は、評価額にこれまでの支出額を足し、投資元本を引いたものです。税引前の損益には支払った税金も足し戻します。
              </p>
              <p>
                売却額は投資資産を売った金額です。支出額は実際に使った金額で、現金として残した分は含みません。
              </p>
              <h3>入力を残す</h3>
              <p>
                条件を比べるときは「保存・印刷」→「プランを保存・比較」→「コピーを作る」で複製し、積立額などを変更します。プランが複数あるときは設定欄の「プラン」で切り替えられます。「入力データのバックアップ・復元」で全プランの保存と追加復元ができます。「入力をすべて消す」は「保存・印刷」の下部にあります。
              </p>
              <p>
                編集中のプランに自動保存します。同じ画面で30操作まで戻せます。プランの切り替えや再読み込みで履歴は消えます。サイトデータを消す前に「保存・印刷」からバックアップを取ってください。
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
