import { expect, test, type Page } from "@playwright/test";
import {
  portalAccount,
  requiredOrigin,
  resetContractState,
  seedCommit,
  signInThroughUi,
} from "./browser-contract-helpers";
import { fixtureKeys } from "./fixture-wallets";

const portalOrigin = requiredOrigin("BROWSER_CONTRACT_PORTAL_URL");
const AGENT = "0x7a3f5e1d2c4b6a8901234567890abcdef012c41e";

test.beforeEach(async () => resetContractState());
test.beforeEach(async ({}, testInfo) => testInfo.setTimeout(90_000));

const commit = (ref: string, amount: string) => ({
  version: 2,
  commit_id: ref,
  thread_id: "rules-thread",
  stage_id: "direct:rules:0",
  chain_family: "evm",
  chain_ref: "8453",
  signer: AGENT,
  broadcaster: "hosted",
  state: "awaiting_approval",
  signing_mode: "auto",
  transaction_id: null,
  failure_code: null,
  batch: null,
  max_network_fee: { amount: "0", payer: "sponsor" },
  wallet_attempt: null,
  action: null,
  approval: { state: "pending", client: "portal", expires_at: 1_900_000_000 },
  review: {
    version: 2,
    revision: 1,
    digest: `rules-${amount}`,
    request: {
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: AGENT,
          to: "0x2222222222222222222222222222222222222222",
          data: "0x",
          label: `Supply ${amount} USDC`,
          kind: "transaction",
        },
      ],
      simulation: {
        status: "passed",
        balanceChanges: [],
        approvals: [],
        warnings: [],
        fees: [],
        guards: [],
        gas: null,
        logs: [],
      },
    },
    legs: [],
  },
  origin: "portal",
  origin_agent_id: null,
  initiator: "portal",
  notify: "portal",
  sign_url: `${portalOrigin}/sign/${ref}`,
  created_at: Math.floor(Date.now() / 1000) - 60,
});

const openRules = async (page: Page) => {
  await page.goto(`${portalOrigin}/rules`);
  await expect(page.getByRole("heading", { name: "Everywhere" })).toBeVisible({
    timeout: 30_000,
  });
};

test("the owner makes, edits, raises from a trade and removes a rule", async ({
  page,
}) => {
  await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [fixtureKeys.evm[0]!],
  });
  const owner = (await portalAccount(page)).user!.id!;
  const sheet = page.getByRole("dialog");
  const saved = async () => {
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet).toHaveCount(0);
  };
  const aave = page.getByRole("button", { name: /^Aave/ });

  // 200 USDC a week everywhere, Aave 100 a week.
  await openRules(page);
  await page.getByRole("button", { name: "Set a limit" }).click();
  await sheet.getByRole("textbox", { name: "Amount" }).fill("200");
  await saved();
  await expect(page.getByText("200 left")).toBeVisible();
  await page.getByRole("button", { name: "Add app" }).click();
  await sheet.getByRole("button", { name: /^App/ }).click();
  await page.getByRole("button", { name: "Aave", exact: true }).click();
  await sheet.getByRole("button", { name: "Add limit" }).click();
  await sheet.getByRole("textbox", { name: "Amount" }).fill("80");
  await saved();
  await expect(aave).toContainText("0 / 80");

  // A click shows it, Edit changes it.
  await aave.click();
  await expect(sheet.getByText("Spending counts toward")).toBeVisible();
  await sheet.getByRole("button", { name: "Edit" }).click();
  await sheet.getByRole("textbox", { name: "Amount" }).fill("100");
  await saved();
  await expect(aave).toContainText("0 / 100");

  // Within the rules it runs by itself; the next one goes over.
  const [first, second] = [1, 2].map(
    (n) => `5f0c2a1e-8d4b-4c3a-9e7f-00000000000${n}`,
  ) as [string, string];
  const trade = (amount: string) => ({
    to: { app: "aave" },
    chain: "eip155:8453",
    token: "usdc",
    amount,
  });
  expect(await seedCommit(first, owner, commit(first, "60"), trade("60"))).toBe(
    "confirmed",
  );
  expect(
    await seedCommit(second, owner, commit(second, "80"), trade("80")),
  ).toBe("waiting");
  await page.goto(`${portalOrigin}/sign/${second}`);
  const request = page.getByRole("region", { name: "Transaction request" });
  await expect(request.getByText("40 USDC over Aave limit")).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    request.getByRole("button", { name: "Sign once" }),
  ).toBeVisible();

  // The needed amount is filled in; the trade still waits for a signature.
  await request.getByRole("button", { name: "Raise limit" }).click();
  await expect(page.getByRole("textbox", { name: "Amount" })).toHaveValue(
    "140",
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(request.getByText(/^Within your rules/)).toBeVisible();
  await request.getByRole("button", { name: "Sign transaction" }).click();
  await expect(request.getByRole("button", { name: "Signing…" })).toBeVisible();

  await openRules(page);
  await expect(aave).toContainText("140 / 140");
  await expect(page.getByText("60 left")).toBeVisible();

  await aave.click();
  await sheet.getByRole("button", { name: "Remove" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Remove" })
    .last()
    .click();
  await expect(aave).toHaveCount(0);
  await page.getByRole("button", { name: /^USDC a week/ }).click();
  await sheet.getByRole("button", { name: "Remove" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Remove" })
    .last()
    .click();
  await expect(page.getByText("No limit").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Set a limit" })).toBeVisible();
});

test("rules that can't be read never look like no rules", async ({ page }) => {
  await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [fixtureKeys.evm[0]!],
  });
  const path = /\/v1\/account\/wallets\/[^/]+\/rules$/;
  await page.route(path, (route) => route.fulfill({ status: 503 }));
  await page.goto(`${portalOrigin}/rules`);
  const retry = page.getByRole("button", { name: /Try again|Retry/ });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("No limit")).toHaveCount(0);
  await page.unroute(path);
  await retry.click();
  await expect(page.getByText("No limit").first()).toBeVisible();
});
