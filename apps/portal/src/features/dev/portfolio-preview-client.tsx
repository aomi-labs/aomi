import { useEffect, useMemo } from "react";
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
  previewPriceHistory,
} from "@/features/dev/portfolio-preview-fixture";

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

  const contextValue = useMemo<PortfolioContextValue>(
    () => ({
      open: true,
      openPage: () => {},
      closePage: () => {},
      wallets: PREVIEW_WALLETS,
      data: PREVIEW_PORTFOLIO_RESPONSE,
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
      watch: () => "Watch-only changes are disabled in this fixture preview.",
      unwatch: () => {},
      inventory: (query) => previewInventory(query),
      chooseToken: null,
      ask: noopAsync,
      history: (asset, span) => previewPriceHistory(asset, span),
    }),
    [],
  );

  return (
    <div className="dark bg-aomi-bg text-aomi-fg @container flex h-dvh w-full flex-col overflow-hidden">
      <StaticPortfolioProvider value={contextValue}>
        <PortfolioPage />
      </StaticPortfolioProvider>
    </div>
  );
}
