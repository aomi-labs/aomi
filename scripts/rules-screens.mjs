// Shoots every rules and agent wallet screen of the Portal against the fake
// backend, in light, dark and phone width: `pnpm run screens:rules [name…]`. Needs a disposable
// database, as the browser suites do. `--no-build` reuses the last Portal
// build, `--keep` leaves the servers up afterwards.
import { chromium } from "@playwright/test";
import { join } from "node:path";
import { createHosts, required, root } from "./browser-hosts.mjs";
import { protectionScreens } from "./protection-screens.mjs";
import { walletScreens } from "./wallet-screens.mjs";

const ports = { portal: 3460, upstream: 3462, portalUpstream: 3463 };
const at = (port) => `http://127.0.0.1:${port}`;
const [portal, upstreamOrigin, portalUpstream] = [
  at(ports.portal),
  at(ports.upstream),
  at(ports.portalUpstream),
];
process.env.BROWSER_CONTRACT_UPSTREAM_URL = upstreamOrigin;
const { startAgentUpstream } =
  await import("../tests/e2e/fake-backend/upstream.ts");
const { portalEnv } = await import("../tests/e2e/portal-env.ts");
const { startEdgeHost } = await import("../tests/e2e/edge-host.ts");
const { fixtureKeys } = await import("../tests/e2e/fixture-wallets.ts");
const { portalAccount, resetContractState, seedCommit, signInThroughUi } =
  await import("../tests/e2e/browser-contract-helpers.ts");

const flags = process.argv.slice(2).filter((arg) => arg.startsWith("--"));
const names = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const databaseUrl = required("AOMI_TEST_DATABASE_URL");
if (process.env.AOMI_TEST_DATABASE_DISPOSABLE !== "1")
  throw new Error("AOMI_TEST_DATABASE_DISPOSABLE=1 must confirm the database");
const output = join(root, "output/playwright/rules-screens");
const hosts = createHosts(output);

const WALLET = "6f1c2b8e-0000-4000-8000-000000000900";
const SECOND_WALLET = "6f1c2b8e-0000-4000-8000-000000000901";
const AGENT = "0x7a3f5e1d2c4b6a8901234567890abcdef012c41e";
const FRIEND = "0x4e27000000000000000000000000000000000001";
const TARGET = "0x2222222222222222222222222222222222222222";
const [ETHEREUM, BASE, ARBITRUM] = ["eip155:1", "eip155:8453", "eip155:42161"];
const SOLANA = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const limit = (token, amount, action = "spend") => ({
  token,
  amount,
  action,
  per: "week",
});
const row = (who, chains, limits = [], access = "run", name) => ({
  who,
  chains,
  limits,
  access,
  ...(name ? { name } : {}),
});
const NONE = { everywhere: [], apps: [], addresses: [], other_apps: "run" };
const SET = {
  everywhere: [limit("usdc", "200"), limit("eth", "0.5"), limit("sol", "5")],
  apps: [
    row("aave", [BASE], [limit("usdc", "100"), limit("usdc", "50", "borrow")]),
    row("jupiter", [SOLANA], [limit("sol", "2")]),
    row("gmx", [ARBITRUM], [], "ask"),
  ],
  addresses: [
    row(FRIEND, [BASE], [limit("usdc", "50", "send")], "run", "Rent"),
  ],
  other_apps: "run",
};
const MANY = {
  everywhere: ["usdc", "eth", "sol", "usdt", "weth"].map((token, i) =>
    limit(token, String(100 + i)),
  ),
  apps: [
    ...["aave", "uniswap", "morpho", "aerodrome"].map((who) =>
      row(who, [BASE]),
    ),
    row("jupiter", [SOLANA]),
    row("kamino", [SOLANA]),
    row("gmx", [ARBITRUM]),
    row("lido", [ETHEREUM]),
  ],
  addresses: [1, 2, 3, 4, 5].map((n) =>
    row(`0x${String(n).padStart(40, "4")}`, [BASE], [], "run", `Friend ${n}`),
  ),
  other_apps: "ask",
};

