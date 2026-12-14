import type {
  AomiClient,
  PortfolioResponse,
  PortfolioUpdate,
  PortfolioWallet,
} from "@aomi-labs/client";
import { addressKey, type PortfolioWalletInfo } from "./model";

/** Fixture mode serves the demo and supports offline UI tests. */
export type PortfolioSource = "api" | "fixture";

export type PortfolioRead = {
  /** Answer from what is stored only: fast, may be older. */
  stored?: boolean;
  confirmed?: boolean;
  revision?: string;
  signal?: AbortSignal;
};

export type PortfolioLoader = (
  addresses: readonly string[],
  read: PortfolioRead,
) => Promise<PortfolioUpdate>;

/** The API allows ten wallets per read. */
export const MAX_WALLETS = 10;

/** Read stored data first. A refresh can return as soon as known balances
 * and positions are useful. Poll stored revisions while discovery runs. */
export function apiLoader(client: AomiClient): PortfolioLoader {
  return (addresses, { stored, signal, confirmed, revision }) => {
    const wallets = addresses.slice(0, MAX_WALLETS);
    return stored && revision
      ? client.pollPortfolio(wallets, revision, { signal })
      : client.getPortfolio({ wallets, stored, confirmed }, { signal });
  };
}

/**
 * The demo user's wallets as the account would name them. Not API fields:
 * they stand in for the signed-in account's wallet list in fixture mode.
 */
export const FIXTURE_WALLETS: PortfolioWalletInfo[] = [
  {
    id: "fixture:metamask",
    name: "MetaMask",
    brand: "MetaMask",
    addresses: ["0xed08d43dc4b5939a6b431a32911972601e6857e4"],
  },
  {
    id: "fixture:safe",
    name: "Safe",
    addresses: ["0x2302f5350b056bacc96128297c599f294546017e"],
  },
  {
    id: "fixture:trading",
    name: "Trading wallet",
    brand: "Agent wallet",
    agent: true,
    addresses: [
      "0x77e1505d52d3e3e33eaeff004eb22a97b51114a4",
      "53sn1RqNpVa9UtGvkBhsRqNJZSvBKnwDiLWzMS8ES3vh",
    ],
  },
].map((wallet) => ({ ...wallet, controlled: wallet.addresses }));

/** Fixture states for screenshots and hand tests: `?portfolioFixture=`. */
type FixtureState = "ready" | "loading" | "failed" | "empty" | "reading";

function fixtureState(): FixtureState {
  if (typeof window === "undefined") return "ready";
  const value = new URLSearchParams(window.location.search).get(
    "portfolioFixture",
  );
  return value === "loading" ||
    value === "failed" ||
    value === "empty" ||
    value === "reading"
    ? value
    : "ready";
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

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

/** A stored demo is two minutes old. A fresh read advances it to now. */
export const fixtureLoader: PortfolioLoader = async (
  addresses,
  { stored, signal },
) => {
  const state = fixtureState();
  await wait(stored ? 350 : 900, signal);
  if (state === "loading") return new Promise(() => {});
  if (state === "failed") throw new Error("HTTP 502: portfolio_unavailable");
  const { default: fixture } = await import("./fixture.json");
  const asked = new Set(addresses.map(addressKey));
  const now = Math.floor(Date.now() / 1000);
  const response = shiftTimes(
    fixture as PortfolioResponse,
    stored ? now - 120 : now,
  );
  const wallets = response.wallets.filter((wallet) =>
    asked.has(addressKey(wallet.wallet)),
  );
  if (state === "empty") return { wallets: wallets.map(emptyFixtureWallet) };
  if (state === "reading")
    return {
      wallets: wallets.map((wallet) => {
        if (wallet.chains.some((chain) => chain.chain === "eip155:1"))
          return wallet;
        const empty = emptyFixtureWallet(wallet);
        return {
          ...empty,
          chains: empty.chains.map((chain) => ({
            ...chain,
            coverage: "unread" as const,
            stage: "known" as const,
          })),
        };
      }),
    };
  return { wallets };
};
