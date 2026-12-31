import type {
  AomiRuleCatalog,
  AomiRuleChange,
  AomiRuleEntry,
  AomiRuleLimit,
  AomiRules,
  AomiWalletRules,
} from "@aomi-labs/client";

export const BASE = "eip155:8453";
export const ARBITRUM = "eip155:42161";
export const FRIEND = "0x4e27000000000000000000000000000000000001";

export const limit = (
  id: string,
  extra: Partial<AomiRuleLimit> = {},
): AomiRuleLimit => ({
  id,
  action: "spend",
  token: "usdc",
  amount: "100",
  per: "week",
  since: 0,
  ...extra,
});
export const entry = (
  who: string,
  extra: Partial<AomiRuleEntry> = {},
): AomiRuleEntry => ({
  who,
  chains: [BASE],
  access: "run",
  limits: [],
  ...extra,
});

/** What the server answers for these rules. `used` is by limit id. */
export function rulesOf(
  rules: Partial<AomiWalletRules> = {},
  used: Record<string, string> = {},
  extra: Partial<AomiRules> = {},
): AomiRules {
  const held: AomiWalletRules = {
    everywhere: [],
    apps: [],
    addresses: [],
    other_apps: "run",
    ...rules,
  };
  const access = (value: "run" | "ask") => ({
    value,
    text: value === "run" ? "Runs without asking" : "Asks you first",
    on_chain: [],
    waiting: [],
    you_sign: [],
  });
  const cover = ({ id, action, amount, token, per }: AomiRuleLimit) => ({
    id,
    text: `${action === "send" ? "Send" : "Spend"} ${amount} ${token.toUpperCase()} a ${per}`,
    used: used[id] ?? "0",
    left: String(Math.max(0, Number(amount) - Number(used[id] ?? 0))),
    on_chain: [],
    waiting: [],
  });
  const row = ({ chains, access: value, limits }: AomiRuleEntry) => ({
    chains,
    access: access(value),
    limits: limits.map(cover),
  });
  return {
    wallet: { id: "w-1", name: "Trading", standing: "active" },
    revision: 7,
    rules: held,
    coverage: {
      everywhere: held.everywhere.map(cover),
      apps: held.apps.map((app) => ({
        app: app.who,
        name: app.who[0]!.toUpperCase() + app.who.slice(1),
        ...row(app),
      })),
      addresses: held.addresses.map((address) => ({
        address: address.who,
        ...(address.name ? { name: address.name } : {}),
        ...row(address),
      })),
      other_apps: access(held.other_apps),
      unread: [],
    },
    waiting: null,
    read_at: {},
    ...extra,
  };
}

export const changeOf = (
  extra: Partial<AomiRuleChange> = {},
): AomiRuleChange => ({
  id: "ch-1",
  wallet: { id: "w-1", name: "Trading" },
  state: "waiting",
  by: { kind: "agent", name: "Claude" },
  note: null,
  base: 7,
  made_at: Math.floor(Date.now() / 1000) - 600,
  expires_at: Math.floor(Date.now() / 1000) + 23 * 3600 + 600,
  decided_at: null,
  lines: [
    {
      text: "Aave limit on Base: 100 to 150 USDC a week",
      looser: true,
      title: "Aave limit",
      place: "Base",
      from: "100",
      to: "150 USDC a week",
      mark: { app: "aave" },
    },
  ],
  sign: [],
  ...extra,
});

const app = (id: string, extra: Partial<AomiRuleCatalog["apps"][number]>) => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  icon: null,
  chains: [BASE, ARBITRUM],
  actions: ["spend" as const],
  markets: [],
  protectable: [],
  ...extra,
});
export const CATALOG: AomiRuleCatalog = {
  apps: [
    app("aave", {
      actions: ["spend", "take_out", "borrow"],
      markets: [{ id: "core", name: "Core", chains: [BASE] }],
    }),
    app("uniswap", {}),
  ],
  tokens: [
    { id: "usdc", symbol: "USDC", name: "USD Coin" },
    { id: "eth", symbol: "ETH", name: "Ether" },
  ].map((token) => ({ ...token, icon: null, chains: [BASE, ARBITRUM] })),
  chains: [
    { id: BASE, name: "Base", protectable: true },
    { id: ARBITRUM, name: "Arbitrum", protectable: true },
  ],
};
