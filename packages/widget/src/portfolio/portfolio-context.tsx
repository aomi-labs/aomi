"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  chainService,
  tokenChainLabel,
  type Event,
  type PortfolioDetails,
  type PortfolioResponse,
  type PortfolioInventoryQuery,
  type PortfolioInventory,
  type PortfolioTokenChoice,
  type PortfolioToken,
  type PriceHistoryResponse,
  type PriceHistorySpan,
  type WalletHistory,
  type WalletHistoryQuery,
  type WalletTransaction,
  type WalletTransactionQuery,
} from "@aomi-labs/client";
import { useAomiDisplayCache, useOptionalAomiRuntime } from "@aomi-labs/react";
import { useFrameNavigation } from "@/frame/navigation";
import { validIdentifier } from "@/thread/explorer-links";
import { traceIcon } from "@/thread/trace-icons";
import { useWidgetStorage } from "@/lib/widget-storage";
import { useAomi } from "@/account/transport";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { useAomiWalletKit } from "@/wallet/context";
import {
  savedBrand,
  walletGroups,
  walletName,
} from "@/account/account-management/wallet-model";
import {
  usePackagePickerItems,
  walletPickerItems,
} from "@/composer/capability-composer/catalog";
import {
  requestCapabilityMention,
  type PickerItem,
} from "@/composer/capability-composer/model";
import {
  heldTokenItem,
  positionPickerItem,
} from "@/composer/capability-composer/positions";
import {
  addressKey as normalizeAddress,
  type PortfolioWalletInfo,
} from "@aomi-labs/client/trace";
import {
  portfolioView,
  positionGroups,
  walletGroup,
  type PortfolioView,
  type PositionRow,
  type TokenGroup,
} from "./model";
import { usePortfolioReads, type PortfolioStatus } from "./use-portfolio-reads";

export type PortfolioContextValue = {
  /** The account's wallets, then watched
   * addresses. */
  wallets: PortfolioWalletInfo[];
  data: PortfolioResponse | null;
  status: PortfolioStatus;
  /** A fresh read is still landing (its request, or its later stages). */
  updating: boolean;
  /** The last refresh failed; what was read before still shows. */
  refreshFailed: boolean;
  /** Reads once (stored first, then fresh); later calls do nothing. */
  load: () => void;
  /** Re-reads now; `false` while the last one is under 30 s old. */
  refresh: () => boolean;
  canRefresh: boolean;
  all: PortfolioView | null;
  /** Every position and every valued token group, for the "$" picker. */
  positions: PositionRow[];
  tokens: TokenGroup[];
  packageNames: ReadonlyMap<string, string>;
  watch: (address: string) => string | null;
  unwatch: (address: string) => void;
  inventory: (
    query: PortfolioInventoryQuery,
    signal: AbortSignal,
  ) => Promise<PortfolioInventory>;
  chooseToken:
    | ((token: PortfolioToken, choice: PortfolioTokenChoice) => Promise<void>)
    | null;
  /** Open an editable draft for one holding or a group in the current filters. */
  ask: (
    selection: PositionRow[] | TokenGroup,
    text?: string,
    walletId?: string,
  ) => Promise<void>;
  /** One asset's price history (`<caip2>/<address|native>`); rejects when
   * it has none. */
  history: (
    asset: string,
    span: PriceHistorySpan,
  ) => Promise<PriceHistoryResponse>;
  /** One page of what the wallets did. */
  transactions: (
    query: WalletHistoryQuery,
    signal: AbortSignal,
  ) => Promise<WalletHistory>;
  /** One transaction, decoded; rejects while its network does not have it. */
  transaction: (query: WalletTransactionQuery) => Promise<WalletTransaction>;
  /** Opens the chat that made it, or a new one about it. */
  openChat: (tx: WalletTransaction) => Promise<void>;
  /** The slower facts of one position, by its key. */
  details: (key: string, span: PriceHistorySpan) => Promise<PortfolioDetails>;
};

/** Shares in-flight reads, limits how many are kept and rereads stale ones. */
function sharedReads<A extends (string | undefined)[], T>(
  fetch: (...args: A) => Promise<T>,
) {
  const reads = new Map<string, { read: Promise<T>; until: number }>();
  return (...args: A) => {
    const key = args.join("|");
    const cached = reads.get(key);
    if (cached && cached.until > Date.now()) return cached.read;
    reads.delete(key);
    if (reads.size >= 32) reads.delete(reads.keys().next().value!);
    const read = fetch(...args);
    const entry = { read, until: Infinity };
    reads.set(key, entry);
    read.then(
      () => {
        entry.until = Date.now() + 5 * 60_000;
      },
      () => {
        if (reads.get(key) === entry) reads.delete(key);
      },
    );
    return read;
  };
}

