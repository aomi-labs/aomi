"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { usePackagePickerItems } from "@/composer/capability-composer/catalog";
import type { TracePackageIcon } from "./trace-icons";

/** The Library's packages, so a `package:` icon key draws the icon it shows. */
export type TraceAttribution = { packages?: readonly TracePackageIcon[] };

export const TraceAttributionContext = createContext<TraceAttribution>({});
export const useTraceAttribution = () => useContext(TraceAttributionContext);

/** One catalog subscription for the entire transcript, including child agents. */
export function TraceAttributionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const packages = usePackagePickerItems();
  const value = useMemo(() => ({ packages }), [packages]);
  return (
    <TraceAttributionContext.Provider value={value}>
      {children}
    </TraceAttributionContext.Provider>
  );
}
