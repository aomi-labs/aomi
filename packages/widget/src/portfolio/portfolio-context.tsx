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
  lazy,
  Suspense,
} from "react";
import type {
  Event,
  PortfolioResponse,
  ScopedStorage,
  PortfolioInventoryQuery,
  PortfolioInventory,
  PortfolioTokenChoice,
  PortfolioToken,
  PriceHistoryResponse,
  PriceHistorySpan,
} from "@aomi-labs/client";
import { useAomiDisplayCache, useOptionalAomiRuntime } from "@aomi-labs/react";
import { validIdentifier } from "@/thread/explorer-links";
import { ServiceMark } from "@/icons/service-mark";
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
  tokenGroups,
  type PositionRow,
  type TokenGroup,
} from "./model";
import type { ServiceReference } from "./service-reference";
import { MAX_WALLETS } from "./source";
import { usePortfolioReads, type PortfolioStatus } from "./use-portfolio-reads";

const ServiceDetail = lazy(() => import("./service-detail"));

export type PortfolioContextValue = {
  inspectService?: (target: ServiceReference) => void;
  /** Whether the frame's main area shows the Portfolio page. */
  open: boolean;
  openPage: () => void;
  closePage: () => void;
  /** The account's wallets, then watched
   * addresses. */
  wallets: PortfolioWalletInfo[];
  data: PortfolioResponse | null;
  status: PortfolioStatus;
  /** A newer read is on its way while the last one shows. */
  refreshing: boolean;
  /** A fresh read is still landing (its request, or its later stages). */
  updating: boolean;
  /** The last refresh failed; what was read before still shows. */
  refreshFailed: boolean;
  /** Reads once (stored first, then fresh); later calls do nothing. */
  load: () => void;
  /** Re-reads now; `false` while the last one is under 30 s old. */
  refresh: () => boolean;
  canRefresh: boolean;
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
};

const PortfolioContext = createContext<PortfolioContextValue | null>(null);

export const useOptionalPortfolio = () => useContext(PortfolioContext);

/** The navigation surface for hosts that own the browser URL. */
export function usePortfolioNavigation() {
  const portfolio = useOptionalPortfolio();
  if (!portfolio) return null;
  const { open, openPage, closePage } = portfolio;
  return { open, openPage, closePage };
}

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
const isAddress = (address: unknown): address is string =>
  typeof address === "string" &&
  validIdentifier(address, "address", !address.startsWith("0x"));
const isAddressList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= MAX_WALLETS && value.every(isAddress);

/**
 * The Portfolio page's state for one frame: which page shows, the last read
 * of every wallet, and the "Ask Aomi" hand-off into a new chat. The composer
 * reads the same positions for "$".
 */
type PortfolioProps = { children: ReactNode };

export function PortfolioProvider(props: PortfolioProps) {
  const account = useAomiDisplayCache()?.scope.account;
  const widget = useWidgetStorage();
  // A host can override the thread partition. Watches still belong to the account.
  const owner = account?.kind === "user" ? account.id : null;
  const storage = useMemo(
    () => (owner ? widget.withPrincipal(owner) : null),
    [owner, widget],
  );
  return (
    <WalletPortfolio
      {...props}
      key={(storage ?? widget).key("api")}
      storage={storage}
    />
  );
}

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

