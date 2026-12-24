import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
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
    "/api/thread/models": [],
    "/api/public/catalog/models": ["test-model"],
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
  await expect(page.getByText(`1.5.0 · ${build}`, { exact: true })).toBeVisible(
    { timeout: 20000 },
  );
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
    .getByRole("textbox", { name: "Search by name, version, number or digest" })
    .fill("1.6.0");
  const rows = page
    .getByRole("list", { name: "Releases" })
    .getByRole("listitem");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(build);
  await page.goto("/agents/hoodit");
  await expect(page.getByText("All EVM chains")).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByText("All Solana chains")).toBeVisible();
  await expect(page.getByText("Families", { exact: true })).toHaveCount(0);
  await expect(page.getByText("^1 → 1.5.0")).toBeVisible();
  await expect(page.getByText("^2 → no match")).toBeVisible();
});

test("recovers a checked draft without local history and remembers publication by digest", async ({
  page,
}) => {
  const dir = process.env.AOMI_DRAFT_TEST_DIR;
  const bytes = dir
    ? readFileSync(join(dir, "checked.tar"))
    : Buffer.from("checked bundle");
  const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const release = { number: 7, digest };
  const draft = {
    id: "draft1",
    thread_id: "original",
    revision: 2,
    draft: { name: "demo-skill", skill: "Explain a quote." },
    check_result: { status: "passed", tests: 0, digest },
  };
  let deleted = false;
  const uploads: Buffer[] = [];
  await page.route("**/v1/agent/sessions**", (route) =>
    route.fulfill({ json: { sessions: [] } }),
  );
  await page.route("**/api/account/scheduled-intents", (route) =>
    route.fulfill({ status: 404, json: {} }),
  );
  await page.route("**/v1/account", (route) =>
    route.fulfill({
      json: {
        user: { id: "author" },
        wallets: [],
        linkedAccounts: [],
        guest: false,
      },
    }),
  );
  await page.route(/\/api\/account\/package-drafts/, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    expect(url.searchParams.get("account")).toBe("author");
    if (url.pathname.endsWith("/bundle")) {
      expect(url.pathname).toBe(
        "/api/account/package-drafts/draft1/revisions/2/bundle",
      );
      return route.fulfill({ body: bytes });
    }
    if (request.method() === "DELETE") {
      expect(url.pathname).toBe("/api/account/package-drafts/draft1/at/2");
      deleted = true;
      return route.fulfill({ json: { deleted } });
    }
    if (url.searchParams.has("thread_id"))
      expect(url.searchParams.get("thread_id")).toBe("original");
    return route.fulfill({ json: { drafts: deleted ? [] : [draft] } });
  });
  await page.route(
    "**/api/build/packages/arixoneth%2Fdemo-skill/releases",
    (route) => {
      if (route.request().method() === "POST") {
        uploads.push(route.request().postDataBuffer()!);
        return route.fulfill({ status: 201, json: { release } });
      }
      return route.fulfill({
        json: { live: null, releases: uploads.length ? [release] : [] },
      });
    },
  );
  async function recover() {
    await page.getByRole("button", { name: "Open private workspace" }).click();
    await page.getByRole("button", { name: "All my drafts" }).click();
    await expect(
      page.getByRole("button", { name: "Open conversation" }),
    ).toBeVisible();
  }
  await page.goto("/create");
  await recover();
  await page.getByText("Review source and fixture").click();
  await expect(page.getByText(/Explain a quote/)).toBeVisible();
  expect(uploads).toHaveLength(0);
  await page
    .getByRole("button", { name: "Publish arixoneth/demo-skill revision 2" })
    .click();
  await expect(page.getByText(/Published release #7/)).toBeVisible();
  await page.reload();
  await recover();
  await expect(page.getByText(/Published release #7/)).toBeVisible();
  expect(uploads).toEqual([bytes]);
  if (dir) writeFileSync(join(dir, "uploaded.tar"), uploads[0]!);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(page.getByText(/Published release #7/)).toHaveCount(0);
  expect(deleted).toBe(true);
});

for (const accepted of [true, false]) {
  test(`first Create send targets the builder and ${accepted ? "keeps the verified thread" : "rejects an unverified thread"}`, async ({
    page,
  }) => {
    let session: string | undefined;
    let sends = 0;
    let verified: string | null = null;
    await page.route("**/v1/account", (route) =>
      route.fulfill({
        json: {
          user: { id: "author" },
          wallets: [],
          linkedAccounts: [],
          guest: false,
        },
      }),
    );
    await page.route("**/v1/agent/sessions**", (route) =>
      route.fulfill({ json: { sessions: [] } }),
    );
    await page.route("**/v1/agent/chat", (route) => {
      const body = route.request().postDataJSON();
      expect(body).toMatchObject({
        agent: "aomi/builder",
        message: sends === 0 ? "Make a calculator" : "Edit the calculator",
      });
      session ??= body.sessionId;
      expect(body.sessionId).toBe(session);
      sends++;
      return route.fulfill({
        json: {
          session_id: session,
          cursor: String(sends),
          has_more: false,
          started_turn_id: "turn-" + sends,
          events: [
            {
              type: "turn_state_changed",
              state: "complete",
              event_id: "done-" + sends,
              sequence: sends,
              turn_id: "turn-" + sends,
              occurred_at: 1,
            },
          ],
        },
      });
    });
    await page.route(/\/api\/account\/package-drafts/, (route) => {
      const params = new URL(route.request().url()).searchParams;
      expect(params.get("account")).toBe("author");
      verified = params.get("thread_id");
      return route.fulfill(
        accepted
          ? { json: { drafts: [] } }
          : { status: 404, json: { error: "draft_not_found" } },
      );
    });
    await page.goto("/create");
    await page.getByRole("button", { name: "Open private workspace" }).click();
    const input = page
      .locator("textarea:visible, [contenteditable=true]:visible")
      .first();
    await input.fill("Make a calculator");
    await input.press("Enter");
    await expect.poll(() => session).toBeTruthy();
    await expect.poll(() => verified).toBe(session);
    if (accepted) {
      await expect(
        page.getByRole("combobox", { name: "Saved conversations" }),
      ).toHaveValue(session!);
      verified = null;
      await input.fill("Edit the calculator");
      await input.press("Enter");
      await expect.poll(() => sends).toBe(2);
      await expect.poll(() => verified).toBe(session);
      await expect(
        page.getByRole("combobox", { name: "Saved conversations" }),
      ).toHaveValue(session!);
    } else {
      await expect(page.getByText(/Could not load drafts/)).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Saved conversations" }),
      ).toHaveValue("");
    }
  });
}
