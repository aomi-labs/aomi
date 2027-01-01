import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator } from "@playwright/test";
import { privateKeyToAccount } from "viem/accounts";
import {
  expectVerifiedAppRecord,
  portalAccount,
  requiredOrigin,
  resetContractState,
  seedCommit,
  sendPrompt,
  signInThroughUi,
  signOutThroughUi,
  upstreamRecords,
} from "./browser-contract-helpers";
import { fixtureKeys } from "./fixture-wallets";
import { installBrowserWallet } from "./hosted-wallet-fixture";

const portalOrigin = requiredOrigin("BROWSER_CONTRACT_PORTAL_URL");
const keys = fixtureKeys;

/** The element painted at the dialog card's centre belongs to that card. */
const isOnTop = (dialog: Locator) =>
  dialog.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return Boolean(hit && node.contains(hit));
  });

test.beforeEach(async () => resetContractState());
test.beforeEach(async ({}, testInfo) => testInfo.setTimeout(90_000));
// Ideas are researched in a chat of Edge's own guest. Here it would be the first
// chat the upstream records, ahead of the account under test.
test.beforeEach(({ context }) =>
  context.route("**/api/onboarding*", (route) =>
    route.fulfill({ status: 503 }),
  ),
);

for (const family of ["evm", "svm"] as const) {
  test(`${family.toUpperCase()} signs in through production Portal and preserves its canonical session`, async ({
    page,
  }) => {
    const { wallet, verified } = await signInThroughUi(page, {
      family,
      pageOrigin: portalOrigin,
      challengeOrigin: portalOrigin,
      privateKeys: family === "evm" ? [keys.evm[0]!] : undefined,
      svmSecretKey: family === "svm" ? keys.svm : undefined,
    });
    expect(verified?.status()).toBe(200);
    expect(wallet.signatureCount).toBe(1);
    const account = await portalAccount(page);
    expect(account.guest).not.toBe(true);
    expect(account.user?.id).toBeTruthy();
    expect(account.session).toMatchObject({ carrier: "better_auth" });
    expect(
      account.wallets?.some(
        (entry) =>
          entry.family === family &&
          entry.address?.toLowerCase() === wallet.address.toLowerCase(),
      ),
    ).toBe(true);

    const message = `${family} production contract`;
    await sendPrompt(page, message);
    const chat = (await upstreamRecords()).find(
      (record) => record.method === "POST" && record.path === "/v1/agent/chat",
    );
    expectVerifiedAppRecord(chat, account.user!.id!, "session");
    expect(wallet.blocked).toEqual([]);

    if (family === "evm") {
      const settingsRequests: string[] = [];
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (
          path === "/v1/account" ||
          path === "/v1/account/credits" ||
          path === "/api/account"
        )
          settingsRequests.push(path);
      });
      let firstOpenRequests = 0;
      for (let open = 0; open < 2; open++) {
        await page
          .getByRole("button", { name: "Open settings", exact: true })
          .click();
        const settings = page.getByRole("dialog", {
          name: "Settings",
          exact: true,
        });
        await expect(
          settings.getByRole("navigation", { name: "Settings sections" }),
        ).toBeVisible();
        await settings
          .getByRole("button", { name: "Account", exact: true })
          .click();
        await expect(
          settings.getByRole("heading", { name: "Account", exact: true }),
        ).toBeVisible();
        await expect(
          settings.getByRole("button", { name: "Sign out", exact: true }),
        ).toBeVisible();
        await settings
          .getByRole("button", { name: "Close settings", exact: true })
          .click();
        await expect(settings).toBeHidden();
        if (open === 0) firstOpenRequests = settingsRequests.length;
        else expect(settingsRequests).toHaveLength(firstOpenRequests);
      }

      // A popup opened from inside Settings lands above it, and Escape
      // closes only that popup.
      await page
        .getByRole("button", { name: "Open settings", exact: true })
        .click();
      const settings = page.getByRole("dialog", {
        name: "Settings",
        exact: true,
      });
      await settings
        .getByRole("button", { name: "Account", exact: true })
        .click();
      await settings
        .getByRole("button", { name: "Add a wallet", exact: true })
        .first()
        .click();
      const picker = page.getByRole("dialog", {
        name: "Add a wallet",
        exact: true,
      });
      await expect(picker).toBeVisible();
      await expect.poll(() => isOnTop(picker)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(picker).toBeHidden();
      await expect(settings).toBeVisible();
      await settings
        .getByRole("button", { name: "Close settings", exact: true })
        .click();
      await expect(settings).toBeHidden();
    }

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("button", { name: "Open account menu" }),
    ).toBeVisible({
      timeout: 30_000,
    });
    expect((await portalAccount(page)).user?.id).toBe(account.user?.id);
    expect(wallet.signatureCount).toBe(1);
  });
}

