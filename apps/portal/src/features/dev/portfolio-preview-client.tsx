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

// Only SDK-validated, locally compiled bundles are included in this dev route.
import type { PositionLayout, PositionSlider } from "@aomi-labs/client";
type Snapshot =
  | { status: "ready"; keys: string[]; values: (string | number)[][] }
  | { status: "stale" | "unavailable" };
export type Bundle = {
  positionKey: string;
  view: PositionLayout;
  formats: Record<string, string>;
  states: Record<string, Snapshot>;
};
const names: Record<string, string> = {
  default: "Baseline",
  near: "Near liquidation",
  stale: "Stale data",
  unavailable: "Unavailable",
};
const views = import.meta.glob<Bundle>("./views/*.json", {
  eager: true,
  import: "default",
});
export const bundles = new Map(
  Object.values(views).map((bundle) => [bundle.positionKey, bundle]),
);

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
  const [mode, setMode] = useState("default");
  const contextValue = useMemo<PortfolioContextValue>(
    () => ({
      open: true,
      positionTools: (key) => {
        const bundle = bundles.get(key);
        if (!bundle) return null;
        return (
          <label>
            Fixture{" "}
            <select
              className="bg-aomi-surface-2 text-aomi-fg rounded-control px-2 py-1"
              aria-label="Fixture state"
              value={bundle.states[mode] ? mode : "default"}
              onChange={(e) => setMode(e.target.value)}
            >
              {Object.keys(bundle.states).map((k) => (
                <option key={k} value={k}>
                  {names[k] ?? k}
                </option>
              ))}
            </select>
          </label>
        );
      },
      readPosition: async (key, options) => {
        const position = PREVIEW_PORTFOLIO_RESPONSE.wallets
          .flatMap((w) => w.packages.flatMap((p) => p.positions))
          .find((p) => p.key === key);
        if (!position) throw new Error("Missing fixture");
        const bundle = bundles.get(key);
        if (!bundle) return { position };
        const state = bundle.states[mode] ?? bundle.states.default;
        const sliders = bundle.view.tabs
          .flatMap((t) => t.blocks)
          .filter((b): b is PositionSlider => b.type === "slider");
        const index = sliders.reduce(
          (n, s) =>
            n * (1 + Math.round((s.max - s.min) / s.step)) +
            Math.round(
              ((options?.analytics?.controls?.[s.key] ?? s.initial) - s.min) /
                s.step,
            ),
          0,
        );
        const metrics =
          state.status === "ready"
            ? Object.fromEntries(
                state.keys.map((k, i) => [k, state.values[index][i]]),
              )
            : undefined;
        return {
          position,
          analytics: {
            view: bundle.view,
            formats: bundle.formats,
            status: state.status === "ready" ? "fresh" : state.status,
            snapshot: mode,
            metrics,
          },
        };
      },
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
    [wallets, mode],
  );

  return (
    <div className="bg-aomi-bg text-aomi-fg @container dark flex h-dvh w-full flex-col overflow-hidden">
      <StaticPortfolioProvider value={contextValue}>
        <PortfolioPage />
      </StaticPortfolioProvider>
    </div>
  );
}
