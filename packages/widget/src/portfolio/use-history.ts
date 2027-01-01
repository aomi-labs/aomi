"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  WalletHistory,
  WalletTransaction,
  WalletTransactionKind,
} from "@aomi-labs/client";
import { usePortfolio } from "./portfolio-context";

/** Typing pauses this long before it searches. */
const SEARCH_AFTER_MS = 300;

export type HistoryFilter = {
  /** Addresses in view. */
  wallets: readonly string[];
  /** CAIP-2, or every network. */
  chain?: string;
  kind?: WalletTransactionKind;
  /** A package. */
  app?: string;
  /** A contract or a ticker. */
  token?: string;
  /** The contract called, the spender approved or the other side. */
  address?: string;
  q?: string;
  aomi?: boolean;
};

export const transactionKey = (tx: WalletTransaction) =>
  [tx.wallet, tx.chain, tx.hash].join("/");

type Pages = {
  key: string;
  rows: WalletTransaction[];
  /** Where the next older page starts; null at the end. */
  until: number | null;
  searchedTo: number | null;
  spam: number;
  failed: string[];
};

/** Rows of both, newest first; the newer read of a transaction wins. */
function merge(
  older: readonly WalletTransaction[],
  newer: readonly WalletTransaction[],
) {
  const rows = new Map(older.map((tx) => [transactionKey(tx), tx]));
  for (const tx of newer) rows.set(transactionKey(tx), tx);
  return [...rows.values()].sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
}

const failedChains = (page: WalletHistory) =>
  (page.failed ?? []).map((item) => item.chain);

/**
 * What the wallets in view did, newest first. The first page is read when the
 * tab opens and again each time a portfolio refresh ends: the backend then asks
 * only the networks where something changed.
 */
export function useHistory(filter: HistoryFilter) {
  const { transactions, updating } = usePortfolio();
  const [typed, setTyped] = useState(filter.q ?? "");
  useEffect(() => {
    const timer = setTimeout(
      () => setTyped(filter.q ?? ""),
      filter.q ? SEARCH_AFTER_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [filter.q]);
  const query = useMemo(
    () => ({
      wallets: filter.wallets,
      ...(filter.chain ? { chain: filter.chain } : {}),
      ...(filter.kind ? { kind: filter.kind } : {}),
      ...(filter.app ? { app: filter.app } : {}),
      ...(filter.token ? { token: filter.token } : {}),
      ...(filter.address ? { address: filter.address } : {}),
      ...(filter.aomi ? { aomi: true } : {}),
      ...(typed.trim() ? { q: typed.trim() } : {}),
    }),
    [
      filter.wallets,
      filter.chain,
      filter.kind,
      filter.app,
      filter.token,
      filter.address,
      filter.aomi,
      typed,
    ],
  );
  const key = JSON.stringify(query);
  const [pages, setPages] = useState<Pages | null>(null);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const [older, setOlder] = useState<"idle" | "reading" | "failed">("idle");
  const [attempt, setAttempt] = useState(0);
  const olderRead = useRef<AbortController | null>(null);
  // Each finished portfolio read may have found what a transaction changed.
  const [refreshes, setRefreshes] = useState(0);
  const wasUpdating = useRef(updating);
  useEffect(() => {
    if (wasUpdating.current && !updating) setRefreshes((count) => count + 1);
    wasUpdating.current = updating;
  }, [updating]);

  useEffect(() => {
    if (!query.wallets.length) return;
    const stop = new AbortController();
    setReading(true);
    setFailed(false);
    transactions(query, stop.signal).then(
      (page) => {
        if (stop.signal.aborted) return;
        setPages((held) => {
          const same = held?.key === key;
          // A page that still reaches the rows held leaves no gap in them.
          const joins =
            same &&
            (page.next_until == null ||
              held.rows.some((tx) => (tx.time ?? 0) >= page.next_until!));
          return {
            key,
            rows: joins
              ? merge(held.rows, page.transactions)
              : page.transactions,
            until: joins ? held.until : (page.next_until ?? null),
            searchedTo: joins ? held.searchedTo : (page.searched_to ?? null),
            spam: joins
              ? Math.max(held.spam, page.hidden_spam)
              : page.hidden_spam,
            failed: failedChains(page),
          };
        });
        setReading(false);
      },
      () => {
        if (stop.signal.aborted) return;
        setFailed(true);
        setReading(false);
      },
    );
    return () => {
      stop.abort();
      olderRead.current?.abort();
      setOlder("idle");
    };
  }, [transactions, query, key, refreshes, attempt]);

  const shown = pages?.key === key ? pages : null;
  const showOlder = () => {
    if (!shown?.until || older === "reading") return;
    const stop = new AbortController();
    olderRead.current = stop;
    setOlder("reading");
    const { until } = shown;
    transactions({ ...query, until }, stop.signal).then(
      (page) => {
        if (stop.signal.aborted) return;
        setPages((held) =>
          // A refresh may have replaced the list this page continues.
          held?.key === key && held.until === until
            ? {
                ...held,
                rows: merge(held.rows, page.transactions),
                until: page.next_until ?? null,
                searchedTo: page.searched_to ?? null,
                spam: held.spam + page.hidden_spam,
                failed: [...new Set([...held.failed, ...failedChains(page)])],
              }
            : held,
        );
        setOlder("idle");
      },
      () => {
        if (!stop.signal.aborted) setOlder("failed");
      },
    );
  };
  return {
    rows: shown?.rows ?? null,
    more: shown?.until != null,
    searchedTo: shown?.searchedTo ?? null,
    spam: shown?.spam ?? 0,
    failedChains: shown?.failed ?? [],
    reading,
    failed,
    older,
    showOlder,
    retry: () => setAttempt((count) => count + 1),
  };
}
