import { defineConfig, devices } from "@playwright/test";
const baseURL = process.env.LOAN_TEST_BASE_URL || "http://127.0.0.1:5174";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/integrated.spec.ts",
  workers: 1,
  timeout: 240000,
  expect: { timeout: 15000 },
  reporter: "list",
  outputDir: "test-results-integrated",
  use: {
    baseURL,
    actionTimeout: 15000,
    trace: "off",
    video: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "integrated-chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `npm run dev:integrated -- --port ${new URL(baseURL).port}`,
    url: baseURL,
    reuseExistingServer: true,
    timeout: 60000,
  },
});
