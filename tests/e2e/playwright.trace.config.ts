import { defineConfig } from "@playwright/test";

const out = process.env.AOMI_TRACE_PLAYWRIGHT_OUTPUT;
const port = process.env.AOMI_TRACE_PLAYWRIGHT_PORT;
if (!out || !port || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)
  throw new Error("Provide a local trace replay target and output directory");

export default defineConfig({
  testMatch: "trace-replay.spec.ts",
  outputDir: out + "/playwright",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:" + port,
    colorScheme: "light",
    contextOptions: { reducedMotion: "reduce" },
    serviceWorkers: "block",
    launchOptions: {
      args: [
        "--disable-background-networking",
        "--disable-sync",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
      ],
    },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 960 } } },
    {
      name: "mobile",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
