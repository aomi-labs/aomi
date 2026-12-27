import { defineConfig } from "@playwright/test";
import journeys from "../../../playwright.journeys.config";
import type { JourneyOptions } from "../journey-fixture";

// The onboarding surface belongs to Portal. Skip the unused embed dev server
// while capturing evidence to keep the browser and recording jobs responsive.
export default defineConfig<JourneyOptions>({
  ...journeys,
  testDir: "../journeys",
  testMatch: "onboarding.spec.ts",
  outputDir: "../../../output/playwright/onboarding-local-results",
  projects: journeys.projects
    ?.filter((p) => p.name === "portal" || p.name === "mobile")
    .map((p) => ({
      ...p,
      use: {
        ...p.use,
        video: { mode: "on", size: p.use?.viewport ?? undefined },
      },
    })),
  webServer: Array.isArray(journeys.webServer)
    ? journeys.webServer
        .filter((server) => !server.command.includes("examples/embed-vite"))
        .map((server) => ({ ...server, cwd: process.cwd() }))
    : journeys.webServer,
  reporter: [["list"], ["./proof.ts", {}]],
});
