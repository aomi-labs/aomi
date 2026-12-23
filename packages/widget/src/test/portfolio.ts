import type { PortfolioResponse, PortfolioWallet } from "@aomi-labs/client";
import type { PortfolioWalletInfo } from "@aomi-labs/client/trace";

export const FIXTURE_WALLETS: PortfolioWalletInfo[] = [
  {
    id: "fixture:metamask",
    walletIds: ["w_1"],
    name: "MetaMask",
    brand: "MetaMask",
    addresses: ["0x1111111111111111111111111111111111111111"],
  },
  {
    id: "fixture:safe",
    walletIds: ["w_2"],
    name: "Safe",
    addresses: ["0x2222222222222222222222222222222222222222"],
  },
  {
    id: "fixture:trading",
    walletIds: ["w_3", "w_4"],
    name: "Trading wallet",
    brand: "Agent wallet",
    agent: true,
    addresses: [
      "0x3333333333333333333333333333333333333333",
      "GgBaCs3NCBuZN12kCJgAW63ydqohFkHEdfdEXBPzLHq",
    ],
  },
];

/** Moves every timestamp so the newest read is `age` seconds old. */
export function shiftTimes(
  response: PortfolioResponse,
  newest: number,
): PortfolioResponse {
  const latest = Math.max(...response.wallets.map((w) => w.updated_at));
  const delta = newest - latest;
  const text = JSON.stringify(response, (key, value) =>
    (key === "updated_at" || key === "observed_at") && typeof value === "number"
      ? value + delta
      : value,
  );
  return JSON.parse(text) as PortfolioResponse;
}

export function emptyFixtureWallet(wallet: PortfolioWallet): PortfolioWallet {
  return {
    ...wallet,
    chains: wallet.chains.map((chain) => ({
      ...chain,
      unverified_count: 0,
      suspected_spam_count: 0,
      hidden_count: 0,
    })),
    tokens: { valued: [], unverified: [], suspected_spam: [] },
    packages: [],
    total_usd: 0,
    unpriced: 0,
    unpriced_debt: 0,
  };
}