/** The limits that were there keep their ids, as in the page's own edits. */
function withIds(rules, held) {
  const keep = (limits, before = []) =>
    limits.map((one) => {
      const same = before.find(
        ({ token, action }) => token === one.token && action === one.action,
      );
      return same ? { ...one, id: same.id } : one;
    });
  const rows = (entries, before) =>
    entries.map((entry) => ({
      ...entry,
      limits: keep(
        entry.limits,
        before.find(({ who }) => who === entry.who)?.limits,
      ),
    }));
  return {
    ...rules,
    everywhere: keep(rules.everywhere, held.everywhere),
    apps: rows(rules.apps, held.apps),
    addresses: rows(rules.addresses, held.addresses),
  };
}

async function post(path, body) {
  const response = await fetch(`${upstreamOrigin}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path}: ${await response.text()}`);
  const text = await response.text();
  return text ? JSON.parse(text) : undefined;
}

const SIMULATION = {
  status: "passed",
  balanceChanges: [
    {
      asset: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
      symbol: "USDC",
      amount: "80000000",
      decimals: 6,
      direction: "out",
    },
  ],
  approvals: [],
  warnings: [],
  fees: [],
  guards: [],
  gas: null,
  logs: [],
  networkFee: "0.0000014 ETH",
  networkFeeUsd: "< $0.01",
};
const WITHIN = {
  verdict: "go",
  revision: 1,
  title: "Within your rules",
  coverage: "full",
  reasons: [],
  access: [
    { app: "aave", name: "Aave access", allowed: true, on_chain: false },
  ],
  checks: [
    {
      limit: "a",
      name: "Everywhere",
      token: "usdc",
      symbol: "USDC",
      amount: "200",
      used: "60",
      asked: "80",
      over: false,
      on_chain: false,
    },
  ],
};
const LOANS = [
  {
    chain: BASE,
    token: "usdc",
    symbol: "USDC",
    amount: "450",
    from: "Morpho",
    text: "Borrowed for a moment: 450 USDC from Morpho",
  },
];
/** Long on Aave with 0.01 cbBTC and a loan of 450 USDC, step by step. */
const LEVERAGE = (() => {
  const [usdc, cbbtc, inAave, owed, lender, pool] = [
    "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
    "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf",
    "0xbdb9300b7cde636d9cd4aff00f6f009ffbbc8ee6",
    "0x59dca05b6c26dbd64b5381374aaac5cd05644c28",
    "0xb98c948cfa24072e58935bc004a8a7b376ae746a",
    "0xfbb6eed8e7aa03b138556eedaf5d271a5e1e43ef",
  ];
  const nobody = `0x${"0".repeat(40)}`;
  const aave = { decimals: 8, symbol: "cbBTC", badge: "package:aave" };
  const btc = { asset: cbbtc, symbol: "cbBTC", decimals: 8 };
  const usd = { asset: usdc, symbol: "USDC", decimals: 6 };
  const move = (direction, amount, of, counterparty) => ({
    ...of,
    direction,
    amount,
    counterparty,
    chainId: 8453,
    step: 1,
  });
  return {
    balanceChanges: [
      move("in", "450000000", usd, lender),
      move("in", "912100", btc, pool),
      move("out", "450000000", usd, pool),
      move("out", "1903000", btc, inAave),
      move("in", "1903000", { asset: inAave, ...aave }, nobody),
      move("in", "450000000", { ...usd, asset: owed, debt: true }, nobody),
      move("in", "450000000", usd, pool),
      move("out", "450000000", usd, lender),
    ],
    approvals: [
      ["450000000", usd, pool],
      ["1903000", btc, lender],
      ["450000000", usd, lender],
      ["0", usd, pool],
      ["0", btc, lender],
      ["0", usd, lender],
    ].map(([amount, of, spender]) => ({
      ...of,
      amount,
      spender,
      account: AGENT,
      kind: "allowance",
      standard: "erc20",
      chainId: 8453,
      step: 1,
    })),
  };
})();
/** What the rules say it comes to. */
const MOVES = [
  ["spend", "cbbtc", "cbBTC", "0.0099", "0.0099 cbBTC into Aave"],
  ["borrow", "usdc", "USDC", "450", "Borrow 450 USDC from Aave"],
].map(([deed, token, symbol, amount, text]) => ({
  deed,
  chain: BASE,
  token,
  symbol,
  amount,
  app: "aave",
  name: "Aave",
  text,
}));
let commits = 0;
const reviewOf = (labels, simulation, from) => ({
  version: 2,
  revision: 1,
  digest: "screens",
  request: {
    type: "execute_evm",
    transactions: labels.map((label) => ({
      chain_id: 8453,
      from,
      to: TARGET,
      data: "0x",
      label,
      kind: "transaction",
    })),
    simulation: { ...SIMULATION, ...simulation },
  },
  legs: [],
});

