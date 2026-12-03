import { expect, test, type Page } from "@playwright/test";
import type { AomiPackage } from "@aomi-labs/client";
import { NOT_VERIFIED } from "../../packages/widget/src/test/package-fixtures";

test.skip(!process.env.PORTAL_URL, "Set PORTAL_URL to a running Chat frontend");
test.use({ baseURL: process.env.PORTAL_URL, ignoreHTTPSErrors: true });

const scope = {
  hash: "sha256:first",
  sites: ["quotes.example"],
  // As the host sends it: the served networks the row names.
  chains: NOT_VERIFIED.chains,
  transactions: ["evm"],
  signatures: [
    {
      kind: "evm-typed-data",
      chains: ["base"],
      contracts: ["0xabc"],
      domains: [{ chain_id: 8453, verifying_contract: "0xabc" }],
      primary_types: ["Order"],
    },
  ],
  secrets: [
    {
      name: "QUOTES_KEY",
      owner: "person",
      use: { header: "x-api-key" },
      hosts: ["quotes.example"],
    },
  ],
} satisfies AomiPackage["capabilities"];
const initial: AomiPackage = {
  ...NOT_VERIFIED,
  live: { ...NOT_VERIFIED.live, version: "1.0.0" },
  listing: "listed",
  capabilities: scope,
  needs_consent: true,
};
const additions = {
  hash: "sha256:diff",
  sites: ["prices.example"],
  transactions: [],
  chains: [],
  signatures: [],
  secrets: [],
};
const nextScope = {
  ...scope,
  hash: "sha256:next",
  sites: [...scope.sites, ...additions.sites],
};
const newer = { ...initial.live, release: 4, version: "1.1.0" };
const account = "library-test-account";

/** The first write is refused with `error`, carrying `row` as the fresh row. */
type Refusal = { error: string; row: AomiPackage };