const PortfolioContext = createContext<PortfolioContextValue | null>(null);

export const useOptionalPortfolio = () => useContext(PortfolioContext);

export function usePortfolio(): PortfolioContextValue {
  const value = useContext(PortfolioContext);
  if (!value) throw new Error("usePortfolio needs a PortfolioProvider");
  return value;
}

/** The account's wallets as the page names them, one per wallet group. */
function accountGroups(wallets: readonly WalletRow[]): PortfolioWalletInfo[] {
  return walletGroups(wallets.filter((row) => row.linked).map(savedBrand)).map(
    ({ title, rows }) => {
      const addresses = rows.map((row) => row.address);
      return {
        id: rows[0]!.key,
        walletIds: rows.map((row) => `w_${row.linkedWalletId}`),
        name: title,
        brand: walletName(rows[0]!),
        agent: rows[0]!.kind === "agent",
        addresses,
      };
    },
  );
}

const WATCH_KEY = "portfolio:watched";
/** Watched addresses one account can save. */
const MAX_WATCHED = 10;
const isAddress = (address: unknown): address is string =>
  typeof address === "string" &&
  validIdentifier(address, "address", !address.startsWith("0x"));
const isAddressList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= MAX_WATCHED && value.every(isAddress);

/**
 * The Portfolio page's state for one frame: the last read of every wallet and the "Ask Aomi" hand-off into a new chat. The composer
 * reads the same positions for "$".
 */
// Both live events and replayed messages can carry the same receipt.
// A status transition matters. Re-reading that status does not.
function receiptKey(event?: Event) {
  if (!event) return;
  let result: unknown;
  if (event.type === "tool_complete") result = event.result;
  else if (event.type === "message" && event.tool_result) {
    try {
      result = JSON.parse(event.tool_result[1]);
    } catch {
      return;
    }
  }
  if (result && typeof result === "object" && "receipt" in result)
    result = result.receipt;
  if (
    !result ||
    typeof result !== "object" ||
    !("portfolio_changed" in result) ||
    result.portfolio_changed !== true ||
    !("request_id" in result) ||
    !("status" in result)
  )
    return;
  if (
    typeof result.request_id !== "string" ||
    typeof result.status !== "string" ||
    ["rejected", "not_dispatched"].includes(result.status)
  )
    return;
  return result.request_id + ":" + result.status;
}