function view(ref, { labels = ["Supply 80 USDC"], simulation, ...more } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    version: 2,
    commit_id: ref,
    thread_id: "rules-screens",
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
    wallet_attempt: null,
    action: null,
    approval: {
      state: "pending",
      client: "portal",
      expires_at: now + 23.5 * 3600,
    },
    // Aomi pays there; `undefined` is a fee nobody knows yet.
    max_network_fee: { amount: "0", payer: "sponsor" },
    review: reviewOf(labels, simulation, more.signer ?? AGENT),
    origin: "portal",
    origin_agent_id: null,
    initiator: "portal",
    notify: "portal",
    sign_url: `${portal}/sign/${ref}`,
    created_at: now - 60,
    ...more,
  };
}
/** A trade the owner's own wallet signs. */
const ownTrade = (signer) => ({
  signer,
  max_network_fee: undefined,
  broadcaster: "wallet",
  state: "needs_signature",
  signing_mode: undefined,
  approval: undefined,
  action: {
    kind: "sign",
    payload: {
      kind: "evm_transaction",
      chain_id: 8453,
      signer,
      transaction: {
        to: TARGET,
        data: "0x",
        value: "0",
        nonce: 0,
        gas: "21000",
        max_fee_per_gas: "1",
        max_priority_fee_per_gas: "1",
      },
    },
  },
});

