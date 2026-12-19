import { positionPanels } from "./position-panels";
import { useEffect, useMemo, useState } from "react";
import {
  PortfolioPage,
  StaticPortfolioProvider,
  type PortfolioContextValue,
} from "@aomi-labs/widget/host-composition";
import {
  PREVIEW_PACKAGE_NAMES,
  PREVIEW_PORTFOLIO_RESPONSE,
  PREVIEW_WALLETS,
  previewInventory,
  emptyPreviewWallet,
  previewPriceHistory,
} from "@/features/dev/portfolio-preview-fixture";

const storageKey = "aomi:portfolio-preview:watches:v1";
const noopAsync = async () => {};

/**
 * Isolated Account Holdings preview using the exact production PortfolioPage
 * component over deterministic synthetic fixture data. No login, wallet
 * providers, account writes, or live portfolio requests.
 */
export function PortfolioPreviewClient() {
  // Radix popovers and sheets portal into document.body, so set the dark class
  // on <html> while mounted (matching the baseline theme) and restore on exit.
  useEffect(() => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    root.classList.add("dark");
    return () => {
      if (!wasDark) root.classList.remove("dark");
    };
  }, []);

  const [wallets, setWallets] = useState(PREVIEW_WALLETS);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const watches: Record<string, string> = JSON.parse(raw);
        setWallets([
          ...PREVIEW_WALLETS.filter((w) => !w.id.startsWith("watch:")),
          ...Object.entries(watches).map(([address, name]) => ({
            id: "watch:" + address,
            addresses: [address],
            controlled: [],
            name: name || undefined,
          })),
        ]);
      }
    } catch {
      /* unavailable browser storage */
    }
  }, []);
  function update(next: typeof PREVIEW_WALLETS) {
    setWallets(next);
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify(
          Object.fromEntries(
            next
              .filter((w) => w.id.startsWith("watch:"))
              .map((w) => [w.addresses[0], w.name ?? ""]),
          ),
        ),
      );
    } catch {
      /* Session only. */
    }
  }
  const contextValue = useMemo<PortfolioContextValue>(
    () => ({
      open: true,
      positionPanels,
      openPage: () => {},
      closePage: () => {},
      wallets,
      data: {
        wallets: wallets.flatMap((w) =>
          w.addresses.map(
            (a) =>
              PREVIEW_PORTFOLIO_RESPONSE.wallets.find((r) => r.wallet === a) ??
              emptyPreviewWallet(a),
          ),
        ),
      },
      status: "ready",
      refreshing: false,
      updating: false,
      refreshFailed: false,
      load: () => {},
      refresh: () => false,
      canRefresh: false,
      positions: [],
      tokens: [],
      packageNames: PREVIEW_PACKAGE_NAMES,
      watch: (input) => {
        const value = input.trim();
        const address = value.startsWith("0x") ? value.toLowerCase() : value;
        if (!/^(0x[0-9a-f]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(address))
          return "Enter an EVM or Solana address.";
        if (wallets.some((w) => w.addresses.includes(address)))
          return "Wallet already listed.";
        update([
          ...wallets,
          { id: "watch:" + address, controlled: [], addresses: [address] },
        ]);
        return null;
      },
      unwatch: (address) =>
        update(wallets.filter((w) => w.id !== "watch:" + address)),
      renameWatch: (address, name) =>
        update(
          wallets.map((w) =>
            w.id === "watch:" + address ? { ...w, name: name || undefined } : w,
          ),
        ),
      inventory: (query) => previewInventory(query),
      chooseToken: null,
      ask: noopAsync,
      history: (asset, span) => previewPriceHistory(asset, span),
    }),
    [wallets],
  );

  return (
    <div className="bg-aomi-bg text-aomi-fg @container dark flex h-dvh w-full flex-col overflow-hidden">
      <StaticPortfolioProvider value={contextValue}>
        <PortfolioPage />
      </StaticPortfolioProvider>
    </div>
  );
}
