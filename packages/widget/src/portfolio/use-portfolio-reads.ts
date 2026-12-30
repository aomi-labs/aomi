"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  AomiClient,
  CommitView,
  PortfolioResponse,
  PortfolioToken,
  PortfolioTokenChoice,
} from "@aomi-labs/client";
import { addressKey } from "@aomi-labs/client/trace";
import { hasHoldings, keepKnown } from "./model";
import { apiLoader } from "./source";

/** A manual refresh at most this often (the backend re-reads every chain). */
const REFRESH_EVERY_MS = 30_000;

/** Opening the page reads again only what is older than this. A confirmed
 * transaction and the refresh button do not wait for it. */
export const READ_AGAIN_AFTER_MS = 5 * 60_000;

/** While a fresh read lands in stages, what is stored is re-read this often. */
export const STAGE_POLL_MS = 1_500;

/** Whether any chain of `response` still has a fresh read running. */
const staging = (response: PortfolioResponse | null) =>
  !!response?.wallets.some((wallet) =>
    wallet.chains.some((chain) => chain.stage && chain.stage !== "done"),
  );

/** Whether every chain of every wallet answered within
 * `READ_AGAIN_AFTER_MS`. One that answered in part counts: reading it again
 * at once finds the same gap. One still in stages does not: its read may have
 * been cut off. */
const freshEnough = (response: PortfolioResponse | null) =>
  !!response?.wallets.length &&
  !staging(response) &&
  response.wallets.every((wallet) =>
    wallet.chains.every(
      (chain) =>
        (chain.coverage === "full" || chain.coverage === "partial") &&
        Date.now() - chain.updated_at * 1000 < READ_AGAIN_AFTER_MS,
    ),
  );

export type PortfolioStatus = "idle" | "loading" | "ready" | "failed";

// A wallet change or confirmed transaction retires the whole session, including
// follow-up work that has no request to abort yet.
type ReadSession = {
  key: string | null;
  confirmed: boolean;
  request?: AbortController;
  poll?: AbortController;
};