async function shoot(page, owner, wallet) {
  const failed = [];
  const button = (name) => page.getByRole("button", { name }).first();
  const settle = (ms = 400) => page.waitForTimeout(ms);
  const rulesPage = async () => {
    await page.goto(`${portal}/rules?wallet=${WALLET}`);
    await page.getByRole("heading", { name: "Everywhere" }).waitFor();
    await settle(700);
  };
  const read = () => post("/__rules", { owner });
  // Through the owner's own route, as the page saves.
  const save = async (rules) => {
    const { revision, rules: held } = await read();
    const error = await page.evaluate(
      async ([path, body]) => {
        const response = await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        });
        return response.ok ? null : response.text();
      },
      [
        `/v1/account/wallets/${WALLET}/rules`,
        JSON.stringify({ revision, rules: withIds(rules, held) }),
      ],
    );
    if (error) throw new Error(error);
  };
  const trade = async (more, asked) => {
    const ref = `5f0c2a1e-8d4b-4c3a-9e7f-${String(++commits).padStart(12, "0")}`;
    const state = await seedCommit(ref, owner, view(ref, more), asked);
    return { ref, state };
  };
  const spend = (amount) =>
    trade(
      { labels: [`Supply ${amount} USDC`] },
      { to: { app: "aave" }, chain: BASE, token: "usdc", amount },
    );
  const signPage = async ({ ref }) => {
    await page.goto(`${portal}/sign/${ref}`);
    await page.getByRole("region", { name: "Transaction request" }).waitFor();
    await settle(900);
  };
  const pick = async (field, name) => {
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: field }).first().click();
    await settle(250);
    if (!name) return;
    await page.getByRole("button", { name, exact: true }).last().click();
    await settle(250);
  };
  const rulesWith = async (rules, name) => {
    if (rules !== NONE) await save(rules);
    await rulesPage();
    if (!name) return;
    await button(name).click();
    await settle();
  };
  const judged = (rules, more) => async () =>
    signPage(await trade({ ...more, rules: { ...WITHIN, ...rules } }));
  const ask = async (proposal, name) => {
    await save({ ...NONE, everywhere: SET.everywhere });
    await save({ ...SET, apps: SET.apps.slice(0, 1), addresses: [] });
    await save({ ...SET, apps: SET.apps.slice(0, 1) });
    await save(SET);
    await save({ ...SET, other_apps: "ask" });
    const { revision, rules } = await read();
    const wanted = structuredClone(rules);
    const aave = wanted.apps.find(({ who }) => who === "aave");
    aave.limits[0].amount = "150";
    await post("/__rules", {
      owner,
      proposal: proposal ?? { revision, rules: wanted, note: "A bigger loan" },
    });
    await rulesPage();
    await page.getByRole("button", { name: /^Changes/ }).click();
    await settle(700);
    if (!name) return;
    await button(name).click();
    await settle();
  };

  // A trade the agent made in the chat: its card in the sidebar.
  const chat = async (more, rules, step) => {
    const ref = `5f0c2a1e-8d4b-4c3a-9e7f-${String(++commits).padStart(12, "0")}`;
    let made;
    await page.route("**/v1/agent/chat", async (route) => {
      const response = await route.fetch();
      const events = await response.json();
      if (step)
        for (const event of events.events)
          if (event.type.startsWith("tool_")) Object.assign(event, step(ref));
      made = {
        ...view(ref, more ?? {}),
        thread_id: route.request().postDataJSON().sessionId,
        can_approve: true,
        ...(rules ? { rules } : {}),
      };
      const commits = more ? [made] : [];
      await route.fulfill({ response, json: { ...events, commits } });
    });
    await page.route(`**/commits/${ref}*`, (route) =>
      route.fulfill({ json: made }),
    );
    await page.goto(portal);
    const input = page.getByRole("textbox", { name: "Message input" });
    await input.fill(step ? "[tool] Supply" : "Supply 80 USDC to Aave");
    await input.press("Enter");
    if (step) await page.getByRole("button", { name: /^Worked for/ }).click();
    else await page.getByTestId("aomi-tx-review").waitFor();
    await settle(900);
  };
  /** The step that had Aomi sign, as its own display left it. */
  const chatStep = (more, chip, result) =>
    chat({ approval: null, ...more }, WITHIN, (ref) => ({
      tool_name: "evm_commit",
      result: result ?? {
        commits: [{ commit_id: ref, state: more.state }],
      },
      display: {
        title: {
          running: "Supplying USDC",
          done: "Supply 80 USDC",
          source: "host",
        },
        icon: "glyph:sign",
        chips: [chip],
        details: [],
        refs: [],
      },
    }));

  const wallets = walletScreens({
    page,
    portal,
    owner,
    post,
    settle,
    databaseUrl,
  });
  const screens = {
    "page-empty": () => rulesWith(NONE),
    every: async () => {
      await rulesWith(NONE);
      await button("Set a limit").click();
      await settle();
    },
    "page-one": () => rulesWith({ ...NONE, everywhere: SET.everywhere }),
    "page-set": async () => {
      await save(SET);
      await spend("60");
      await rulesPage();
    },
    "page-many": () => rulesWith(MANY),
    "page-many-open": async () => {
      await rulesWith(MANY);
      const more = page.getByRole("button", { name: /Show \d+ more/ });
      while (await more.count()) {
        await more.first().click();
        await settle();
      }
    },
    "page-limit-gone": () =>
      rulesWith({ ...SET, apps: [row("aave", [BASE])], other_apps: "ask" }),
    "page-failed": async () => {
      await page.route("**/v1/account/wallets/*/rules", (route) =>
        route.fulfill({ status: 503, json: { error: "unavailable" } }),
      );
      await page.goto(`${portal}/rules?wallet=${WALLET}`);
      await page.getByRole("button", { name: "Try again" }).waitFor();
      await settle();
    },
    "every-view": () => rulesWith(SET, /USDC a week/),
    "every-edit": async () => {
      await rulesWith(SET, /USDC a week/);
      await button("Edit").click();
      await settle();
    },
    "app-one": async () => {
      await rulesWith(NONE, "Add app");
    },
    "app-two": async () => {
      await screens["app-one"]();
      await pick(/^App/, "Aave");
      await button("Add limit").click();
      await page.getByRole("textbox", { name: "Amount" }).fill("100");
      await button(/^Add another/).click();
      await page.getByRole("textbox", { name: "Amount" }).last().fill("50");
    },
    "app-kinds": async () => {
      await screens["app-two"]();
      await page.getByRole("button", { name: /^What/ }).last().click();
      await settle();
    },
    "app-chains": async () => {
      await screens["app-one"]();
      await pick(/^App/, "Aave");
      await pick(/^Chains/);
    },
    "app-every": async () => {
      await screens["app-two"]();
      await page.getByRole("switch", { name: /Ask me every time/ }).click();
      await settle();
    },
    market: async () => {
      await screens["app-one"]();
      await pick(/^App/, "Morpho");
      await button("Add limit").click();
      await settle();
    },
    address: () => rulesWith(SET, "Add address"),
    rest: () => rulesWith(SET, /Other supported apps/),
    "rent-view": () => rulesWith(SET, /Rent/),
    "rent-edit": async () => {
      await rulesWith(SET, /Rent/);
      await button("Edit").click();
      await settle();
    },
    "aave-view": () => rulesWith(SET, /^Aave/),
    "aave-edit": async () => {
      await rulesWith(SET, /^Aave/);
      await button("Edit").click();
      await settle();
    },
    "aave-nolimit": async () => {
      await rulesWith({ ...SET, apps: [row("aave", [BASE])] }, /^Aave/);
      await button("Edit").click();
      await settle();
    },
    "aave-remove-run": async () => {
      await rulesWith(SET, /^Aave/);
      await button("Remove").click();
      await settle();
    },
    // Used up: nothing left, and the next trade asks.
    "page-used-up": async () => {
      const [, ...others] = SET.everywhere;
      await save({ ...SET, everywhere: [limit("usdc", "100"), ...others] });
      await spend("100");
      await rulesPage();
    },
    "over-two": async () => {
      await save({ ...SET, everywhere: [limit("usdc", "100")] });
      await spend("60");
      await signPage(await spend("80"));
    },
    "changes-replaced": async () => {
      await ask();
      await post("/__rules", { owner, proposal: { instant_here: true } });
      await rulesPage();
      await page.getByRole("button", { name: /^Changes/ }).click();
      await settle(700);
    },
    "two-wallets": async () => {
      await save(SET);
      await page.route("**/v1/account/agent-wallets", async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        const [first] = body.wallets;
        const second = {
          ...first,
          id: SECOND_WALLET,
          name: "Savings",
          addresses: [{ ...first.addresses[0], address: TARGET }],
        };
        await route.fulfill({
          response,
          json: { ...body, wallets: [first, second] },
        });
      });
      await page.route(`**/wallets/${SECOND_WALLET}/rules`, async (route) => {
        const response = await route.fetch({
          url: route.request().url().replace(SECOND_WALLET, WALLET),
        });
        const body = await response.json();
        await route.fulfill({
          response,
          json: {
            ...body,
            wallet: { ...body.wallet, id: SECOND_WALLET, name: "Savings" },
            rules: { ...NONE, everywhere: [body.rules.everywhere[1]] },
            coverage: {
              ...body.coverage,
              everywhere: [body.coverage.everywhere[1]],
              apps: [],
              addresses: [],
            },
          },
        });
      });
      await page.goto(`${portal}/rules?wallet=${SECOND_WALLET}`);
      await page.getByRole("heading", { name: "Everywhere" }).waitFor();
      await button("Wallet").click();
      await settle();
    },
    changes: () => ask(),
    ask: () => ask(undefined, /Aave limit/),
    "ask-instant": () => ask({ instant_here: true }, /^Claude/),
    "over-app": async () => {
      await save(SET);
      await spend("60");
      await signPage(await spend("80"));
    },
    raise: async () => {
      await screens["over-app"]();
      await button("Raise limit").click();
      await settle(700);
    },
    "trade-ask": async () => {
      await save(SET);
      await signPage(
        await trade(
          { labels: ["Send 5 USDC"] },
          {
            to: { address: "0x9999999999999999999999999999999999999999" },
            chain: BASE,
            token: "usdc",
            amount: "5",
          },
        ),
      );
    },
    inside: judged({}),
    "trade-batch": judged(
      {},
      { labels: ["Approve USDC", "Supply 80 USDC", "Borrow 0.01 ETH"] },
    ),
    "trade-partial": judged({ coverage: "partial" }),
    "trade-fails": judged(
      {},
      {
        simulation: {
          status: "failed",
          error: "execution reverted: SUPPLY_CAP_EXCEEDED",
        },
      },
    ),
    "trade-again": judged(
      {},
      {
        state: "needs_signature",
        approval: null,
        failure_code: "commit_rpc_unavailable",
      },
    ),
    "trade-sending": judged(
      {},
      {
        state: "awaiting_broadcast",
        approval: null,
        transaction_id: `0x${"ab".repeat(32)}`,
        failure_code: "commit_send_insufficient_funds",
      },
    ),
    "trade-fee-unknown": judged({}, { max_network_fee: undefined }),
    "trade-fee-up": async () => {
      const { ref } = await trade({
        rules: WITHIN,
        max_network_fee: { amount: "0.002", payer: "wallet" },
      });
      await page.route(`**/commits/${ref}*/approve`, async (route) => {
        await seedCommit(
          ref,
          owner,
          view(ref, {
            version: 3,
            rules: WITHIN,
            max_network_fee: { amount: "0.003", payer: "wallet" },
          }),
        );
        await route.fulfill({
          status: 409,
          json: { code: "commit_version_conflict" },
        });
      });
      await signPage({ ref });
      await button("Sign transaction").click();
      await settle(900);
    },
    "trade-loan": judged(
      { loans: LOANS, moves: MOVES },
      { simulation: LEVERAGE },
    ),
    "trade-loan-steps": async () => {
      await screens["trade-loan"]();
      await button("Every step").click();
    },
    "trade-not-sent": async () => {
      const { ref } = await trade({
        rules: WITHIN,
        state: "failed",
        approval: null,
        failure_code: "commit_wallet_gas_limit",
      });
      await page.goto(`${portal}/sign/${ref}`);
      await settle(1500);
    },
    "trade-refuse": judged({
      verdict: "refuse",
      title: "Blocked address",
      reasons: [
        {
          kind: "blocked",
          needs: "owner",
          text: "0x2222…2222 can't get money from Aomi",
          chain: BASE,
        },
      ],
    }),
    "trade-own": async () =>
      signPage(await trade(ownTrade(fixtureKeys.evmAddress))),
    "chat-inside": () => chat({}, WITHIN),
    "chat-over": () =>
      chat(
        { labels: ["Supply 80 USDC"] },
        {
          ...WITHIN,
          verdict: "ask",
          title: "40 USDC over Aave limit",
          reasons: [
            {
              kind: "limit",
              needs: "tap",
              text: "Over the limit",
              chain: null,
              limit: "a",
              raise: { limit: "a", amount: "140" },
            },
          ],
          checks: [
            {
              ...WITHIN.checks[0],
              name: "Aave limit",
              amount: "100",
              over: true,
            },
          ],
        },
      ),
    "chat-sending": () =>
      chatStep(
        {
          state: "awaiting_broadcast",
          failure_code: "commit_send_insufficient_funds",
        },
        {
          kind: "status",
          status: "awaiting_signature",
          label: "Awaiting signature",
          icon: "glyph:pending",
        },
      ),
    "chat-not-sent": () =>
      chatStep(
        {
          state: "failed",
          transaction_id: `0x${"ab".repeat(32)}`,
          failure_code: "commit_send_insufficient_funds",
        },
        {
          kind: "status",
          status: "failed",
          label: "Reverted",
          icon: "glyph:x",
        },
      ),
    "chat-not-prepared": () =>
      chatStep(
        { state: "rejected" },
        {
          kind: "chain",
          chain: BASE,
          label: "Base",
          icon: `chain:${BASE}`,
        },
        {
          status: "preparation_failed",
          error: {
            code: "commit_service_rejected",
            service_error_code: "commit_steps_protected",
          },
        },
      ),
    "chat-rules": async () => {
      const { revision } = await read();
      const proposal = { revision, rules: { ...SET, other_apps: "ask" } };
      const filed = await post("/__rules", { owner, proposal });
      await chat(null, null, () => ({
        tool_name: "rules_propose",
        result: { status: "waiting", rules: filed.rules ?? filed },
      }));
      // Its buttons and time are below the fold.
      await page
        .locator(".aui-activity-sidebar")
        .evaluate((panel) => panel.scrollTo(0, panel.scrollHeight));
    },
    "chat-own": () => chat(ownTrade(fixtureKeys.evmAddress)),
    "page-paused": async () => {
      await save(SET);
      await post("/__rules", { owner, standing: "paused" });
      await rulesPage();
    },
    "page-archived": async () => {
      await save(SET);
      await post("/__rules", { owner, standing: "archived" });
      await rulesPage();
    },
    "app-archived": async () => {
      await save(SET);
      await post("/__rules", { owner, standing: "archived" });
      await rulesPage();
      await button(/^Aave/).click();
      await settle();
    },
    "trade-other-wallet": async () => signPage(await trade(ownTrade(TARGET))),
    ...wallets.screens,
    ...protectionScreens({
      ...wallets,
      page,
      owner,
      evmOwner: fixtureKeys.evmAddress,
      wallet,
      post,
      settle,
      databaseUrl,
      sets: { NONE, SET, MANY },
      save,
      rulesPage,
      trade,
      spend,
      signPage,
    }),
    // Last: from here on the browser's wallet is on its second account.
    "trade-switch": async () => {
      await page.goto(portal);
      await settle(2500);
      await wallet.switchAccount(1);
      const link = page.getByRole("button", {
        name: "Verify and add to account",
      });
      await link.click();
      await link.waitFor({ state: "hidden" });
      await settle(1500);
      await signPage(await trade(ownTrade(fixtureKeys.evmAddress)));
    },
  };

  const unknown = names.filter((name) => !screens[name]);
  if (unknown.length) throw new Error(`No such screen: ${unknown.join(", ")}`);
  for (const name of names.length ? names : Object.keys(screens)) {
    try {
      await post("/__reset", {});
      await screens[name]();
      for (const [mode, width, height] of [
        ["light", 1280, 900],
        ["dark", 1280, 900],
        ["phone", 390, 844],
      ]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(
          (dark) => document.documentElement.classList.toggle("dark", dark),
          mode === "dark",
        );
        await settle(250);
        await page.screenshot({ path: join(output, `${name}-${mode}.png`) });
      }
    } catch (error) {
      failed.push(name);
      console.error(`${name}: ${error.message.split("\n")[0]}`);
      await page.screenshot({ path: join(output, `${name}-failed.png`) });
    }
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  return failed;
}

