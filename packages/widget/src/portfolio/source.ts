import type { AomiClient, PortfolioUpdate } from "@aomi-labs/client";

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

/** Read stored data first. A refresh can return as soon as known balances
 * and positions are useful. Poll stored revisions while discovery runs. */
export function apiLoader(client: AomiClient): PortfolioLoader {
  return (wallets, { stored, signal, confirmed, revision }) =>
    stored && revision
      ? client.pollPortfolio(wallets, revision, { signal })
      : client.getPortfolio({ wallets, stored, confirmed }, { signal });
}
