import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: 2,
  reporter: "list",
  timeout: 45_000,
  use: { baseURL: "http://127.0.0.1:5174", timezoneId: "America/New_York", trace: "retain-on-failure" },
  webServer: [
    {
      command: "node ../server/test/e2e-server.mjs",
      url: "http://127.0.0.1:3137/__e2e/health",
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 },
      timeout: 60_000,
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5174",
      url: "http://127.0.0.1:5174",
      env: { VITE_API_PROXY_TARGET: "http://127.0.0.1:3137" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
  projects: [{ name: "chromium-live", use: { ...devices["Desktop Chrome"] } }],
});
