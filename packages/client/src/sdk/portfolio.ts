import { accountRequest, type RequestResponse } from "../account/graph";
import { sleep } from "../internal/sleep";
import type {
  FreshPortfolioPosition,
  PortfolioDetails,
  PortfolioDetailsQuery,
  PortfolioInventory,
  PortfolioInventoryQuery,
  PortfolioPosition,
  PortfolioQuery,
  PortfolioResponse,
  PortfolioTokenChoice,
  PortfolioUpdate,
  PriceHistoryQuery,
  PriceHistoryResponse,
  WalletHistory,
  WalletHistoryQuery,
  WalletTransaction,
  WalletTransactionQuery,
} from "../portfolio";
import type { AomiRequestOptions } from "../types";

type Opts = { signal?: AbortSignal };

/** The portfolio API reads at most this many wallets per request. */
const WALLETS_PER_REQUEST = 10;
/** While a fresh read lands in stages, what is stored is re-read this often. */
const STAGE_POLL_MS = 1_500;
/** How long a finished read counts as fresh. */
const FRESH_MS = 5 * 60_000;

function walletBatches(wallets: readonly string[]): string[][] {
  const batches: string[][] = [];
  for (let i = 0; i < wallets.length; i += WALLETS_PER_REQUEST)
    batches.push(wallets.slice(i, i + WALLETS_PER_REQUEST));
  return batches;
}

/** The joined revision keeps batch order, for `poll` to split. */
const joinPortfolios = (
  pages: readonly PortfolioResponse[],
): PortfolioResponse => ({
  wallets: pages.flatMap((page) => page.wallets),
  revision: pages.map((page) => page.revision).join(","),
});

/** Pages of several batches as one. A batch that still has older rows bounds
 * the page: below its edge another batch's rows may be missing neighbours, and
 * they come again on the next page. */
const joinHistories = (pages: readonly WalletHistory[]): WalletHistory => {
  const edges = pages.flatMap((page) => page.next_until ?? []);
  const edge = edges.length ? Math.max(...edges) : undefined;
  const searched = pages.flatMap((page) => page.searched_to ?? []);
  return {
    transactions: pages
      .flatMap((page) => page.transactions)
      .filter((tx) => edge === undefined || tx.time == null || tx.time >= edge)
      .sort((a, b) => (b.time ?? 0) - (a.time ?? 0)),
    ...(edge === undefined ? {} : { next_until: edge }),
    ...(searched.length ? { searched_to: Math.max(...searched) } : {}),
    hidden_spam: pages.reduce((sum, page) => sum + page.hidden_spam, 0),
    chains: [...new Set(pages.flatMap((page) => page.chains))],
    failed: pages.flatMap((page) => page.failed ?? []),
  };
};

/** Whether no chain still has a fresh read running. */
export const portfolioSettled = (response: PortfolioResponse) =>
  response.wallets.every((wallet) =>
    wallet.chains.every((chain) => !chain.stage || chain.stage === "done"),
  );

/** Whether every chain of every wallet answered within five minutes. One that
 * answered in part counts: reading it again at once finds the same gap. One
 * still in stages does not: its read may have been cut off. */
export const portfolioFresh = (response: PortfolioResponse) =>
  response.wallets.length > 0 &&
  portfolioSettled(response) &&
  response.wallets.every((wallet) =>
    wallet.chains.every(
      (chain) =>
        (chain.coverage === "full" || chain.coverage === "partial") &&
        Date.now() - chain.updated_at * 1000 < FRESH_MS,
    ),
  );

/** `aomi.portfolio`: tokens, positions and prices, by wallet id or address.
 * A public address needs no login. */
export class AomiPortfolio {
  constructor(private readonly transport: RequestResponse) {}

