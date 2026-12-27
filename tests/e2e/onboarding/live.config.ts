import { defineConfig } from "@playwright/test";
import { hostedPortalUrl } from "../hosted-wallet-fixture";

// The operator obtains these from the staging deploy, never the local HEAD.
for (const field of ["ONBOARDING_FRONTEND_SHA", "ONBOARDING_BACKEND_SHA"]) {
  if (!/^[a-f0-9]{7,40}$/.test(process.env[field] ?? ""))
    throw new Error(`Set ${field} to the deployed revision`);
}
export default defineConfig({
  testDir: ".",
  testMatch: "live.spec.ts",
  outputDir: "../../../output/playwright/onboarding-hosted-results",
  projects: [
    { name: "Desktop", grepInvert: /Mobile Sign in and resume/ },
    {
      name: "Phone",
      grep: /Mobile Sign in and resume/,
      use: {
        viewport: { width: 400, height: 844 },
        hasTouch: true,
        isMobile: true,
        video: { mode: "on", size: { width: 400, height: 844 } },
      },
    },
  ],
  workers: 1,
  timeout: 360_000,
  expect: { timeout: 90_000 },
  reporter: [["list"], ["./proof.ts", { hosted: true }]],
  use: {
    baseURL: hostedPortalUrl(),
    viewport: { width: 1920, height: 1080 },
    video: { mode: "on", size: { width: 1920, height: 1080 } },
    trace: "off",
  },
});
