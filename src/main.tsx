import { Component, StrictMode, type ReactNode } from "react";
import { libraryKey } from "./plans";
import { createRoot } from "react-dom/client";
import App from "./App";

class ErrorBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page-width recovery" role="alert">
        <h1>株のび</h1>
        <h2>試算を続けられませんでした</h2>
        <p>
          保存済みのデータをダウンロードしてから、再読み込みしてください。直前の変更は未保存の可能性があります。
        </p>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            try {
              const raw = localStorage.getItem(libraryKey);
              if (!raw) {
                window.alert("保存済みの入力がありません。");
                return;
              }
              const url = URL.createObjectURL(
                new Blob([raw], { type: "application/json" }),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = "株のび_復旧用.json";
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            } catch {
              window.alert("ブラウザの保存領域を確認してください。");
            }
          }}
        >
          保存データを保管（JSON）
        </button>
        <a href="./">再読み込み</a>・<a href="./guide.html">使い方</a>
      </main>
    );
  }
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