export function usePortfolioReads({
  client,
  scope,
  addresses,
  commits,
  serviceReceipt,
  open,
}: {
  client: AomiClient;
  /** The account the reads belong to. Another one drops them all. */
  scope: string;
  addresses: string[];
  commits?: readonly CommitView[];
  serviceReceipt?: string;
  open: boolean;
}) {
  const loader = useMemo(() => apiLoader(client), [client]);
  const key = addresses.join(",");
  const active = useRef<ReadSession>({ key: null, confirmed: false });
  const [data, setData] = useState<PortfolioResponse | null>(null);
  const [status, setStatus] = useState<PortfolioStatus>("idle");
  // A previous wallet set must not unlock the current page.
  const [answeredKey, setAnsweredKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [lastRead, setLastRead] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const reset = useCallback((key: string | null, confirmed: boolean) => {
    active.current.request?.abort();
    active.current.poll?.abort();
    active.current = { key, confirmed };
  }, []);
  const [owner, setOwner] = useState(scope);
  if (owner !== scope) {
    setOwner(scope);
    setData(null);
    setStatus("idle");
    setAnsweredKey(null);
    setRefreshing(false);
    setRefreshFailed(false);
    setLastRead(0);
  }
  // Before paint, so a late answer never lands in the next account.
  useLayoutEffect(() => () => reset(null, false), [reset, scope]);

  const publish = useCallback(
    (next: PortfolioResponse, settled = false) => {
      setData((last) => (last ? keepKnown(last, next) : next));
      // A stored read or poll can beat a slow multi-wallet refresh.
      if (settled || hasHoldings(next)) setAnsweredKey(key);
      setStatus("ready");
    },
    [key],
  );

  const read = useCallback(
    async (mode: "stored" | "fresh", revision?: string) => {
      const session = active.current;
      session.request?.abort();
      if (!addresses.length) {
        session.request = undefined;
        setData({ wallets: [] });
        setAnsweredKey(key);
        setStatus("ready");
        return null;
      }

      const request = new AbortController();
      session.request = request;
      const { signal } = request;
      const fresh = mode === "fresh";
      const confirmed = fresh && session.confirmed;
      if (fresh) {
        setRefreshing(true);
        session.confirmed = false;
      }
      try {
        const next = await loader(addresses, {
          stored: !fresh,
          confirmed,
          revision,
          signal,
        });
        if (signal.aborted || "unchanged" in next) return null;
        // A stored poll that started before this answer cannot supersede it.
        if (fresh) session.poll?.abort();
        publish(next, fresh || (!session.confirmed && freshEnough(next)));
        setRefreshFailed(false);
        return next;
      } catch (error) {
        if (
          signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        )
          return null;
        setStatus((current) => (current === "ready" ? current : "failed"));
        if (confirmed) session.confirmed = true;
        if (fresh) {
          setAnsweredKey(key);
          setRefreshFailed(true);
        }
        return null;
      } finally {
        if (session.request === request) session.request = undefined;
        if (fresh && !signal.aborted) {
          setRefreshing(false);
          setLastRead(Date.now());
        }
      }
    },
    [addresses, key, loader, publish],
  );

  const load = useCallback(() => {
    const session = active.current;
    if (session.key !== key) {
      reset(key, session.confirmed);
      const initial = active.current;
      setRefreshing(false);
      setRefreshFailed(false);
      setLastRead(0);
      setStatus((current) => (current === "ready" ? current : "loading"));
      // Show stored data immediately. Only a recent read avoids a refresh.
      void read("stored").then((stored) => {
        if (
          initial === active.current &&
          (initial.confirmed || !freshEnough(stored))
        )
          void read("fresh");
      });
      return;
    }
    if (
      session.confirmed ||
      (!session.request &&
        Date.now() - lastRead >= REFRESH_EVERY_MS &&
        !freshEnough(data))
    )
      void read("fresh");
  }, [data, key, lastRead, read, reset]);

  useEffect(() => {
    const session = active.current;
    if (session.key === null || session.key === key) return;
    if (open) load();
    else {
      reset(null, session.confirmed);
      setRefreshing(false);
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
    if (open) void read("fresh");
    else setRefreshing(false);
  }, [commits, serviceReceipt, open, read, reset]);

  const updating = refreshing || staging(data);
  const revision = data?.revision;
  useEffect(() => {
    if (!open || !updating || !addresses.length) return;
    let stopped = false;
    let timer = setTimeout(poll, STAGE_POLL_MS);
    async function poll() {
      const session = active.current;
      const request = new AbortController();
      session.poll = request;
      const { signal } = request;
      try {
        const next = await loader(addresses, {
          stored: true,
          revision,
          signal,
        });
        if (signal.aborted || "unchanged" in next) return;
        publish(next);
        // The read went on after its request failed, and has now landed.
        if (freshEnough(next)) setRefreshFailed(false);
      } catch {
        // A failed poll keeps the last snapshot. Try again after the interval.
      } finally {
        if (session.poll === request) session.poll = undefined;
        if (!stopped) timer = setTimeout(poll, STAGE_POLL_MS);
      }
    }
    return () => {
      stopped = true;
      clearTimeout(timer);
      active.current.poll?.abort();
    };
  }, [addresses, loader, open, publish, revision, updating]);

  // The cooldown never blocks a retry after a failed first read.
  const canRefresh =
    !refreshing && (!data || now - lastRead >= REFRESH_EVERY_MS);
  useEffect(() => {
    if (canRefresh || refreshing) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.max(0, lastRead + REFRESH_EVERY_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [canRefresh, lastRead, refreshing]);

  const refresh = useCallback(() => {
    if (refreshing || (data && Date.now() - lastRead < REFRESH_EVERY_MS))
      return false;
    setNow(Date.now());
    void read("fresh");
    return true;
  }, [data, lastRead, read, refreshing]);

  const onOpen = useCallback(() => {
    load();
    // A different device may have changed a choice since the last visit.
    if (!active.current.request && revision) void read("stored", revision);
  }, [load, read, revision]);

  const chooseToken = useCallback(
    async (token: PortfolioToken, choice: PortfolioTokenChoice) => {
      const session = active.current;
      await client.setPortfolioTokenChoice(token.chain, token.address, choice);
      if (session !== active.current) return;
      // Refresh counts without cancelling a fresh read or losing Undo on error.
      try {
        const snapshot = await client.getPortfolio({
          wallets: addresses,
          stored: true,
        });
        if (session !== active.current) return;
        session.poll?.abort();
        publish(snapshot);
        setRefreshFailed(false);
      } catch {
        if (session === active.current) setRefreshFailed(true);
      }
    },
    [addresses, client, publish],
  );

  const forget = useCallback((address: string) => {
    setData(
      (last) =>
        last && {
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
    refreshing,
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
