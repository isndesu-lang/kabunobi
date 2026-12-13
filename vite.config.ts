import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: "./",
  // 画面の更新後も、変更のないグラフ用ライブラリをブラウザで再利用できるようにする。
  build: {
    rolldownOptions: {
      input: ["index.html", "guide.html"],
      output: {
        codeSplitting: {
          groups: [
            { name: "chart", test: /[\\/]node_modules[\\/]chart\.js[\\/]/ },
          ],
        },
      },
    },
  },
});