  /** Each wallet's tokens and positions, stored first. */
  async get(
    query: PortfolioQuery,
    options: Opts = {},
  ): Promise<PortfolioResponse> {
    const read = (wallets: readonly string[]) =>
      this.read<PortfolioResponse>("/v1/portfolio", options, {
        wallets: wallets.join(","),
        ...(query.full ? { full: "1" } : {}),
        ...(query.stored ? { stored: "1" } : {}),
        ...(query.confirmed ? { confirmed: "1" } : {}),
      });
    const batches = walletBatches(query.wallets);
    if (query.stored || batches.length === 1)
      return joinPortfolios(await Promise.all(batches.map(read)));

    // Refresh one batch at a time to bound provider load. A failed batch
    // still lets the later ones refresh before the read rejects.
    const failures: unknown[] = [];
    for (const wallets of batches) {
      options.signal?.throwIfAborted();
      await read(wallets).catch((error) => failures.push(error));
    }
    if (failures.length) throw failures[0];
    // Discovery kept going behind the first batches, so answer from storage.
    return this.get({ wallets: query.wallets, stored: true }, options);
  }

  /** Check stored balances, quotes and scan progress without starting a refresh. */
  async poll(
    wallets: readonly string[],
    revision: string,
    options: Opts = {},
  ): Promise<PortfolioUpdate> {
    const revisions = revision.split(",");
    const batches = walletBatches(wallets);
    const updates = await Promise.all(
      batches.map((wallets, i) =>
        this.read<PortfolioUpdate>("/v1/portfolio", options, {
          wallets: wallets.join(","),
          stored: "1",
          revision: revisions[i],
        }),
      ),
    );
    // A revision of more or fewer batches describes another set of wallets.
    if (
      revisions.length === batches.length &&
      updates.every((update) => "unchanged" in update)
    )
      return { unchanged: true, revision };
    // One changed batch needs the others' wallets to make a whole snapshot.
    return joinPortfolios(
      await Promise.all(
        updates.map((update, i) =>
          "unchanged" in update
            ? this.get({ wallets: batches[i]!, stored: true }, options)
            : update,
        ),
      ),
    );
  }

  /**
   * A fresh read followed to its end. Yields what is stored as it changes while
   * the read runs, then its answer, then each stage until every chain is done
   * or `signal` aborts: the last snapshot is the result. `confirmed` requires a
   * read started after a confirmed transaction. Throws when the fresh read
   * fails, or after 4 failed polls in a row.
   */
  async *refresh(
    wallets: readonly string[],
    { signal, confirmed }: Opts & { confirmed?: boolean } = {},
  ): AsyncGenerator<PortfolioResponse> {
    if (signal?.aborted) return;
    const stop = new AbortController();
    const ended = AbortSignal.any([stop.signal, ...(signal ? [signal] : [])]);
    let current: PortfolioResponse | undefined;
    let failures = 0;
    const poll = async (signal: AbortSignal) => {
      await sleep(STAGE_POLL_MS, signal);
      if (signal.aborted) return;
      try {
        const next = current?.revision
          ? await this.poll(wallets, current.revision, { signal })
          : await this.get({ wallets, stored: true }, { signal });
        failures = 0;
        if (!("unchanged" in next)) return { next, fresh: false };
      } catch (error) {
        if (!signal.aborted && ++failures >= 4) throw error;
      }
    };
    try {
      let fresh: Promise<{ next: PortfolioResponse; fresh: boolean }> | null =
        this.get({ wallets, confirmed }, { signal: ended }).then((next) => ({
          next,
          fresh: true,
        }));
      while (!ended.aborted) {
        // A stored read that began before the fresh answer cannot replace it.
        const stored = new AbortController();
        const answer = await Promise.race([
          ...(fresh ? [fresh] : []),
          poll(AbortSignal.any([ended, stored.signal])),
        ]).finally(() => stored.abort());
        if (!answer) continue;
        if (answer.fresh) fresh = null;
        current = answer.next;
        yield current;
        if (!fresh && portfolioSettled(current)) return;
      }
    } catch (error) {
      if (!ended.aborted) throw error;
    } finally {
      stop.abort();
    }
  }

