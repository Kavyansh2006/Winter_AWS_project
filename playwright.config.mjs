import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 25000,
  expect: { timeout: 4000 },
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5187",
    channel: process.env.PW_BROWSER || "chrome",
    actionTimeout: 5000,
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 5187 --strictPort",
    url: "http://127.0.0.1:5187",
    reuseExistingServer: false,
    stdout: "ignore",
    env: {
      ALERT_SENDER_MODE: "mock",
      DATA_PROVIDER: "demo",
      VITE_API_BASE_URL: "",
      TABLE: "",
      JOURNEY_STATUS_TABLE: "",
      ALERT_SUBSCRIPTIONS_TABLE: "",
      ALERT_EVENTS_TABLE: "",
    },
  },
});
