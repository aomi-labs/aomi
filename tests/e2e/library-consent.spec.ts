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
const account = "library-test-account";

/** `refuseOnce`: the first write answers 409 `consent_required` with the fresh row. */
async function openLibrary(
  page: Page,
  initialRow: AomiPackage,
  { refuseOnce = false } = {},
) {
  let row = initialRow;
  let refuse = refuseOnce;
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
    if (path.endsWith("/choice")) {
      writes.push({
        method: request.method(),
        path,
        body: request.postDataJSON(),
      });
      expect(new URL(request.url()).searchParams.get("account")).toBe(account);
      if (refuse) {
        refuse = false;
        return route.fulfill({
          status: 409,
          json: {
            error: "consent_required",
            message: "review what it may do and accept to turn it on",
            package: { ...row, needs_consent: true },
          },
        });
      }
      row = {
        ...row,
        enabled: true,
        reason: "chosen_on",
        needs_consent: false,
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
  // Through the Edge, a new browser would get onboarding instead of home.
  const url = process.env.PORTAL_URL!;
  await page.context().addCookies([{ name: "aomi-seen", value: "1", url }]);
  await page.goto("/");
  await expect(
    page.getByText("Includes unverified packages", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open Library" }).click();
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

test("turning on reviews what it can do once, and it stays on", async ({
  page,
}) => {
  const writes = await openLibrary(page, initial);
  await page.getByRole("button", { name: "Turn on Hoodit trade" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("1.0.0");
  await expect(dialog).toContainText("quotes.example");
  await expect(dialog).toContainText("Robinhood Chain");
  await expect(dialog).toContainText("Prepares EVM transactions");
  await expect(dialog).toContainText(
    'Asks you to sign "Order" for any name on Base at "0xabc"',
  );
  await expect(dialog).toContainText(
    "Sends your QUOTES_KEY key to quotes.example in the x-api-key header",
  );
  await expect(dialog).toContainText("only partly covered");
  await expect(dialog).not.toContainText(/ no |none|declares/i);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(writes).toEqual([]);
  await page.getByRole("button", { name: "Turn on Hoodit trade" }).click();
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(
    page.getByRole("button", { name: "Use in chat: Hoodit trade" }),
  ).toBeVisible();
  expect(writes).toEqual([
    {
      method: "PUT",
      path: "/api/account/packages/9010/choice",
      body: { enabled: true, accept: true },
    },
  ]);
});

test("a package on but not yet accepted offers Turn on, which reviews it first", async ({
  page,
}) => {
  const writes = await openLibrary(page, {
    ...initial,
    choice: true,
    enabled: true,
    reason: "chosen_on",
    running: { release: null, version: null, why: "needs_consent" },
  });
  await expect(
    page.getByRole("button", { name: "Use in chat: Hoodit trade" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Turn on Hoodit trade" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Turn on" })
    .click();
  await expect(
    page.getByRole("button", { name: "Use in chat: Hoodit trade" }),
  ).toBeVisible();
  expect(writes.map((write) => write.body)).toEqual([
    { enabled: true, accept: true },
  ]);
});

test("a consent refusal opens the review from the row it sends", async ({
  page,
}) => {
  const writes = await openLibrary(
    page,
    { ...initial, needs_consent: false },
    { refuseOnce: true },
  );
  await page.getByRole("button", { name: "Turn on Hoodit trade" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("quotes.example");
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(
    page.getByRole("button", { name: "Use in chat: Hoodit trade" }),
  ).toBeVisible();
  expect(writes.map((write) => write.body)).toEqual([
    { enabled: true },
    { enabled: true, accept: true },
  ]);
});
