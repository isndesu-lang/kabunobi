import { defineConfig } from "@playwright/test";

const address = "http://127.0.0.1:4185";
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  workers: 1,
  reporter: "list",
  use: {
    baseURL: address,
    channel: process.platform === "win32" ? "msedge" : "chromium",
    headless: true,
  },
  webServer: {
    command:
      "node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4185 --strictPort",
    url: address,
    reuseExistingServer: false,
    timeout: 30000,
  },
});
