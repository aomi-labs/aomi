// The agent wallet screens of `pnpm run screens:rules`: making one, the list,
// its settings, Receive and Send.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const { Pool } = createRequire(
  new URL("../packages/account/package.json", import.meta.url),
)("pg");
const FIRST = "6f1c2b8e-0000-4000-8000-000000000900";
const SECOND = "6f1c2b8e-0000-4000-8000-000000000901";
const NEVER = 86_400_000;
const EVM = {
  family: "evm",
  address: "0x7a3f5e1d2c4b6a8901234567890abcdef012c41e",
  wallet_id: "w_900",
};
const SVM = {
  family: "svm",
  address: "3vYpTzQ8mJkN2rLw5sXhBfGd7cVaRe9uKxPqWyZt4nPE",
  wallet_id: "w_899",
};
const asset = (token, symbol, decimals, amount, usd) => ({
  token,
  symbol,
  decimals,
  amount,
  usd,
});
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const network = (chain_id, name, usd_total = null, assets = []) => ({
  chain_id,
  name,
  usd_total,
  assets,
  error: false,
});
const BALANCES = {
  networks: [
    network(8453, "Base", "412.18", [
      asset(USDC, "USDC", 6, "312.4", "312.40"),
      asset("native", "ETH", 18, "0.0312", "99.78"),
    ]),
    network(1, "Ethereum", "40.00", [asset(USDC, "USDC", 6, "40", "40.00")]),
    network(42161, "Arbitrum"),
    network(10, "Optimism"),
    network(999, "HyperEVM"),
    network("solana", "Solana", "21.50", [
      asset("native", "SOL", 9, "0.12", "21.50"),
    ]),
  ],
};
const connection = (key, kind, name, more) => ({
  key,
  kind,
  name,
  detail: null,
  telegram: null,
  agent: null,
  ask_only: false,
  wallets: [],
  last_used_at: null,
  connected_at: null,
  removable: true,
  ...more,
});
const CONNECTIONS = [
  connection("telegram:42", "telegram", "Telegram", {
    telegram: { user: "@trader", bot: "Aomi" },
  }),
  connection("cli", "cli", "Aomi CLI", { detail: "Aomi CLI" }),
];

/**
 * The account graph's rows for `wallets`, as the backend writes them: a key
 * for each address, which signs and is never shown.
 */
async function writeWallets(databaseUrl, owner, wallets) {
  const pool = new Pool({ connectionString: databaseUrl });
  const digest = (text) => createHash("sha256").update(text).digest();
  try {
    for (const table of ["operating_accounts", "agent_wallet_keys"])
      await pool.query(`delete from ${table} where user_id = $1`, [owner]);
    await pool.query(
      "delete from public_keys where user_id = $1 and provider_managed",
      [owner],
    );
    await pool.query("delete from agent_wallets where user_id = $1", [owner]);
    for (const { id, name, archived_at, addresses } of wallets) {
      await pool.query(
        `insert into agent_wallets (id, user_id, name, subject, provider,
           provider_instance, archived_at, created_at, updated_at)
         values ($1::uuid, $2, $3, $1::uuid::text, 'privy', 'screens', $4, 1, 1)`,
        [id, owner, name, archived_at],
      );
      for (const { family, address, wallet_id } of addresses) {
        const key = wallet_id.slice(2);
        const signer = `key-${key}-never-shown`;
        await pool.query(
          `insert into public_keys (id, chain_type, address, user_id,
             provider_managed, created_at, updated_at)
           values ($1, $2, $3, $4, true, 1, 1)`,
          [key, family, signer, owner],
        );
        await pool.query(
          `insert into agent_wallet_keys (agent_wallet_id, chain_type, user_id,
             public_key_id, resource_id, created_at, updated_at)
           values ($1, $2, $3, $4, 'screens', 1, 1)`,
          [id, family, owner, key],
        );
        const evm = family === "evm";
        await pool.query(
          `insert into operating_accounts (user_id, agent_wallet_id,
             owner_public_key_id, chain_family, chain_ref, operating_address,
             kind, status, first_owner, salt, creation_code, swig_id)
           values ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11)`,
          [
            owner,
            id,
            key,
            family,
            evm ? "8453" : "solana:mainnet",
            evm ? address.toLowerCase() : address,
            evm ? "hybrid_delegator" : "swig",
            evm ? signer : null,
            evm ? digest(id) : null,
            evm ? "" : null,
            evm ? null : digest(id),
          ],
        );
      }
    }
  } finally {
    await pool.end();
  }
}