function WalletPortfolio({
  children,
  storage,
}: PortfolioProps & { storage: ScopedStorage | null }) {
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
  const [watched, setWatched] = useState<string[]>(
    () => storage?.getJson(WATCH_KEY, isAddressList) ?? [],
  );
  const wallets = useMemo(() => {
    const linked = new Set(
      accountWallets.flatMap((wallet) =>
        wallet.addresses.map(normalizeAddress),
      ),
    );
    const extras = watched
      .filter((address) => !linked.has(normalizeAddress(address)))
      .slice(0, Math.max(0, MAX_WALLETS - linked.size))
      .map((address) => ({ id: `watch:${address}`, addresses: [address] }));
    return [...accountWallets, ...extras];
  }, [accountWallets, watched]);
  const addresses = useMemo(
    () => wallets.flatMap((wallet) => wallet.addresses).slice(0, MAX_WALLETS),
    [wallets],
  );
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<ServiceReference>();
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
    refreshing,
    updating,
    refreshFailed,
    canRefresh,
    refresh,
    load,
    onOpen,
    chooseToken,
    forget,
  } = usePortfolioReads({
    client: aomi.raw,
    addresses,
    open: open || !!detail,
    commits: runtime?.commits,
    serviceReceipt,
  });
  const openPage = useCallback(() => {
    setOpen(true);
    onOpen();
  }, [onOpen]);
  const closePage = useCallback(() => setOpen(false), []);

  // Opening any chat (the list, New chat, Ask) leaves the page.
  const threadId = runtime?.currentThreadId;
  const lastThread = useRef(threadId);
  useEffect(() => {
    if (lastThread.current !== threadId) {
      setOpen(false);
      setDetail(undefined);
    }
    lastThread.current = threadId;
  }, [threadId]);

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
      const rows = Array.isArray(selection)
        ? selection
        : [...selection.rows, ...selection.serviceRows];
      const tags: PickerItem[] = [];
      if (Array.isArray(selection)) {
        for (const market of positionGroups(selection))
          tags.push(positionPickerItem(market, packageNames));
      } else {
        const chainGroup = tokenGroups(selection.rows)[0];
        if (chainGroup) tags.push(heldTokenItem(chainGroup));
        for (const { location } of selection.serviceRows) {
          const id = location.package;
          if (tags.some((tag) => tag.kind === "package" && tag.id === id))
            continue;
          tags.push({
            key: "package:" + id,
            kind: "package",
            id,
            label: location.name,
            searchText: location.name,
            Icon: ({ className }) => (
              <ServiceMark location={location} className={className} />
            ),
          });
        }
        if (!chainGroup && !text) {
          const symbol = /^[A-Za-z0-9._-]{1,24}$/.test(selection.symbol)
            ? selection.symbol + " "
            : "";
          text = `Check the ${symbol}balance on`;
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
      setOpen(false);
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
    [frame, kit, packageNames, runtime],
  );

  const inventory = useCallback(
    (query: PortfolioInventoryQuery, signal: AbortSignal) =>
      aomi.raw.getPortfolioTokens(query, { signal }),
    [aomi],
  );
  // Share in-flight reads. Limit retained charts and refresh stale prices.
  const history = useMemo(() => {
    const charts = new Map<
      string,
      { read: Promise<PriceHistoryResponse>; until: number }
    >();
    return (asset: string, span: PriceHistorySpan) => {
      const key = asset + "|" + span;
      const cached = charts.get(key);
      if (cached && cached.until > Date.now()) return cached.read;
      charts.delete(key);
      if (charts.size >= 32) charts.delete(charts.keys().next().value!);
      const read = aomi.raw.getPriceHistory({ asset, span });
      const entry = { read, until: Infinity };
      charts.set(key, entry);
      read.then(
        () => {
          entry.until = Date.now() + 5 * 60_000;
        },
        () => {
          if (charts.get(key) === entry) charts.delete(key);
        },
      );
      return read;
    };
  }, [aomi]);

  const saveWatches = useCallback(
    (next: string[]) => {
      storage?.setJson(WATCH_KEY, next);
      setWatched(next);
    },
    [storage],
  );
  const watch = useCallback(
    (input: string) => {
      const address = input.trim();
      if (!isAddress(address)) return "Enter an Ethereum or Solana address.";
      if (
        addresses.some(
          (own) => normalizeAddress(own) === normalizeAddress(address),
        )
      )
        return "This address is already here.";
      if (addresses.length >= MAX_WALLETS)
        return `Remove a watched address first. The limit is ${MAX_WALLETS}.`;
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

  const inspectService = useCallback(
    (target: ServiceReference) => {
      onOpen();
      setDetail(target);
    },
    [onOpen],
  );
  const value = useMemo<PortfolioContextValue>(
    () => ({
      open,
      openPage,
      closePage,
      inspectService,
      wallets,
      data,
      status: restoring ? "loading" : status,
      refreshing,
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
    }),
    [
      ask,
      history,
      canRefresh,
      closePage,
      inspectService,
      data,
      load,
      open,
      openPage,
      packageNames,
      positions,
      refresh,
      refreshFailed,
      refreshing,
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
      {detail && (
        <Suspense fallback={null}>
          <ServiceDetail
            target={detail}
            portfolio={value}
            accounts={all?.accounts ?? []}
            onClose={() => setDetail(undefined)}
          />
        </Suspense>
      )}
    </PortfolioContext.Provider>
  );
}