test("rejected first-party wallet signature leaves no durable signed-in account", async ({
  page,
}) => {
  const { wallet, verified } = await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [keys.evm[0]!],
    rejectSignatures: true,
  });
  expect(verified).toBeUndefined();
  expect(wallet.signatureCount).toBe(0);
  await expect(
    page.getByRole("dialog", { name: "Check MetaMask" }),
  ).toBeVisible();
  const session = await page.evaluate(async () => {
    const response = await fetch("/api/auth/get-session", {
      credentials: "include",
    });
    return response.json();
  });
  expect(session?.user?.isAnonymous).not.toBe(false);
});

test("explicit UI wallet linking adds a second key to the same canonical user", async ({
  page,
}) => {
  const { wallet } = await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: keys.evm,
  });
  const before = await portalAccount(page);
  await wallet.switchAccount(1);
  const picker = page.getByRole("dialog", { name: "New address in MetaMask" });
  await expect(picker).toBeVisible();
  const link = picker.getByRole("button", {
    name: "Verify and add to account",
    exact: true,
  });
  await expect(link).toBeEnabled({ timeout: 30_000 });
  await link.click();
  await expect
    .poll(async () => (await portalAccount(page)).wallets?.length, {
      timeout: 30_000,
    })
    .toBe(2);
  const after = await portalAccount(page);
  expect(after.user?.id).toBe(before.user?.id);
  expect(after.wallets?.map((entry) => entry.address?.toLowerCase())).toEqual(
    expect.arrayContaining(
      wallet.addresses.map((address) => address.toLowerCase()),
    ),
  );
  expect(wallet.signatureCount).toBe(2);
});

/** A transaction the CLI made for one of the owner's own wallets. */
const walletTrade = (ref: string, signer: string) => ({
  version: 1,
  commit_id: ref,
  thread_id: "cli-thread",
  stage_id: "direct:contract:0",
  chain_family: "evm",
  chain_ref: "84532",
  signer,
  broadcaster: "wallet",
  state: "needs_signature",
  transaction_id: null,
  failure_code: null,
  batch: null,
  wallet_attempt: null,
  action: {
    kind: "sign",
    payload: {
      kind: "evm_transaction",
      chain_id: 84532,
      signer,
      transaction: {
        to: "0x2222222222222222222222222222222222222222",
        data: "0x",
        value: "0",
        nonce: 0,
        gas: "21000",
        max_fee_per_gas: "1",
        max_priority_fee_per_gas: "1",
      },
    },
  },
  review: {
    version: 1,
    revision: 1,
    digest: "contract-digest",
    request: {
      type: "execute_evm",
      transactions: [
        {
          chain_id: 84532,
          from: signer,
          to: "0x2222222222222222222222222222222222222222",
          data: "0x",
          label: "Contract transfer",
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
  origin: "cli",
  origin_agent_id: null,
  initiator: "cli",
  notify: "cli",
  sign_url: `${portalOrigin}/sign/${ref}`,
  created_at: Math.floor(Date.now() / 1000) - 120,
});

test("a trade names the wallet to switch to, and switching never signs", async ({
  page,
}) => {
  const { wallet } = await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [keys.evm[0]!],
    rabbyPrivateKey: keys.evm[1]!,
  });
  const owner = (await portalAccount(page)).user!.id!;
  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Add a wallet" }).click();
  await page
    .getByRole("dialog", { name: "Add a wallet" })
    .getByTestId("aomi-sign-in-choice-evm-rabby")
    .click();
  await expect
    .poll(async () => (await portalAccount(page)).wallets?.length, {
      timeout: 30_000,
    })
    .toBe(2);
  const signatures = wallet.signatureCount;

  // Rabby is the active wallet now; the trade is MetaMask's.
  const ref = "cmt_other_wallet";
  await seedCommit(ref, owner, walletTrade(ref, keys.evmAddress));
  await page.goto(`${portalOrigin}/sign/${ref}`);
  const request = page.getByRole("region", { name: "Transaction request" });
  await request
    .getByRole("button", { name: "Switch to MetaMask", exact: true })
    .click({ timeout: 30_000 });
  await expect(
    request.getByRole("button", { name: "Sign transaction", exact: true }),
  ).toBeEnabled();

  // And back, for a trade of Rabby's.
  const back = "cmt_other_wallet_back";
  await seedCommit(
    back,
    owner,
    walletTrade(back, privateKeyToAccount(keys.evm[1]!).address),
  );
  await page.goto(`${portalOrigin}/sign/${back}`);
  await expect(
    request.getByRole("button", { name: "Switch to Rabby", exact: true }),
  ).toBeEnabled({ timeout: 30_000 });
  expect(wallet.signatureCount).toBe(signatures);
  expect(wallet.blocked).toEqual([]);
});

test("sign-out and account switching isolate agent history", async ({
  page,
}) => {
  const first = await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [keys.evm[0]!],
  });
  const firstAccount = await portalAccount(page);
  await sendPrompt(page, "private history for account one");
  await signOutThroughUi(page);

  await first.wallet.switchAccount(0);
  await page.close();
  const secondPage = await page.context().newPage();
  await signInThroughUi(secondPage, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [keys.evm[1]!],
  });
  const secondAccount = await portalAccount(secondPage);
  expect(secondAccount.user?.id).not.toBe(firstAccount.user?.id);
  const sessions = await secondPage.evaluate(async () => {
    const response = await fetch("/v1/agent/sessions", {
      credentials: "include",
    });
    return response.json();
  });
  expect(JSON.stringify(sessions)).not.toContain(
    "private history for account one",
  );
});

