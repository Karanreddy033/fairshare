import { defineConfig, devices } from "@playwright/test";

// Point CHROMIUM_PATH at an installed browser to skip Playwright's own download.
const executablePath = process.env.CHROMIUM_PATH;

// Every worker gets its own visitor address, so the tests do not run into each other's rate limits.
const byte = () => Math.floor(Math.random() * 256);
const visitor = `10.${byte()}.${byte()}.${byte()}`;

export default defineConfig({
  testDir: ".",
  outputDir: "test-results",
  fullyParallel: true,
  workers: process.env.CI ? 2 : "50%",
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:3000",
    locale: "en-US",
    extraHTTPHeaders: { "x-forwarded-for": visitor },
    trace: "retain-on-failure",
    launchOptions: executablePath ? { executablePath, args: ["--no-sandbox"] } : {},
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 860 } } },
    {
      name: "phone",
      use: { ...devices["Pixel 7"] },
      testMatch: ["journey.spec.ts", "accessibility.spec.ts", "email.spec.ts"],
    },
  ],
});