async function openLibrary(
  page: Page,
  initialRow: AomiPackage,
  refusal?: Refusal,
) {
  let row = initialRow;
  const writes: { method: string; path: string; body: unknown }[] = [];
  await page.addInitScript(() =>
    localStorage.setItem("aomi-cookie-consent", "declined"),
  );
  await page.route(/\/(?:api|v1)\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/v1/account")
      return route.fulfill({
        json: {
          user: { id: account },
          wallets: [],
          linkedAccounts: [],
          session: { betterAuthUserId: account },
        },
      });
    if (path === "/api/account")
      return route.fulfill({ json: { user: { user_id: account } } });
    if (path === "/api/account/packages")
      return route.fulfill({
        json: {
          agent: {
            id: "acme/agent",
            display_name: "Test agent",
            includes_unverified: true,
          },
          packages: [row],
        },
      });
    if (/\/(choice|consent)$/.test(path)) {
      writes.push({
        method: request.method(),
        path,
        body: request.postDataJSON(),
      });
      expect(new URL(request.url()).searchParams.get("account")).toBe(account);
      if (refusal) {
        row = refusal.row;
        const { error } = refusal;
        refusal = undefined;
        return route.fulfill({
          status: 409,
          json: {
            error,
            release: row.live.release,
            version: row.live.version,
            capabilities: row.capabilities,
            new_capabilities: row.new_capabilities,
            package: row,
          },
        });
      }
      row = {
        ...row,
        enabled: true,
        reason: "chosen_on",
        needs_consent: false,
        new_capabilities: null,
        running: {
          release: row.live.release,
          version: row.live.version!,
          why: "live",
        },
      };
      return route.fulfill({ json: row });
    }
    if (path === "/api/public/catalog/models")
      return route.fulfill({ json: [] });
    if (path === "/api/public/catalog/packages")
      return route.fulfill({ json: { packages: [] } });
    return route.fulfill({ status: 404, json: { error: "not_found" } });
  });
  await page.goto("/");
  await expect(
    page.getByText("Includes unverified packages", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open capability library" }).click();
  await expect(page.getByRole("article").getByText("Unverified")).toBeVisible();
  return writes;
}

test("filters by served networks only and shows a wildcard's family in detail", async ({ page }) => {
  // The host keeps only served chains in `chains`: Base and the EVM wildcard.
  await openLibrary(page, { ...initial, chains: ["base", "evm:*"] });
  const networks = page.getByRole("navigation", { name: "Library networks" });
  await expect(networks.getByRole("button")).toHaveText([/^Base\s*1$/]);
  await networks.getByRole("button", { name: /^Base\s*1$/ }).click();
  await page.getByRole("button", { name: "Open Hoodit trade details" }).click();
  await expect(page.getByRole("complementary", { name: "Hoodit trade details" }).getByText("All EVM chains")).toBeVisible();
});

test("turning on reviews the exact live scope and a stale review needs another confirmation", async ({
  page,
}) => {
  // The release that went live meanwhile: a newly served chain, a new site,
  // its key sent to it too, and no transactions any more.
  const fresh: AomiPackage = {
    ...initial,
    live: newer,
    chains: ["robinhood", "ethereum"],
    prepares: [],
    capabilities: {
      ...nextScope,
      chains: ["robinhood", "ethereum"],
      transactions: [],
      secrets: [{ ...scope.secrets[0]!, hosts: nextScope.sites }],
    },
  };
  const writes = await openLibrary(page, initial, {
    error: "consent_stale",
    row: fresh,
  });
  await page.getByRole("button", { name: "Turn on Hoodit trade" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("quotes.example");
  await expect(dialog).toContainText("Robinhood Chain");
  await expect(dialog).toContainText("Prepares EVM transactions");
  await expect(dialog).toContainText("Asks you to sign Order for any name on Base at 0xabc");
  await expect(dialog).toContainText(
    "Sends your QUOTES_KEY key to quotes.example in the x-api-key header",
  );
  await expect(dialog).toContainText("only partly covered");
  await expect(dialog).not.toContainText(/ no |none|declares/i);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(writes).toEqual([]);
  await page.getByRole("button", { name: "Turn on Hoodit trade" }).click();
  await dialog.getByRole("button", { name: "Turn on" }).click();
  // Reopened from the fresh row alone: nothing of the row shown before.
  await expect(dialog).toContainText("1.1.0");
  await expect(dialog).toContainText("Ethereum");
  await expect(dialog).toContainText(
    "Sends your QUOTES_KEY key to quotes.example, prices.example in the x-api-key header",
  );
  await expect(dialog).not.toContainText("Prepares EVM transactions");
  expect(writes).toHaveLength(1);
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(
    page.getByRole("button", { name: "Use in chat: Hoodit trade" }),
  ).toBeVisible();
  expect(writes).toEqual(
    [scope, nextScope].map((s, i) => ({
      method: "PUT",
      path: "/api/account/packages/9010/choice",
      body: { enabled: true, accept: { release: 3 + i, capabilities: s.hash } },
    })),
  );
});

test("keeping the pinned release makes no write and allowing the new release sends only consent", async ({
  page,
}) => {
  const pinned: AomiPackage = {
    ...initial,
    enabled: true,
    reason: "chosen_on",
    live: newer,
    capabilities: nextScope,
    new_capabilities: additions,
    consent: { id: 11, release: 3, version: "1.0.0", accepted_at: "today" },
    running: { release: 3, version: "1.0.0", why: "consented" },
  };
  // Another tab removed the consent meanwhile: everything is new again.
  const writes = await openLibrary(page, pinned, {
    error: "stale_review",
    row: { ...pinned, consent: null, new_capabilities: null },
  });
  const review = page
    .getByRole("article")
    .getByRole("button", { name: "Asks for more" });
  await review.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("prices.example");
  await expect(dialog).not.toContainText("quotes.example");
  await expect(dialog).not.toContainText("Order");
  await dialog.getByRole("button", { name: "Keep using 1.0.0" }).click();
  expect(writes).toEqual([]);
  await review.click();
  await dialog.getByRole("button", { name: "Allow 1.1.0" }).click();
  await expect(dialog).toContainText("quotes.example");
  await expect(dialog).toContainText("Asks you to sign Order for any name on Base at 0xabc");
  await dialog.getByRole("button", { name: "Allow 1.1.0" }).click();
  await expect(review).toHaveCount(0);
  const consent = {
    method: "POST",
    path: "/api/account/packages/9010/consent",
  };
  expect(writes).toEqual([
    { ...consent, body: { release: 4, capabilities: nextScope.hash, baseline: 11 } },
    { ...consent, body: { release: 4, capabilities: nextScope.hash } },
  ]);
});
