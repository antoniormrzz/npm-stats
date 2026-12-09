import { defineConfig } from "@playwright/test";
const api = "http://127.0.0.1:4391";
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  workers: 1,
  use: {
    // Local browser traffic goes directly to the app. External HTTPS requests
    // reach the fixture's rejecting CONNECT handler unless a test mocks them.
    launchOptions: { proxy: { server: api, bypass: "127.0.0.1,localhost" } },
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
        NPMSTATS_FILE_INDEX: api + "/file-index",
        NPMSTATS_PACKAGE_CDN: api + "/files",
        NPMSTATS_PACKAGE_INDEX: api + "/package-index",
        NPMSTATS_DOWNLOADS: api,
        NPMSTATS_TIMEOUT_MS: "1000",
        GOOGLE_ANALYTICS_ID: "",
      },
    },
  ],
});
