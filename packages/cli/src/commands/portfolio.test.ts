// @vitest-environment node
import {
  AomiWalletError,
  type Aomi,
  type AomiAccountWallet,
  type PortfolioWallet,
} from "@aomi-labs/client";
import { beforeEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ aomi: undefined as unknown }));
vi.mock("../context", async (original) => ({
  ...(await original<typeof import("../context")>()),
  connect: async () => fake.aomi,
}));

import { main } from "../app";

const address = "0x" + "1".repeat(40);
const accounts = [
  { id: "w_1", address, label: "Trader", kind: "agent" },
] as AomiAccountWallet[];
const hyperliquid = {
  package: "aomi/hyperliquid",
  name: "Hyperliquid",
  network: "mainnet",
};
const read = {
  wallet: address,
  total_usd: 1512.5,
  updated_at: Math.floor(Date.now() / 1000) - 600,
  unpriced: 1,
  chains: [{ chain: "eip155:1", coverage: "failed" }],
  tokens: {
    valued: [
      {
        symbol: "USDC",
        address: "0x2",
        chain: "eip155:8453",
        raw: "12500000",
        decimals: 6,
        usd: 12.5,
      },
    ],
  },
  packages: [
    {
      package: "aomi/fluid",
      name: "Fluid",
      positions: [{ name: "Fluid USDC", chain: "eip155:8453", usd: 500 }],
    },
    {
      package: "aomi/hyperliquid",
      name: null,
      positions: [{ name: "BTC long", location: hyperliquid, usd: null }],
    },
  ],
  services: [
    {
      location: hyperliquid,
      coverage: "full",
      accounts: [
        {
          label: "Perps",
          usd: 1000,
          equity_usd: "1000",
          holdings: [{ symbol: "USDC", amount: "950.25" }],
        },
      ],
    },
    {
      location: { ...hyperliquid, network: "testnet" },
      coverage: "full",
      accounts: [{ label: null, usd: null, equity_usd: "7", holdings: [] }],
    },
  ],
} as unknown as PortfolioWallet;

const get = vi.fn(async () => ({ wallets: [read] }));
const refresh = vi.fn(async function* () {
  yield { wallets: [{ ...read, total_usd: 1 }] };
  yield { wallets: [read] };
});
const agent = {
  id: "uuid-1",
  name: "Trader",
  addresses: [{ family: "evm", wallet_id: "w_1", address }],
};
const createAgentWallet = vi.fn(async () => agent);
const updateAgentWallet = vi.fn(async () => agent);

beforeEach(() => {
  vi.clearAllMocks();
  fake.aomi = {
    auth: { mode: "oauth" },
    portfolio: { get, refresh },
    account: {
      wallets: {
        list: async () => accounts,
        agentWallets: async () => ({ wallets: [agent] }),
        createAgentWallet,
        updateAgentWallet,
      },
    },
  } as unknown as Aomi;
});

async function cli(...argv: string[]) {
  let stdout = "";
  let stderr = "";
  const spies = [
    vi
      .spyOn(process.stdout, "write")
      .mockImplementation((chunk) => ((stdout += String(chunk)), true)),
    vi
      .spyOn(process.stderr, "write")
      .mockImplementation((chunk) => ((stderr += String(chunk)), true)),
  ];
  const code = await main(argv);
  spies.forEach((spy) => spy.mockRestore());
  return { code, stdout, stderr };
}

it("prints everything the total is made of, exchange balances included", async () => {
  const { stdout } = await cli("portfolio");
  expect(stdout.trimEnd().split("\n")).toEqual([
    "Trader (0x1111…1111)  $1,512.50 · updated 10 min ago",
    "  Tokens",
    "    USDC · Base  12.5  $12.50",
    "  Fluid",
    "    Fluid USDC · Base  $500.00",
    "  Hyperliquid",
    "    BTC long · Hyperliquid  in its account",
    "  Hyperliquid",
    "    Perps  $1,000.00",
    "      USDC  950.3",
    "  Hyperliquid (testnet, not in the total)",
    "    Account  $7.00",
    "  1 unpriced, not counted",
    "  Could not read Ethereum",
  ]);
  expect(get).toHaveBeenCalledWith({ wallets: [address], stored: true });
});

it("reads the chains with --refresh and prints the last snapshot", async () => {
  const { stdout } = await cli("portfolio", "--refresh", "--wallet", "w_1");
  expect(stdout).toContain("$1,512.50");
  expect(stdout).not.toContain("$1.00");
  expect(refresh).toHaveBeenCalledWith([address]);
  expect(get).not.toHaveBeenCalled();
});

it("refuses a wallet id the account doesn't have", async () => {
  expect((await cli("portfolio", "--wallet", "w_9")).code).toBe(2);
});

it("creates, renames and archives an agent wallet", async () => {
  await cli("wallets", "create", "Trader", "--family", "svm");
  expect(createAgentWallet).toHaveBeenCalledWith({
    name: "Trader",
    families: ["svm"],
  });
  await cli("wallets", "rename", "w_1", "Desk");
  expect(updateAgentWallet).toHaveBeenLastCalledWith("uuid-1", {
    name: "Desk",
  });
  expect((await cli("wallets", "archive", "w_1")).code).toBe(2);
  expect(updateAgentWallet).toHaveBeenCalledTimes(1);
  await cli("wallets", "archive", "w_1", "--yes");
  expect(updateAgentWallet).toHaveBeenLastCalledWith("uuid-1", {
    archived: true,
  });
});

it("explains why a wallet can't change", async () => {
  updateAgentWallet.mockRejectedValueOnce(
    new AomiWalletError(409, "agent_wallet_busy", "agent_wallet_busy"),
  );
  const busy = await cli("wallets", "archive", "w_1", "--yes");
  expect(busy.code).toBe(1);
  expect(busy.stderr).toContain("still open");
  createAgentWallet.mockRejectedValueOnce(
    new AomiWalletError(403, "scope_denied", "scope_denied"),
  );
  const denied = await cli("wallets", "create", "X");
  expect(denied.code).toBe(3);
  expect(denied.stderr).toContain("aomi login");
});

it("says a wallet was not read yet instead of showing zero", async () => {
  const unread = { ...read, updated_at: 0, total_usd: 0 };
  get.mockResolvedValueOnce({ wallets: [unread] });
  const { stdout } = await cli("portfolio");
  expect(stdout).toContain("not read yet");
  expect(stdout).not.toContain("$0.00");
});
