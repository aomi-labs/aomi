"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  portfolioFresh,
  portfolioSettled,
  type AomiPortfolio,
  type CommitView,
  type PortfolioResponse,
  type PortfolioToken,
  type PortfolioTokenChoice,
} from "@aomi-labs/client";
import { addressKey } from "@aomi-labs/client/trace";
import { FRESH_ENOUGH_MS, hasHoldings, keepKnown } from "./model";

/** A manual refresh at most this often (the backend re-reads every chain). */
const REFRESH_EVERY_MS = 30_000;

export type PortfolioStatus = "idle" | "loading" | "ready" | "failed";

// A wallet change or confirmed transaction retires the whole session, including
// follow-up work that has no request to abort yet.
type ReadSession = {
  key: string | null;
  confirmed: boolean;
  request?: AbortController;
  /** A token choice newer than the snapshot a running refresh has asked for. */
  chosen?: boolean;
};

export function usePortfolioReads({
  portfolio,
  scope,
  addresses,
  commits,
  serviceReceipt,
  open,
}: {
  portfolio: AomiPortfolio;
  /** The account the reads belong to. Another one drops them all. */
  scope: string;
  addresses: string[];
  commits?: readonly CommitView[];
  serviceReceipt?: string;
  open: boolean;
}) {
  const key = addresses.join(",");
  const active = useRef<ReadSession>({ key: null, confirmed: false });
  const [data, setData] = useState<PortfolioResponse | null>(null);
  const [status, setStatus] = useState<PortfolioStatus>("idle");
  // A previous wallet set must not unlock the current page.
  const [answeredKey, setAnsweredKey] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [lastRead, setLastRead] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const reset = useCallback((key: string | null, confirmed: boolean) => {
    active.current.request?.abort();
    active.current = { key, confirmed };
  }, []);
  const [owner, setOwner] = useState(scope);
  if (owner !== scope) {
    setOwner(scope);
    setData(null);
    setStatus("idle");
    setAnsweredKey(null);
    setUpdating(false);
    setRefreshFailed(false);
    setLastRead(0);
  }
  // Before paint, so a late answer never lands in the next account.
  useLayoutEffect(() => () => reset(null, false), [reset, scope]);

  const publish = useCallback(
    (next: PortfolioResponse, settled = false) => {
      setData((last) => (last ? keepKnown(last, next) : next));
      if (settled || hasHoldings(next)) setAnsweredKey(key);
      setStatus("ready");
    },
    [key],
  );

  /** Reads every chain again and follows the stages until all are done, also
   * after the page closes. */
  const follow = useCallback(async () => {
    const session = active.current;
    session.request?.abort();
    const request = (session.request = new AbortController());
    const { signal } = request;
    const { confirmed } = session;
    session.confirmed = false;
    setUpdating(true);
    setLastRead(Date.now());
    try {
      const options = { signal, confirmed };
      for await (let next of portfolio.refresh(addresses, options)) {
        if (session.chosen) {
          session.chosen = false;
          next = await portfolio.get(
            { wallets: addresses, stored: true },
            { signal },
          );
        }
        if (signal.aborted) return;
        publish(next, true);
        setRefreshFailed(false);
        setLastRead(Date.now());
      }
    } catch {
      if (signal.aborted) return;
      setStatus((current) => (current === "ready" ? current : "failed"));
      session.confirmed = confirmed;
      setAnsweredKey(key);
      setRefreshFailed(true);
    }
    if (signal.aborted) return;
    session.request = undefined;
    setUpdating(false);
    setLastRead(Date.now());
  }, [addresses, key, portfolio, publish]);

  /** Shows what is stored, or what changed since `revision`, then reads again
   * unless that is recent and complete. */
  const read = useCallback(
    async (revision?: string) => {
      const session = active.current;
      session.request?.abort();
      const request = (session.request = new AbortController());
      const { signal } = request;
      // An unchanged or failed recheck keeps what shows.
      let enough = !!revision;
      try {
        const next = revision
          ? await portfolio.poll(addresses, revision, { signal })
          : await portfolio.get(
              { wallets: addresses, stored: true },
              { signal },
            );
        if (signal.aborted) return;
        if (!("unchanged" in next)) {
          const recent = portfolioFresh(next);
          publish(next, !session.confirmed && recent);
          setRefreshFailed(false);
          enough = portfolioSettled(next) && (enough || recent);
        }
      } catch {
        if (signal.aborted) return;
        setStatus((current) => (current === "ready" ? current : "failed"));
      }
      session.request = undefined;
      if (!enough || session.confirmed) void follow();
    },
    [addresses, follow, portfolio, publish],
  );

  const load = useCallback(() => {
    const session = active.current;
    if (session.key !== key) {
      reset(key, session.confirmed);
      setUpdating(false);
      setRefreshFailed(false);
      setLastRead(0);
      setStatus((current) => (current === "ready" ? current : "loading"));
      void read();
      return;
    }
    if (
      session.confirmed ||
      (!session.request &&
        Date.now() - lastRead >= FRESH_ENOUGH_MS &&
        !(data && portfolioFresh(data)))
    )
      void follow();
  }, [data, follow, key, lastRead, read, reset]);

  useEffect(() => {
    const session = active.current;
    if (session.key === null || session.key === key) return;
    if (open) load();
    else {
      reset(null, session.confirmed);
      setUpdating(false);
    }
  }, [key, load, open, reset]);

  // A new confirmation bypasses the age limit now or on the next picker read.
  const commitStates = useRef(new Map<string, string>());
  const seenReceipts = useRef(new Set([serviceReceipt]));
  useEffect(() => {
    let confirmed =
      !!serviceReceipt && !seenReceipts.current.has(serviceReceipt);
    if (confirmed) seenReceipts.current.add(serviceReceipt);
    for (const commit of commits ?? []) {
      const before = commitStates.current.get(commit.commit_id);
      const receipt = commit.service_receipt;
      if (
        receipt?.portfolio_changed === true &&
        receipt.request_id === commit.commit_id &&
        typeof receipt.status === "string"
      ) {
        const key = commit.commit_id + ":" + receipt.status;
        if (before && !seenReceipts.current.has(key)) confirmed = true;
        seenReceipts.current.add(key);
      }
      const settled =
        commit.state === "confirmed" &&
        commit.continuation?.state === "completed";
      const state = settled ? "settled" : commit.state;
      if (
        before &&
        !receipt &&
        commit.state === "confirmed" &&
        before !== state &&
        before !== "settled"
      )
        confirmed = true;
      commitStates.current.set(commit.commit_id, state);
    }
    if (!confirmed) return;
    reset(active.current.key, true);
    if (open) void follow();
    else setUpdating(false);
  }, [commits, serviceReceipt, open, follow, reset]);

  // The cooldown never blocks a retry after a failed first read.
  const canRefresh = data ? now - lastRead >= REFRESH_EVERY_MS : !updating;
  useEffect(() => {
    if (canRefresh) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.max(0, lastRead + REFRESH_EVERY_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [canRefresh, lastRead]);

  const refresh = useCallback(() => {
    if (canRefresh) void follow();
    return canRefresh;
  }, [canRefresh, follow]);

  const revision = data?.revision;
  const onOpen = useCallback(() => {
    load();
    // A different device may have changed a choice since the last visit.
    if (!active.current.request && revision) void read(revision);
  }, [load, read, revision]);

  const chooseToken = useCallback(
    async (token: PortfolioToken, choice: PortfolioTokenChoice) => {
      const session = active.current;
      await portfolio.chooseToken(token.chain, token.address, choice);
      if (session !== active.current) return;
      session.chosen = !!session.request;
      // Refresh counts without cancelling a fresh read or losing Undo on error.
      try {
        const snapshot = await portfolio.get({
          wallets: addresses,
          stored: true,
        });
        if (session !== active.current) return;
        publish(snapshot);
        setRefreshFailed(false);
      } catch {
        if (session === active.current) setRefreshFailed(true);
      }
    },
    [addresses, portfolio, publish],
  );

  const forget = useCallback((address: string) => {
    setData(
      (last) =>
        last && {
          ...last,
          wallets: last.wallets.filter(
            (wallet) => addressKey(wallet.wallet) !== addressKey(address),
          ),
        },
    );
  }, []);

  return {
    data,
    status:
      status !== "idle" && answeredKey !== key ? ("loading" as const) : status,
    updating,
    refreshFailed,
    canRefresh,
    refresh,
    load,
    onOpen,
    chooseToken,
    forget,
  };
}
