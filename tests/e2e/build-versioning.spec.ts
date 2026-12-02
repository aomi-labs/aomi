import { expect, test } from "@playwright/test";
import {
  agentFixture,
  packageFixture,
  packageReleasesFixture,
  publisherFixture,
} from "../../apps/build/src/features/packages/fixtures";

test.skip(!process.env.BUILD_URL, "Set BUILD_URL to a running Build frontend");
test.use({ baseURL: process.env.BUILD_URL, ignoreHTTPSErrors: true });

const build = "built with build-core 8.0.0 · SDK 8.0.0 · needs engine ^1.0";
const refused = "engine ^2.0: this host serves aomi:package 1.0.0";

test.beforeEach(async ({ page }) => {
  const reads: Record<string, unknown> = {
    "/api/build/auth/github/status": { signedIn: true, githubLogin: "builder" },
    "/api/build/publishers/me": {
      ...publisherFixture,
      packages: publisherFixture.packages.slice(0, 1),
      agents: publisherFixture.agents.slice(0, 1),
    },
    "/api/build/packages/trade": packageFixture,
    "/api/build/packages/trade/releases": packageReleasesFixture,
    "/api/build/agents/hoodit": {
      ...agentFixture,
      live: {
        ...agentFixture.live,
        manifest: { ...agentFixture.live!.manifest, chains: ["evm:*", "svm"] },
      },
    },
    "/api/build/agents/hoodit/releases": { live: null, releases: [] },
    "/api/public/catalog/packages": { packages: [] },
  };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (
      path === "/api/build/packages/trade/promote" &&
      route.request().method() === "POST"
    )
      return route.fulfill({
        status: 422,
        json: { code: "engine_unsupported", message: refused },
      });
    return route.fulfill({ json: reads[path] ?? {} });
  });
});

test("shows package provenance, a legacy release and a manager refusal", async ({
  page,
}) => {
  await page.goto("/packages/trade");
  await expect(
    page.getByText(`1.5.0 · ${build}`, { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Package sections" })
    .getByRole("button", { name: "Releases" })
    .click();
  const releases = page.getByRole("list", { name: "Releases" });
  await expect(releases.getByText("published before versioning")).toBeVisible();
  await expect(releases.getByText("0.0.4")).toBeVisible();
  await releases.getByRole("button", { name: "Promote" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    `engine_unsupported: ${refused}`,
  );
});

test("finds a release by version and shows resolved and unmatched agent ranges", async ({
  page,
}) => {
  await page.goto("/releases");
  await page
    .getByRole("textbox", { name: "Search by version, number or digest" })
    .fill("1.6.0");
  const rows = page
    .getByRole("list", { name: "Releases" })
    .getByRole("listitem");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(build);
  await page.goto("/agents/hoodit");
  await expect(page.getByText("All EVM chains")).toBeVisible();
  await expect(page.getByText("All Solana chains")).toBeVisible();
  await expect(page.getByText("Families", { exact: true })).toHaveCount(0);
  await expect(page.getByText("^1 → 1.5.0")).toBeVisible();
  await expect(page.getByText("^2 → no match")).toBeVisible();
});
