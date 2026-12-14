"use client";

import { useCallback, useState } from "react";
import { useWidgetStorage } from "@/lib/widget-storage";
import type { TokenChoices } from "./model";

const KEY = "portfolio:tokenChoices";

type Stored = { notSpam: string[]; hidden: string[] };

const isStored = (value: unknown): value is Stored =>
  typeof value === "object" &&
  value !== null &&
  ["notSpam", "hidden"].every((field) => {
    const list = (value as Record<string, unknown>)[field];
    return (
      Array.isArray(list) && list.every((item) => typeof item === "string")
    );
  });

/**
 * Only the offline demo has no account API. Live wallets never read the
 * demo's saved choices or use them to change server counts.
 */
export function useFixtureChoices(enabled: boolean): TokenChoices & {
  markNotSpam: (key: string) => void;
  hide: (key: string) => void;
} {
  const storage = useWidgetStorage();
  const [choices, setChoices] = useState<TokenChoices>(() => {
    const stored = enabled ? storage.getJson(KEY, isStored) : null;
    return {
      notSpam: new Set(stored?.notSpam),
      hidden: new Set(stored?.hidden),
    };
  });
  const update = useCallback(
    (field: keyof TokenChoices, key: string) =>
      setChoices((current) => {
        const next = {
          ...current,
          [field]: new Set(current[field]).add(key),
        };
        storage.setJson(KEY, {
          notSpam: [...next.notSpam],
          hidden: [...next.hidden],
        });
        return next;
      }),
    [storage],
  );
  return {
    ...choices,
    markNotSpam: useCallback((key) => update("notSpam", key), [update]),
    hide: useCallback((key) => update("hidden", key), [update]),
  };
}
