"use client";

import {
  useAomiDisplayCache,
  useAomiRuntime,
  useAuthEndpoints,
  useDisplayQuery,
  type DisplayCache,
  type DisplayQuery,
} from "@aomi-labs/react";
import {
  parsePackageCatalog,
  type Aomi,
  type AomiPackageCatalog,
  type AomiPublicPackage,
} from "@aomi-labs/client";
import { useAomi, useShellAomi } from "@/account/transport";
import { loadFailure, type LoadFailure } from "./model";

/** The Library rows for a thread's agent (`aomi/main` without a thread). */
export function packageCatalogQuery(
  aomi: Aomi,
  accountUserId?: string,
  threadId?: string,
): DisplayQuery<AomiPackageCatalog> {
  return {
    resource: "account-packages",
    parameters: ["library", accountUserId ?? "guest", threadId ?? ""],
    fetcher: async (signal) =>
      inThread(
        await aomi.account.packages.list({ threadId, signal }),
        threadId,
      ),
  };
}

/**
 * An unlisted package's icon is served only to someone whose Library shows
 * the package. A chat's agent can show one no other chat does, so its rows'
 * icon addresses name the chat.
 */
function inThread(
  catalog: AomiPackageCatalog,
  threadId?: string,
): AomiPackageCatalog {
  if (!threadId) return catalog;
  return {
    ...catalog,
    packages: catalog.packages.map((row) =>
      row.icon_url?.startsWith("/api/account/")
        ? {
            ...row,
            icon_url: `${row.icon_url}?thread_id=${encodeURIComponent(threadId)}`,
          }
        : row,
    ),
  };
}

/** The listed packages anyone may read, each with its skills. */
export function publicPackageQuery(
  aomi: Aomi,
): DisplayQuery<AomiPublicPackage[]> {
  return {
    resource: "packages",
    fetcher: (signal) =>
      aomi.raw
        .getPublicCatalog("packages", { signal })
        .then(parsePackageCatalog),
  };
}

/** The rows this account read last, in any chat. */
function lastCatalog(cache: DisplayCache, accountUserId: string) {
  return cache.client
    .getQueryCache()
    .findAll({
      queryKey: cache.key("account-packages", ["library", accountUserId]),
      predicate: (query) => query.state.data !== undefined,
    })
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0]?.state
    .data as AomiPackageCatalog | undefined;
}

/**
 * A signed-in account reads its own rows, with choices and keys. A guest reads
 * the public catalog: listed packages only, nothing tied to an account.
 */
export function usePackageCatalog(accountUserId?: string, threadId?: string) {
  const cache = useAomiDisplayCache();
  const signedIn = accountUserId != null;
  const account = useDisplayQuery({
    ...packageCatalogQuery(useShellAomi(), accountUserId, threadId),
    enabled: signedIn,
  });
  const guest = useDisplayQuery({
    ...publicPackageQuery(useAomi()),
    enabled: !signedIn,
  });
  const query = signedIn ? account : guest;
  // Most chats share one agent, so another chat's rows stand in while this
  // chat's own load. The server checks every change against this chat.
  const catalog =
    account.data ??
    (signedIn && cache && !account.error
      ? lastCatalog(cache, accountUserId)
      : undefined);
  const rows: readonly AomiPublicPackage[] | null = signedIn
    ? (catalog?.packages ?? null)
    : (guest.data ?? null);
  const failure: LoadFailure | null = query.error
    ? signedIn
      ? loadFailure(query.error)
      : "failed"
    : null;
  return {
    rows,
    agent: catalog?.agent.display_name ?? "Your agent",
    failure,
    // A choice or a key is the account's: every chat's rows are old after one,
    // and "@" reads them.
    refetch: async () => {
      if (signedIn && cache)
        await cache.client.invalidateQueries({
          queryKey: cache.key("account-packages"),
        });
      else await query.refetch();
    },
  };
}

/**
 * The chat's agent runs one of its own unverified packages. Known before the
 * first turn: the catalog describes the thread's agent (aomi/main before a
 * thread exists), and an agent key's card describes an embedded agent.
 */
export function useAgentIncludesUnverified(): boolean {
  const { currentThreadId, getThreadMetadata, isRemoteThread } =
    useAomiRuntime();
  const scope = useAomiDisplayCache()?.scope;
  const accountId =
    scope?.account?.kind === "user" ? scope.account.id : undefined;
  const threadId = isRemoteThread?.(currentThreadId)
    ? currentThreadId
    : undefined;
  const catalog = useDisplayQuery({
    ...packageCatalogQuery(useShellAomi(), accountId, threadId),
    enabled: Boolean(accountId),
  }).data?.agent;
  const { agentCards } = useAuthEndpoints().state;
  const agent =
    getThreadMetadata(currentThreadId)?.control?.agent ?? scope?.agentScope;
  const card =
    catalog && (threadId || !agent || agent === catalog.id)
      ? catalog
      : agentCards.find((card) => card.agent === agent);
  return card?.includes_unverified === true;
}