export function PortfolioProvider({ children }: { children: ReactNode }) {
  const account = useAomiDisplayCache()?.scope.account;
  const widget = useWidgetStorage();
  // A host can override the thread partition. Watches still belong to the account.
  const owner = account?.kind === "user" ? account.id : null;
  const storage = useMemo(
    () => (owner ? widget.withPrincipal(owner) : null),
    [owner, widget],
  );
  // Another account starts empty. The provider wraps the chat, so it resets
  // its own state instead of remounting and losing the draft.
  const scope = (storage ?? widget).key("api");
  const aomi = useAomi();
  const runtime = useOptionalAomiRuntime();
  const frame = useAomiDisplayCache()?.client;
  const {
    wallets: kit,
    isReady,
    accountStatus,
    isSettling,
  } = useAomiWalletKit();
  const restoring =
    isReady === false || accountStatus === "loading" || isSettling;
  const accountWallets = useMemo(() => accountGroups(kit), [kit]);
  const readWatches = () => storage?.getJson(WATCH_KEY, isAddressList) ?? [];
  const [watches, setWatches] = useState(() => ({
    scope,
    watched: readWatches(),
  }));
  if (watches.scope !== scope) setWatches({ scope, watched: readWatches() });
  const { watched } = watches;
  const wallets = useMemo(() => {
    const linked = new Set(
      accountWallets.flatMap((wallet) =>
        wallet.addresses.map(normalizeAddress),
      ),
    );
    const extras = watched
      .filter((address) => !linked.has(normalizeAddress(address)))
      .map((address) => ({ id: `watch:${address}`, addresses: [address] }));
    return [...accountWallets, ...extras];
  }, [accountWallets, watched]);
  const addresses = useMemo(
    () => wallets.flatMap((wallet) => wallet.addresses),
    [wallets],
  );
  const { page, navigate } = useFrameNavigation();
  const open = page.name === "portfolio";
  // Settlements and explicit receipt lookups report the same invalidation.
  // Never infer effects from the tool's name.
  const [openedAt] = useState(() => Math.floor(Date.now() / 1000));
  const serviceReceipt = useMemo(() => {
    const events = runtime?.events ?? [];
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i];
      if (event.occurred_at < openedAt) continue;
      const key = receiptKey(event);
      if (key) return key;
    }
  }, [runtime?.events, openedAt]);
  const {
    data,
    status,
    updating,
    refreshFailed,
    canRefresh,
    refresh,
    load,
    onOpen,
    chooseToken,
    forget,
  } = usePortfolioReads({
    portfolio: aomi.portfolio,
    scope,
    addresses,
    open,
    commits: runtime?.commits,
    serviceReceipt,
  });
  const opened = useRef(onOpen);
  opened.current = onOpen;
  useEffect(() => {
    if (open) opened.current();
  }, [open, scope]);

  const packageItems = usePackagePickerItems();
  // The read's own display names win over the picker's list, which only
  // knows registry packages.
  const packageNames = useMemo(() => {
    const names = new Map(packageItems.map((item) => [item.id, item.label]));
    for (const wallet of data?.wallets ?? [])
      for (const pkg of wallet.packages)
        if (pkg.name) names.set(pkg.package, pkg.name);
    return names;
  }, [packageItems, data]);

  const all = useMemo(
    () =>
      data
        ? portfolioView(data, wallets, { wallet: "all", chain: "all" })
        : null,
    [data, wallets],
  );
  const positions = useMemo(() => all?.positions ?? [], [all]);
  const tokens = useMemo(() => all?.tokens ?? [], [all]);

  const ask = useCallback(
    async (
      selection: PositionRow[] | TokenGroup,
      text?: string,
      walletId?: string,
    ) => {
      if (!runtime) return;
      const rows = Array.isArray(selection) ? selection : selection.rows;
      const tags: PickerItem[] = [];
      if (Array.isArray(selection)) {
        for (const market of positionGroups(selection))
          tags.push(positionPickerItem(market, packageNames));
      } else {
        const held = walletGroup(selection);
        if (held) tags.push(heldTokenItem(held));
        // Only an exchange holds it: there is no token to tag, so its package
        // is asked. One that holds a share of a wallet's token stays out.
        for (const { chain } of held ? [] : selection.chains) {
          const place = chainService(chain);
          if (!place || tags.some((tag) => tag.id === place.package)) continue;
          tags.push({
            key: "package:" + place.package,
            kind: "package",
            id: place.package,
            label: place.name,
            searchText: place.name,
            Icon: traceIcon("chain:" + chain),
          });
        }
        if (!held && !text) {
          const symbol = /^[A-Za-z0-9._-]{1,24}$/.test(selection.symbol)
            ? selection.symbol + " "
            : "";
          text = `Check my ${symbol}balance on`;
        }
      }
      const tag = tags[0];
      if (!tag) return;
      // A group can have only one eligible holding. Only an explicit wallet
      // selection should add a wallet tag to the draft.
      if (
        walletId &&
        walletId !== "all" &&
        rows.every((row) => row.wallet.id === walletId)
      ) {
        const addresses = new Set(
          rows.map((row) => normalizeAddress(row.address)),
        );
        const matches = (address: string) =>
          addresses.has(normalizeAddress(address));
        const wallet = walletPickerItems(kit).find((item) =>
          item.walletAddresses?.some(matches),
        );
        if (wallet?.walletAddresses && wallet.walletIds) {
          const { walletAddresses, walletIds } = wallet;
          tags.push({
            ...wallet,
            walletAddresses: walletAddresses.filter(matches),
            walletIds: walletIds.filter((_, i) => matches(walletAddresses[i])),
          });
        }
      }
      const thread = await runtime.createThread();
      navigate({ name: "chat" });
      requestCapabilityMention(
        {
          kind: tag.kind,
          id: tag.id,
          tags,
          text,
          thread,
          replace: true,
        },
        frame,
      );
    },
    [frame, kit, navigate, packageNames, runtime],
  );

  const inventory = useCallback(
    (query: PortfolioInventoryQuery, signal: AbortSignal) =>
      aomi.portfolio.tokens(query, { signal }),
    [aomi],
  );
  const history = useMemo(
    () =>
      sharedReads((asset: string, span: PriceHistorySpan) =>
        aomi.portfolio.priceHistory({ asset, span }),
      ),
    [aomi],
  );
  const details = useMemo(
    () =>
      sharedReads((key: string, span: PriceHistorySpan) =>
        aomi.portfolio.positionDetails({ key, span }),
      ),
    [aomi],
  );
  const transactions = useCallback(
    (query: WalletHistoryQuery, signal: AbortSignal) =>
      aomi.portfolio.transactions(query, { signal }),
    [aomi],
  );
  // An account sees its own chats on it, so each account reads its own copy.
  const transaction = useMemo(() => {
    const read = sharedReads(
      async (_scope: string, chain: string, hash: string, wallet?: string) => {
        const tx = await aomi.portfolio.transaction({ chain, hash, wallet });
        // Not final yet: the next look asks again.
        if (tx.status === "pending") throw new Error("transaction_pending");
        return tx;
      },
    );
    return ({ chain, hash, wallet }: WalletTransactionQuery) =>
      read(scope, chain, hash, wallet);
  }, [aomi, scope]);
  const openChat = useCallback(
    async (tx: WalletTransaction) => {
      if (!runtime) return;
      // A deleted chat, or one not listed yet, cannot be opened: ask anew.
      if (tx.aomi && runtime.getThreadMetadata(tx.aomi.thread_id)) {
        runtime.selectThread(tx.aomi.thread_id);
        navigate({ name: "chat" });
        return;
      }
      const id = tx.chain.startsWith("solana") ? "solana:mainnet" : tx.chain;
      const label = tokenChainLabel(tx.chain);
      const [family, reference] = tx.chain.split(":");
      const tag: PickerItem = {
        key: "chain:" + id,
        kind: "chain",
        id,
        label,
        searchText: label,
        chainTarget:
          family === "eip155"
            ? { family: "evm", chainId: Number(reference) }
            : { family: "svm", networkId: "mainnet" },
        Icon: traceIcon("chain:" + tx.chain),
      };
      const thread = await runtime.createThread();
      navigate({ name: "chat" });
      requestCapabilityMention(
        {
          kind: tag.kind,
          id: tag.id,
          tags: [tag],
          text: `Explain transaction ${tx.hash} on`,
          thread,
          replace: true,
        },
        frame,
      );
    },
    [frame, navigate, runtime],
  );

  const saveWatches = useCallback(
    (next: string[]) => {
      storage?.setJson(WATCH_KEY, next);
      setWatches({ scope, watched: next });
    },
    [scope, storage],
  );
  const watch = useCallback(
    (input: string) => {
      const address = input.trim();
      if (!isAddress(address)) return "Enter an EVM or SVM address.";
      if (
        addresses.some(
          (own) => normalizeAddress(own) === normalizeAddress(address),
        )
      )
        return "This address is already here.";
      if (watched.length >= MAX_WATCHED)
        return `Remove a watched address first. The limit is ${MAX_WATCHED}.`;
      saveWatches([...watched, address]);
      return null;
    },
    [addresses, saveWatches, watched],
  );
  const unwatch = useCallback(
    (address: string) => {
      saveWatches(
        watched.filter(
          (own) => normalizeAddress(own) !== normalizeAddress(address),
        ),
      );
      forget(address);
    },
    [forget, saveWatches, watched],
  );

  const value = useMemo<PortfolioContextValue>(
    () => ({
      all,
      wallets,
      data,
      status: restoring ? "loading" : status,
      updating,
      refreshFailed,
      load,
      refresh,
      canRefresh,
      positions,
      tokens,
      packageNames,
      watch,
      unwatch,
      inventory,
      chooseToken: storage ? chooseToken : null,
      ask,
      history,
      transactions,
      transaction,
      openChat,
      details,
    }),
    [
      ask,
      history,
      transactions,
      transaction,
      openChat,
      details,
      canRefresh,
      all,
      data,
      load,
      packageNames,
      positions,
      refresh,
      refreshFailed,
      updating,
      restoring,
      status,
      tokens,
      wallets,
      watch,
      unwatch,
      inventory,
      storage,
      chooseToken,
    ],
  );

  return (
    <PortfolioContext.Provider value={value}>
      {children}
    </PortfolioContext.Provider>
  );
}
