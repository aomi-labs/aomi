// The on-chain protection screens of `pnpm run screens:rules`: setting it up,
// signing one step after another, the protected Rules page, and trades the
// owner signs.
import { createRequire } from "node:module";

const { Pool } = createRequire(
  new URL("../packages/account/package.json", import.meta.url),
)("pg");

const BASE = "eip155:8453";
const ARBITRUM = "eip155:42161";
const SOLANA = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const MORE = [10, 137, 56, 43114, 4663, 143, 4326].map((id) => `eip155:${id}`);
const PHANTOM = "7Kp2mWqYvR4nZsXcJdLbTfGh3uEa8oPiQxVyNrMk9fQa";
const RABBY = "0x7a3f0000000000000000000000000000000091c2";

/** Two more wallets the account signs in with, not connected here. */
async function linkOwners(databaseUrl, owner) {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    for (const [id, family, address] of [
      [7001, "svm", PHANTOM],
      [7002, "evm", RABBY],
    ])
      await pool.query(
        `insert into public_keys (id, chain_type, address, user_id,
           provider_managed, created_at, updated_at)
         values ($1, $2, $3, $4, false, 1, 1) on conflict do nothing`,
        [id, family, address, owner],
      );
  } finally {
    await pool.end();
  }
}

export function protectionScreens({
  page,
  portal,
  owner,
  evmOwner,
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
  store,
  trading,
  balances,
  manage,
}) {
  const owners = {
    evm: { address: evmOwner, name: "MetaMask" },
    solana: { address: PHANTOM, name: "Phantom" },
  };
  const button = (name) => page.getByRole("button", { name }).last();
  const click = async (name, ms = 400) => {
    await button(name).click();
    await settle(ms);
  };
  const seed = (body) => post("/__protection", { owner, ...body });
  /** A wallet with `rules`, protected on `on`. */
  const ready = async (rules, on = [], more = {}) => {
    await linkOwners(databaseUrl, owner);
    await store({ wallets: [trading], balances });
    await seed({ waitMs: 0 });
    if (rules !== NONE) await save(rules);
    await seed({
      ...(on.length ? { on: { chains: on, owners } } : {}),
      ...more,
    });
  };
  const opened = async (rules, on, more) => {
    await ready(rules, on, more);
    await rulesPage();
  };
  const row = async (name) => {
    await page.getByRole("button", { name }).first().click();
    await settle();
  };
  const MINE = [BASE, ARBITRUM, SOLANA];
  const AAVE = { ...SET, apps: SET.apps.slice(0, 1), other_apps: "ask" };
  const raised = {
    ...SET,
    everywhere: SET.everywhere.map((limit, at) =>
      at ? limit : { ...limit, amount: "300" },
    ),
  };
  /** Rules that touch ten chains. */
  const TEN = {
    ...MANY,
    addresses: [
      ...MANY.addresses,
      { ...SET.addresses[0], limits: [], chains: MORE },
    ],
  };
  const setup = async (rules = SET, more) => {
    await opened(rules, [], more);
    await click("Turn on", 900);
  };
  const signing = async (more) => {
    await setup({ ...AAVE, addresses: SET.addresses }, more);
    await click(/^Continue · /, 700);
  };
  const morpho = (amount) => ({
    to: { app: "morpho" },
    chain: BASE,
    token: "usdc",
    amount,
  });

  const noAccess = async () => {
    await ready(SET, MINE);
    await signPage(await trade({ labels: ["Supply 40 USDC"] }, morpho("40")));
  };

  return {
    "page-off": () => opened(SET),
    "page-on": () => opened(SET, MINE),
    "page-on-one": () => opened(SET, [BASE]),
    "page-on-many": () => opened(MANY, [...MINE, ...MORE], { more: MORE }),
    "page-pending": async () => {
      await signing({ waitMs: 60_000 });
      await click(/^Sign 1/, 900);
      await click("Cancel", 600);
    },
    "page-change-left": async () => {
      await ready(SET, MINE);
      await save(raised);
      await rulesPage();
    },
    "page-access-gone": async () => {
      await ready(SET, MINE);
      await save({ ...SET, apps: SET.apps.slice(1) });
      await rulesPage();
    },
    "page-unread": () => opened(SET, MINE, { unread: [ARBITRUM] }),
    "page-lower": () =>
      opened(SET, MINE, {
        counted: [{ chain: BASE, token: "usdc", amount: 150 }],
      }),
    "every-lower": async () => {
      await opened(SET, MINE, {
        counted: [{ chain: BASE, token: "usdc", amount: 150 }],
        unread: [ARBITRUM],
      });
      await row(/USDC a week/);
    },
    setup: () => setup(),
    "setup-many": () => setup(TEN, { more: MORE }),
    "setup-open": async () => {
      await setup();
      await click("Everywhere limits");
    },
    "setup-add": async () => {
      await opened(SET, [BASE]);
      await click("Manage");
      await click("Protect another chain", 900);
    },
    "owner-menu": async () => {
      await setup();
      await click(/^EVM owner/);
    },
    "sign-1": () => signing(),
    "sign-2": async () => {
      await signing();
      await click(/^Sign 1/, 900);
    },
    "sign-refused": async () => {
      await signing();
      wallet.rejectNext();
      await click(/^Sign 1/, 900);
    },
    "sign-wait": async () => {
      await signing({ waitMs: 60_000 });
      await click(/^Sign 1/, 900);
      await click(/^Sign 2/, 900);
    },
    "sign-done": async () => {
      await signing();
      await click(/^Sign 1/, 900);
      await click(/^Sign 2/, 3_500);
      await button("Done").waitFor();
    },
    "changes-turned-on": async () => {
      await signing();
      await click(/^Sign 1/, 900);
      await click(/^Sign 2/, 3_500);
      await click("Done");
      await page.getByRole("button", { name: /^Changes/ }).click();
      await settle(700);
    },
    "sign-many": async () => {
      await setup(TEN, { more: MORE });
      await click(/^Continue · /, 700);
    },
    "every-on": async () => {
      await ready(SET, MINE);
      await spend("60");
      await rulesPage();
      await row(/USDC a week/);
    },
    "every-edit-on": async () => {
      await opened(SET, MINE);
      await row(/USDC a week/);
      await click("Edit");
      await page.getByRole("textbox", { name: "Amount" }).first().fill("300");
      await settle(900);
    },
    "every-sign": async () => {
      await opened(SET, [BASE, ARBITRUM]);
      await row(/USDC a week/);
      await click("Edit");
      await page.getByRole("textbox", { name: "Amount" }).first().fill("300");
      await click(/^Continue · /, 900);
    },
    "every-edit-off": async () => {
      await opened(SET);
      await row(/USDC a week/);
      await click("Edit");
    },
    "aave-on": async () => {
      await ready(SET, MINE);
      await spend("60");
      await rulesPage();
      await row(/^Aave/);
    },
    "app-protected": async () => {
      await opened(SET, MINE);
      await row(/^Aave/);
      await click("Edit");
      await page.getByRole("switch", { name: /Ask me every time/ }).click();
      await settle(900);
    },
    "access-sign": async () => {
      await opened(SET, MINE);
      await row(/^Aave/);
      await click("Remove", 900);
      await click(/^Continue · /, 900);
    },
    "aave-remove": async () => {
      await opened(SET, MINE);
      await row(/^Aave/);
      await click("Remove", 900);
    },
    "rent-on": async () => {
      await opened(SET, MINE);
      await row(/Rent/);
    },
    "rent-edit-on": async () => {
      await opened(SET, MINE);
      await row(/Rent/);
      await click("Edit");
    },
    "rest-on": async () => {
      await opened(SET, MINE);
      await row(/Other supported apps/);
    },
    "changes-on": async () => {
      await ready(SET, MINE);
      await save(raised);
      await rulesPage();
      await page.getByRole("button", { name: /^Changes/ }).click();
      await settle(700);
    },
    "manage-one": async () => {
      await opened(SET, [BASE, ARBITRUM]);
      await click("Manage", 600);
    },
    "manage-protection": async () => {
      await opened(SET, MINE);
      await click("Manage", 600);
    },
    "manage-many": async () => {
      await opened(MANY, [...MINE, ...MORE], { more: MORE });
      await click("Manage", 600);
    },
    "owner-sign": async () => {
      await opened(SET, [BASE]);
      await click("Manage", 600);
      await click(/^EVM owner/);
      await page.getByText("0x7a3f", { exact: false }).last().click();
      await settle(900);
    },
    off: async () => {
      await opened(SET, MINE);
      await click("Manage", 600);
      await click("Turn off", 900);
    },
    "wallet-protection-off": async () => {
      await manage();
      await settle(600);
    },
    "wallet-on": async () => {
      await ready(SET, MINE);
      await manage(null);
      await settle(600);
    },
    "wallet-many": async () => {
      await ready(MANY, [...MINE, ...MORE], { more: MORE });
      await manage(null);
      await settle(600);
    },
    "no-access": noAccess,
    "over-chain": async () => {
      await ready(SET, MINE);
      await signPage(
        await trade(
          { labels: ["Supply 210 USDC"] },
          { ...morpho("210"), to: { app: "aave" } },
        ),
      );
    },
    "trade-refused": async () => {
      await noAccess();
      wallet.rejectNext();
      await click(/^Sign transaction/, 900);
    },
    "trade-signed": async () => {
      await noAccess();
      await click(/^Sign transaction/, 1_500);
    },
    "send-owner": async () => {
      await ready(SET, MINE);
      await manage(null);
      await click("Send");
      await page.getByText("Base", { exact: true }).last().click();
      await page
        .getByRole("checkbox", { name: "Send USDC" })
        .check({ force: true });
      await page
        .getByRole("button", { name: "Max", exact: true })
        .first()
        .click();
      await click("Next");
      await click("Continue", 1_200);
    },
  };
}