test("a sign link is login-only and returns to its review after sign-in", async ({
  page,
}) => {
  const ref = "cmt_contract";
  const signer = keys.evmAddress;
  await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [keys.evm[0]!],
  });
  const owner = (await portalAccount(page)).user!.id!;
  const seeded = walletTrade(ref, signer);
  await seedCommit(ref, owner, seeded);
  await signOutThroughUi(page);
  await page.close();

  // Signed out, the sign page itself opens the wallet picker with its
  // purpose; closed, it leaves a Sign in sheet that reopens it. The wallet
  // goes in before the page loads: sign-in below never navigates.
  const signedOut = await page.context().newPage();
  await installBrowserWallet(signedOut, {
    family: "evm",
    pageOrigin: portalOrigin,
    evmPrivateKeys: [keys.evm[0]!],
  });
  // The page preloads the commit while restoring the session. Edge rejects a
  // missing session, or the backend hides the owner's commit from a guest.
  const commitPath = `/v1/commits/${ref}`;
  const earlyRead = signedOut.waitForResponse(`${portalOrigin}${commitPath}`);
  await signedOut.goto(`${portalOrigin}/sign/${ref}`);
  const earlyStatus = (await earlyRead).status();
  expect([401, 404]).toContain(earlyStatus);
  const picker = signedOut.getByRole("dialog", { name: "Sign in to Aomi" });
  await expect(picker.getByText("To review a trade")).toBeVisible({
    timeout: 30_000,
  });
  await picker.getByRole("button", { name: "Close" }).click();

  await signInThroughUi(signedOut, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [keys.evm[0]!],
    navigate: false,
    expectAccountMenu: false,
  });
  await expect(signedOut).toHaveURL(`${portalOrigin}/sign/${ref}`);
  const request = signedOut.getByRole("region", {
    name: "Transaction request",
  });
  await expect(request).toBeVisible({ timeout: 30_000 });
  await expect(signedOut.getByText("From CLI · 2 min ago")).toBeVisible();
  await expect(
    request.getByRole("region", { name: "Wallet impact", exact: true }),
  ).toBeVisible();
  await expect(request.getByText("Simulation passed")).toBeVisible();
  await expect(
    request.getByRole("button", { name: "Sign transaction", exact: true }),
  ).toBeVisible();
  await expect(
    request.getByRole("button", { name: "Reject", exact: true }),
  ).toBeVisible();
  await expect(request.getByRole("button", { name: /Approve/ })).toHaveCount(0);
  const reads = (await upstreamRecords()).filter(
    (record) => record.path === commitPath,
  );
  for (const read of reads) {
    expect(read.headers["x-thread-id"]).toBeUndefined();
  }
  if (earlyStatus === 404) {
    const guest = reads.shift();
    expect(guest?.principal?.principal_class).toBe("guest");
    expect(guest?.principal?.sub).not.toBe(owner);
  }
  expect(reads.length).toBeGreaterThan(0);
  for (const read of reads) {
    expect(read.principal).toMatchObject({
      sub: owner,
      auth_source: "session",
      principal_class: "user",
    });
  }
  // The side panel's review: its To sign well, no explorer link.
  await expect(
    request.getByRole("region", {
      name: "Transactions to sign, in signing order",
    }),
  ).toBeVisible();
  await expect(request.getByRole("link", { name: /explorer/i })).toHaveCount(0);
  await expect(signedOut).toHaveScreenshot(
    "sign-page-review.png",
    screenshot(),
  );

  // Sent: Commit Service holds the wallet's transaction but has not
  // confirmed it. One "sent" screen, the step bar signed, nothing to press.
  const sentRef = "cmt_contract_sent";
  await seedCommit(sentRef, owner, {
    ...seeded,
    commit_id: sentRef,
    version: 2,
    wallet_attempt: {
      attempt_id: "attempt-contract",
      transport: "browser_send",
      state: "observing",
      transaction_id: `0x${"cd".repeat(32)}`,
      failure_code: null,
    },
    sign_url: `${portalOrigin}/sign/${sentRef}`,
  });
  await signedOut.goto(`${portalOrigin}/sign/${sentRef}`);
  await expect(
    signedOut.getByRole("heading", { name: "Transaction sent" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(signedOut.getByRole("status")).toHaveText("Confirming");
  await expect(signedOut.getByLabel(/signing: signed/)).toBeVisible();
  await expect(signedOut.getByRole("button", { name: "Reject" })).toHaveCount(
    0,
  );
  await expect(signedOut.getByRole("link", { name: /explorer/i })).toHaveCount(
    0,
  );
  await expect(signedOut).toHaveScreenshot("sign-page-sent.png", screenshot());
});

test("a portal session approves a parked agent-wallet commit on its sign page", async ({
  page,
}) => {
  const ref = "5f0c2a1e-8d4b-4c3a-9e7f-1b2c3d4e5f60";
  const agent = "0x7a3f00000000000000000000000000000000c41e";
  await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [keys.evm[0]!],
  });
  const owner = (await portalAccount(page)).user!.id!;
  await seedCommit(ref, owner, {
    version: 2,
    commit_id: ref,
    thread_id: "mcp-thread",
    stage_id: "direct:approval:0",
    chain_family: "evm",
    chain_ref: "84532",
    signer: agent,
    broadcaster: "hosted",
    state: "awaiting_approval",
    signing_mode: "auto",
    transaction_id: null,
    failure_code: null,
    batch: null,
    max_network_fee: { amount: "0", payer: "sponsor" },
    wallet_attempt: null,
    action: null,
    approval: {
      state: "pending",
      client: "oauth:contract",
      expires_at: 1_900_000_000,
    },
    review: {
      version: 2,
      revision: 1,
      digest: "approval-digest",
      request: {
        type: "execute_evm",
        transactions: [
          {
            chain_id: 84532,
            from: agent,
            to: "0x2222222222222222222222222222222222222222",
            data: "0x",
            label: "Agent transfer",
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
    origin: "mcp",
    origin_agent_id: null,
    initiator: "oauth:contract",
    notify: "oauth:contract",
    sign_url: `${portalOrigin}/sign/${ref}`,
    created_at: Math.floor(Date.now() / 1000) - 60,
  });

  await page.goto(`${portalOrigin}/sign/${ref}`);
  const request = page.getByRole("region", { name: "Transaction request" });
  await expect(request).toBeVisible({ timeout: 30_000 });
  // No wallet to connect: Aomi signs with the agent wallet.
  await expect(
    request.getByRole("button", { name: /Connect wallet|Switch to/ }),
  ).toHaveCount(0);
  await request
    .getByRole("button", { name: "Sign transaction", exact: true })
    .click();
  // Sign spins in place while Aomi signs; there is no "Signing…" screen.
  await expect(request.getByRole("button", { name: /Signing…/ })).toBeVisible({
    timeout: 30_000,
  });

  // "Signing…" shows as the request leaves; wait for the upstream to see it.
  const approve = async () =>
    (await upstreamRecords()).find(
      (record) =>
        record.method === "POST" &&
        record.path === `/v1/commits/${ref}/approve`,
    );
  await expect.poll(async () => (await approve())?.principal?.sub).toBe(owner);
  expect((await approve())?.principal?.auth_source).toBe("session");
});

function screenshot() {
  return {
    animations: "disabled" as const,
    caret: "hide" as const,
    scale: "css" as const,
    maxDiffPixelRatio: 0.002,
    stylePath: fileURLToPath(new URL("./visual-stable.css", import.meta.url)),
  };
}

// A loopback public client follows the browser callback. Its token and MCP
// calls use an isolated request context, never the Portal's signed-in cookies.
test("MCP consent reuses the Aomi session through PKCE and the first wallet read", async ({
  page,
  request,
}) => {
  const { wallet } = await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portalOrigin,
    challengeOrigin: portalOrigin,
    privateKeys: [keys.evm[0]!],
  });
  const account = await portalAccount(page);
  const auth = portalOrigin + "/api/auth/oauth2";
  const resource = portalOrigin + "/v1/mcp";
  const redirect = "http://127.0.0.1:43199/callback";
  const scope = "aomi:read offline_access";
  const registration = await request.post(auth + "/register", {
    data: {
      client_name: "MCP browser fixture",
      application_type: "native",
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      redirect_uris: [redirect],
      scope,
    },
  });
  expect(registration.status()).toBe(201);
  const { client_id } = await registration.json();
  const verifier = randomBytes(48).toString("base64url");
  const state = randomUUID();
  const query = new URLSearchParams({
    client_id,
    resource,
    scope,
    state,
    redirect_uri: redirect,
    response_type: "code",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  await page.route(redirect + "?**", (route) =>
    route.fulfill({ body: "Callback received" }),
  );
  const allow = page.getByRole("button", { name: "Allow", exact: true });
  const deny = page.getByRole("button", { name: "Deny", exact: true });
  const review = async (width: number, height: number, nonce: string) => {
    await page.setViewportSize({ width, height });
    query.set("state", nonce);
    await page.goto(auth + "/authorize?" + query, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "Allow MCP browser fixture?" }),
    ).toBeVisible();
    await expect(page.getByText("Continue with Google")).toHaveCount(0);
    const identity = page.getByText(/Signed in as/);
    await expect(identity).toBeInViewport();
    expect((await identity.boundingBox())?.height).toBeGreaterThan(18);
    await expect(allow).toBeInViewport();
    await expect(deny).toBeInViewport();
  };

  const deniedState = randomUUID();
  await review(440, 757, deniedState);
  await deny.click();
  await page.waitForURL(redirect + "?**");
  const denied = new URL(page.url()).searchParams;
  expect(denied.get("state")).toBe(deniedState);
  expect(denied.get("error")).toBe("access_denied");
  expect(denied.has("code")).toBe(false);

  await review(372, 701, state);
  await page.context().setOffline(true);
  await allow.click();
  await expect(page.getByText(/You’re offline/)).toBeVisible();
  await page.context().setOffline(false);
  await allow.click();
  await page.waitForURL(redirect + "?**");
  const callback = new URL(page.url()).searchParams;
  expect(callback.get("state")).toBe(state);
  expect(wallet.signatureCount).toBe(1);
  const exchange = await request.post(auth + "/token", {
    form: {
      grant_type: "authorization_code",
      client_id,
      resource,
      redirect_uri: redirect,
      code: callback.get("code")!,
      code_verifier: verifier,
    },
  });
  expect(exchange.status()).toBe(200);
  const token = await exchange.json();
  expect(typeof token.refresh_token).toBe("string");
  const read = await request.post(resource, {
    headers: {
      authorization: `Bearer ${token.access_token}`,
      accept: "application/json, text/event-stream",
    },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "aomi_wallet", arguments: {} },
    },
  });
  expect(read.status()).toBe(200);
  expect(await read.json()).toMatchObject({
    id: 1,
    result: { content: [{ text: "Wallets loaded" }] },
  });
  const calls = (await upstreamRecords()).filter(
    ({ path }) => path === "/v1/mcp",
  );
  expect(calls).toHaveLength(1);
  expect(calls[0]?.principal).toMatchObject({
    sub: account.user!.id,
    client_id,
    auth_source: "oauth",
  });
});