let browser;
try {
  const upstream = await startAgentUpstream({
    port: ports.upstream,
    transactionFrom: fixtureKeys.evmAddress,
  });
  hosts.onStop(() => upstream.close());
  const env = {
    ...process.env,
    ...portalEnv({
      portal,
      upstream: upstream.origin,
      databaseUrl,
      embedOrigins: [],
    }),
    NODE_ENV: "production",
  };
  const pnpm = (...args) => hosts.run("corepack", ["pnpm", ...args], env);
  await pnpm("exec", "tsx", "apps/edge/scripts/migrate-browser-contract-db.ts");
  if (!flags.includes("--no-build")) await pnpm("--filter", "portal", "build");
  await hosts.serve(
    "portal",
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(ports.portalUpstream),
      "--strictPort",
    ],
    { cwd: join(root, "apps/portal"), env, origin: portalUpstream },
  );
  const edge = await startEdgeHost({
    port: ports.portal,
    portalUpstream,
    agentUpstream: upstream.origin,
    trustedOrigins: [],
    databaseUrl,
    log: hosts.log,
  });
  hosts.onStop(() => edge.close());
  browser = await chromium.launch({
    executablePath: process.env.AOMI_CHROMIUM_PATH || undefined,
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  // Not a first visit, which starts on the landing page.
  await context.addCookies([{ name: "aomi-seen", value: "1", url: portal }]);
  // tsx names the functions Playwright sends to the page.
  await context.addInitScript("globalThis.__name = (value) => value");
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await resetContractState();
  const { wallet } = await signInThroughUi(page, {
    family: "evm",
    pageOrigin: portal,
    challengeOrigin: portal,
    privateKeys: fixtureKeys.evm,
    fakeProtection: true,
  }).catch(async (error) => {
    await page.screenshot({ path: join(output, "sign-in-failed.png") });
    throw error;
  });
  const { user } = await portalAccount(page);
  const failed = await shoot(page, user.id, wallet);
  console.log(`Screens are in ${output}`);
  if (failed.length) process.exitCode = 1;
  if (flags.includes("--keep")) {
    console.log(`The Portal stays up at ${portal}. Ctrl+C stops it.`);
    await new Promise(() => {});
  }
} finally {
  await browser?.close();
  await hosts.stop();
}
process.exit();