export function walletScreens({
  page,
  portal,
  owner,
  post,
  settle,
  databaseUrl,
}) {
  const now = Math.floor(Date.now() / 1000);
  const trading = {
    id: FIRST,
    last_used_at: now - 240,
    addresses: [EVM, SVM],
  };
  const button = (name) => page.getByRole("button", { name }).last();
  /** Sets up the backend's wallets, and the same ones in the account graph. */
  const store = async (seed) => {
    const { wallets } = await post("/__wallets", { owner, ...seed });
    await writeWallets(databaseUrl, owner, wallets);
  };
  /** Settings › Account with `wallets`, the first one Trading. */
  const account = async (seed = {}) => {
    await page.route("**/v1/account/connections", (route) =>
      route.fulfill({ json: { connections: CONNECTIONS } }),
    );
    // Null: as they are.
    if (seed) await store({ wallets: [trading], balances: BALANCES, ...seed });
    await page.goto(`${portal}/?settings=account`);
    await page.getByText("Agent wallets", { exact: true }).waitFor();
    await button(/^Manage Trading/).waitFor();
    await settle(700);
    // On a phone the page starts at the account, above the wallets.
    await button(/^Manage Trading/).scrollIntoViewIfNeeded();
  };
  const manage = async (seed, name = "Trading") => {
    await account(seed);
    await button(new RegExp(`^Manage ${name}`)).click();
    await page.getByText("Who can use it").waitFor();
    await settle(600);
  };
  const receive = async (seed, family, name) => {
    await manage(seed, name);
    await button(/^Receive/).click();
    if (family) await page.getByRole("radio", { name: family }).click();
    await settle();
  };
  const create = async (seed) => {
    await account(seed);
    await button("Add a wallet").click();
    await button(/^New agent wallet/).click();
    await page.getByRole("heading", { name: "New agent wallet" }).waitFor();
    await settle(600);
  };
  const send = async (name) => {
    await manage();
    await button("Send").click();
    await page.getByText("Base", { exact: true }).last().waitFor();
    await settle();
    if (!name) return;
    await page.getByText(name, { exact: true }).last().click();
    await page
      .getByRole("checkbox", { name: "Send USDC" })
      .check({ force: true });
    await page
      .getByRole("button", { name: "Max", exact: true })
      .first()
      .click();
    await settle();
  };
  const fresh = {
    id: SECOND,
    name: "Payroll",
    addresses: [
      {
        ...EVM,
        address: `0x3dA7${"1".repeat(32)}9A02`,
        wallet_id: "w_902",
      },
    ],
    pending: ["svm"],
  };
  const screens = {
    wallets: () => account(),
    "wallets-making": () =>
      account({ wallets: [trading, fresh], makingMs: NEVER }),
    "wallets-stopped": () =>
      account({ wallets: [trading, fresh], stopped: ["svm"] }),
    new: () => create(),
    "new-stopped": () => create({ stopped: ["svm"] }),
    "new-limit": async () => {
      await create({ madeToday: 5 });
      await button("Create wallet").click();
      await page.getByText(/5 agent wallets a day/).waitFor();
      await settle();
    },
    "new-made": async () => {
      await create({ makingMs: NEVER });
      await button("Create wallet").click();
      await button(/^Manage Agent wallet/).waitFor();
      await store();
      await page.getByText("Being made…").waitFor();
      await page.waitForResponse("**/v1/account");
      await settle(600);
    },
    wallet: () => manage(),
    "wallet-paused": async () => {
      await manage();
      await page.getByRole("switch", { name: "Pause Trading" }).click();
      await page.getByText("Paused. Nothing signs.").waitFor();
      await settle(600);
    },
    "wallet-archived": async () => {
      await account({
        wallets: [
          {
            ...fresh,
            name: "Old desk",
            archived_at: now - 9e4,
            pending: undefined,
          },
          trading,
        ],
      });
      await button(/^Archived/).click();
      await settle();
      await button(/^Manage Old desk/).click();
      await button("Restore").waitFor();
      await settle(600);
    },
    "wallet-archive": async () => {
      await manage();
      await button("Archive").click();
      await page.getByText(/still holds funds/).waitFor();
      await settle();
    },
    "receive-evm": () => receive(),
    "receive-svm": () => receive(undefined, "SVM"),
    "receive-making": () =>
      receive({ wallets: [trading, fresh], makingMs: NEVER }, "SVM", "Payroll"),
    "receive-stopped": () => receive({ stopped: ["svm"] }, "SVM"),
    "send-networks": () => send(),
    "send-assets": () => send("Base"),
    "send-no-gas": () => send("Ethereum"),
    "send-to": async () => {
      await send("Base");
      await button("Next").click();
      await settle();
    },
    "send-done": async () => {
      await send("Base");
      await button("Next").click();
      await button("Sign transaction").click();
      await page.getByRole("heading", { name: "Confirmed" }).waitFor();
      await settle(600);
    },
  };
  return { screens, store, trading, balances: BALANCES, manage };
}
