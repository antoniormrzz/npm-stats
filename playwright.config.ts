import { defineConfig } from "@playwright/test";
const api = "http://127.0.0.1:4391";
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4390",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 850 } } },
    { name: "mobile", use: { viewport: { width: 390, height: 844 } } },
  ],
  webServer: [
    { command: "node tests/registry.mjs", url: api + "/health" },
    {
      command: "npm start",
      url: "http://127.0.0.1:4390",
      env: {
        HOST: "127.0.0.1",
        PORT: "4390",
        NPMSTATS_REGISTRY: api,
        NPMSTATS_PACKAGE_CDN: api + "/files",
        NPMSTATS_DOWNLOADS: api,
        GOOGLE_ANALYTICS_ID: "",
      },
    },
  ],
});