  /** Search the stored token inventory before pagination. */
  async tokens(
    query: PortfolioInventoryQuery,
    options: Opts = {},
  ): Promise<PortfolioInventory> {
    // One page runs across the batches: each skips the rows counted before it
    // and fills what is left.
    const inventory: PortfolioInventory = { rows: [], total: 0 };
    for (const wallets of walletBatches(query.wallets)) {
      const left = Math.min(query.limit, 100) - inventory.rows.length;
      const page = await this.read<PortfolioInventory>(
        "/v1/portfolio/tokens",
        options,
        {
          ...query,
          wallets: wallets.join(","),
          offset: Math.max(0, query.offset - inventory.total),
          // A full page still needs the later totals. The API takes 1 to 100.
          limit: Math.max(1, left),
        },
      );
      inventory.rows.push(...page.rows.slice(0, left));
      inventory.total += page.total;
    }
    return inventory;
  }

  /** Set or clear (`null`) this account's display choice for one token. */
  async chooseToken(
    chain: string,
    address: string,
    choice: PortfolioTokenChoice,
  ): Promise<void> {
    await accountRequest(this.transport, "/v1/portfolio/token-choice", {
      method: "POST",
      body: JSON.stringify({ chain, address, choice }),
    });
  }

  /** One stored position by key, valued now. */
  async position(key: string, options: Opts = {}): Promise<PortfolioPosition> {
    const { position } = await this.read<{ position: PortfolioPosition }>(
      "/v1/portfolio/position",
      options,
      { key },
    );
    return position;
  }

  /** One position read again on chain, with what its wallet can spend. */
  async freshPosition(
    key: string,
    options: Opts = {},
  ): Promise<FreshPortfolioPosition> {
    const { fresh } = await this.read<{ fresh: FreshPortfolioPosition }>(
      "/v1/portfolio/position",
      options,
      { key, fresh: "1" },
    );
    return fresh;
  }

  /** What one position earned over `span` and who runs it. */
  async positionDetails(
    { key, span }: PortfolioDetailsQuery,
    options: Opts = {},
  ): Promise<PortfolioDetails> {
    const { details } = await this.read<{ details: PortfolioDetails }>(
      "/v1/portfolio/position/details",
      options,
      { key, span },
    );
    return details;
  }

  /** What these wallets did, newest first. Each transaction is complete:
   * opening one needs no further read. */
  async transactions(
    { wallets, aomi, fresh, ...query }: WalletHistoryQuery,
    options: Opts = {},
  ): Promise<WalletHistory> {
    const pages = await Promise.all(
      walletBatches(wallets).map((batch) =>
        this.read<WalletHistory>("/v1/portfolio/transactions", options, {
          ...query,
          wallets: batch.join(","),
          ...(aomi ? { aomi: "1" } : {}),
          ...(fresh ? { fresh: "1" } : {}),
        }),
      ),
    );
    return pages.length === 1 ? pages[0]! : joinHistories(pages);
  }

  /** One transaction by hash or signature; 404 while its network does not
   * have it. */
  transaction(
    query: WalletTransactionQuery,
    options: Opts = {},
  ): Promise<WalletTransaction> {
    return this.read("/v1/portfolio/transaction", options, query);
  }

  /** One asset's USD price over `span`; 404 when the asset has no price. */
  priceHistory(
    { asset, span }: PriceHistoryQuery,
    options: Opts = {},
  ): Promise<PriceHistoryResponse> {
    return this.read("/v1/prices/history", options, { asset, span });
  }

  private read<T>(
    path: string,
    { signal }: Opts,
    query: AomiRequestOptions["query"],
  ): Promise<T> {
    return accountRequest<T>(
      (method, path, options) =>
        this.transport(method, path, { ...options, query }),
      path,
      { signal },
    );
  }
}
