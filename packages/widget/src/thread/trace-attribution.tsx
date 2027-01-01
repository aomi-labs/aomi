"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { CommitView } from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { useTracePackages } from "@/composer/capability-composer/catalog";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import type { PortfolioWalletInfo } from "@aomi-labs/client/trace";
import { TracePackageUrls, type TracePackageIcon } from "./trace-icons";

/** The Library's packages, so a `package:` icon key draws the icon it shows. */
export type TraceAttribution = {
  packages?: readonly TracePackageIcon[];
  wallets?: readonly PortfolioWalletInfo[];
  /** The chat's commits as they are now. */
  commits?: readonly CommitView[];
};

export const TraceAttributionContext = createContext<TraceAttribution>({});
export const useTraceAttribution = () => useContext(TraceAttributionContext);

/** One catalog subscription for the entire transcript, including child agents. */
export function TraceAttributionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { packages, urls } = useTracePackages();
  const wallets = useOptionalPortfolio()?.wallets;
  const commits = useOptionalAomiRuntime()?.commits;
  const value = useMemo(
    () => ({ packages, wallets, commits }),
    [packages, wallets, commits],
  );
  return (
    <TraceAttributionContext.Provider value={value}>
      <TracePackageUrls.Provider value={urls}>
        {children}
      </TracePackageUrls.Provider>
    </TraceAttributionContext.Provider>
  );
}
