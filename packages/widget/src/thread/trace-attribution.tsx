"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useTracePackages } from "@/composer/capability-composer/catalog";
import {
  type PortfolioContextValue,
  useOptionalPortfolio,
} from "@/portfolio/portfolio-context";
import type { PortfolioWalletInfo } from "@aomi-labs/client/trace";
import { TracePackageUrls, type TracePackageIcon } from "./trace-icons";

/** The Library's packages, so a `package:` icon key draws the icon it shows. */
export type TraceAttribution = {
  packages?: readonly TracePackageIcon[];
  wallets?: readonly PortfolioWalletInfo[];
  inspectService?: PortfolioContextValue["inspectService"];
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
  const { wallets, inspectService } = useOptionalPortfolio() ?? {};
  const value = useMemo(
    () => ({ packages, wallets, inspectService }),
    [packages, wallets, inspectService],
  );
  return (
    <TraceAttributionContext.Provider value={value}>
      <TracePackageUrls.Provider value={urls}>
        {children}
      </TracePackageUrls.Provider>
    </TraceAttributionContext.Provider>
  );
}
