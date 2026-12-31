"use client";
import { useCallback, useEffect, useRef, useState, type FC } from "react";
import { useAomiDisplayCache } from "@aomi-labs/react";
import { QueryClient, useQueries, useQuery } from "@tanstack/react-query";
import { normalizeSolanaCluster, type CapabilityHint } from "@aomi-labs/client";
import type { Aomi } from "@aomi-labs/client";
import { useAomi } from "@/account/transport";
import { useHostAsset, useHostOrigin } from "@/lib/widget-storage";
import { markUrl, usePreloadMarks } from "@/icons/package-mark";
import { TokenIcon } from "@/icons/token-icon";
import { traceIcon } from "@/thread/trace-icons";
import type { PickerItem } from "./model";

import {
  parseTokenSearch,
  NATIVE,
  type TokenResult,
  type TokenDeployment,
} from "@aomi-labs/client/trace";

export type TokenSearchParams = { q: string; chain?: string; limit: number };
export type TokenSearch = (
  params: TokenSearchParams,
  signal: AbortSignal,
) => Promise<TokenResult[]>;

export const TOKEN_SEARCH_DEBOUNCE_MS = 180;
const TOKEN_SEARCH_LIMIT = 8;
const CACHED_QUERIES = 32;

/**
 * The chain an "@chain" tag scopes "$" to, as the search names it: an EVM
 * tag's CAIP-2 as is; a Solana tag's network (`solana:solana-mainnet`) as
 * `solana:mainnet`. Another Solana network searches every chain.
 */
export function tokenSearchChain(
  mentions: readonly { kind: string; id: string }[],
): string | undefined {
  const chain = mentions.find((mention) => mention.kind === "chain")?.id;
  if (!chain?.startsWith("solana:")) return chain;
  return chain.includes("mainnet") ? "solana:mainnet" : undefined;
}

const urlMarks = new Map<string, FC<{ className?: string }>>();

/** The token's mark: a registry icon key or URL draws as the trace draws it;
 * none, the generic disc with its symbol. */
export function tokenMark(
  icon: string | null,
  symbol: string,
): FC<{ className?: string }> {
  if (!icon) return traceIcon("token:generic", undefined, { symbol });
  if (/^(?:https?:|data:|\/)/u.test(icon)) {
    const key = `${icon}|${symbol}`;
    let Mark = urlMarks.get(key);
    if (!Mark) {
      Mark = function TokenUrlMark({ className }) {
        return (
          <TokenIcon iconUrl={icon} symbol={symbol} className={className} />
        );
      };
      urlMarks.set(key, Mark);
    }
    return Mark;
  }
  return traceIcon(icon.includes(":") ? icon : `token:${icon}`, undefined, {
    symbol,
  });
}

/**
 * A search row as a "$" picker row. Its id is its first deployment
 * (`<chain>/<address>`) and `deployments` holds all of them, for the hint.
 * `scoped`: an "@chain" tag named the chain, so the row and its tag show it.
 */
export function tokenPickerItem(
  token: TokenResult,
  scoped = false,
): PickerItem {
  const deployments = token.deployments.map(
    ({ chain, address }) => `${chain}/${address}`,
  );
  const id = deployments[0]!;
  const first = token.deployments[0]!;
  return {
    key: `token:${scoped ? "" : "asset:"}${id}`,
    kind: "token",
    id,
    deployments,
    label: token.symbol,
    description: token.name || undefined,
    searchText: `${token.symbol} ${token.name}`,
    token,
    Icon: tokenMark(token.icon, token.symbol),
    ...(scoped ? { ChainMark: traceIcon(`chain:${first.chain}`) } : {}),
  };
}

const standalone = new QueryClient();

export function deploymentKey({
  chain,
  address,
}: Pick<TokenDeployment, "chain" | "address">) {
  return chain.startsWith("eip155:")
    ? chain + "/" + address.toLowerCase()
    : (normalizeSolanaCluster(chain) ?? chain) + "/" + address;
}

// Share cached public registry reads. Exact references must also match the
// deployment. A symbol alone can identify artwork, never a contract.
export function registryTokenMark(
  symbol: string,
  deployment?: TokenDeployment,
): PickerItem["Icon"] {
  return function RestoredTokenMark({ className }) {
    const match = useRegistryToken(symbol, deployment);
    const Mark = tokenMark(match?.icon ?? null, symbol);
    return <Mark className={className} />;
  };
}

const registryQuery = (
  aomi: Aomi,
  origin: string | null,
  q: string,
  chain?: string,
) => ({
  queryKey: ["token-mark", origin, q, chain],
  // Picker rows remount as their hints stream in. Let the shared icon
  // request finish so the next observer reuses it instead of restarting it.
  queryFn: () =>
    aomi.raw
      .searchTokens({ q, chain, limit: TOKEN_SEARCH_LIMIT })
      .then(parseTokenSearch),
  staleTime: Infinity,
  retry: false,
});

/** The registry's symbol for each exact deployment, once it has answered. */
export function useRegistrySymbols(deployments: readonly TokenDeployment[]) {
  const aomi = useAomi();
  const origin = useHostAsset("/");
  const cache = useAomiDisplayCache();
  const answers = useQueries(
    {
      queries: deployments.map(({ chain, address }) =>
        registryQuery(aomi, origin, address, chain),
      ),
    },
    cache?.client ?? standalone,
  );
  return deployments.map((deployment, i) => {
    const id = deploymentKey(deployment);
    const rows = answers[i]?.data?.filter((row) =>
      row.deployments.some((candidate) => deploymentKey(candidate) === id),
    );
    return rows?.length === 1 ? rows[0]!.symbol : undefined;
  });
}

/** Reuse the picked row on this page or recover its mark from the registry. */
export function useRegistryToken(symbol: string, deployment?: TokenDeployment) {
  return useRegistryLookup(symbol, deployment).match;
}

/** The same, and whether the registry is still being asked. */
export function useRegistryLookup(
  symbol: string,
  deployment?: TokenDeployment,
) {
  const id = deployment && deploymentKey(deployment);
  const q =
    deployment && deployment.address !== NATIVE
      ? deployment.address
      : symbol || NATIVE;

  const aomi = useAomi();
  const cache = useAomiDisplayCache();
  const { data, isPending } = useQuery(
    registryQuery(aomi, useHostAsset("/"), q, deployment?.chain),
    cache?.client ?? standalone,
  );
  const matches = data?.filter(
    (row) =>
      (!symbol || row.symbol.toLowerCase() === symbol.toLowerCase()) &&
      (!id ||
        row.deployments.some((candidate) => deploymentKey(candidate) === id)),
  );
  const match = matches?.length === 1 ? matches[0] : undefined;
  return { match, loading: isPending };
}
export function tokenItemFromHint(
  hint: Pick<CapabilityHint, "id" | "label" | "deployments" | "holdings">,
  scoped = false,
): PickerItem {
  const item = tokenPickerItem(
    {
      symbol: hint.label || "?",
      name: "",
      icon: null,
      deployments: (hint.deployments ?? [hint.id]).map((entry) => {
        const split = entry.indexOf("/");
        return {
          chain: entry.slice(0, split),
          address: entry.slice(split + 1),
        };
      }),
    },
    scoped,
  );
  const first = item.token?.deployments[0];
  if (first && hint.label) item.Icon = registryTokenMark(hint.label, first);
  return { ...item, holdings: hint.holdings };
}

export type TokenSearchState = {
  items: PickerItem[];
  status: "idle" | "loading" | "ready" | "failed";
};

/**
 * The "$" picker's rows for `query` (`null` while closed): asked of `search`
 * once typing pauses, the previous request cancelled, recent queries kept.
 * Rows already shown stay until the next answer lands.
 */
export function useTokenResults(
  query: string | null,
  chain: string | undefined,
  search: TokenSearch,
  debounceMs = TOKEN_SEARCH_DEBOUNCE_MS,
): TokenSearchState {
  const cache = useRef(new Map<string, PickerItem[]>());
  const [answer, setAnswer] = useState<{
    key: string;
    items: PickerItem[];
    failed: boolean;
  } | null>(null);
  const q = query?.trim() ?? null;
  const key = q === null ? null : `${chain ?? ""}|${q.toLowerCase()}`;

  useEffect(() => {
    if (key === null || q === null) return;
    const cached = cache.current.get(key);
    if (cached) {
      setAnswer({ key, items: cached, failed: false });
      return;
    }
    const controller = new AbortController();
    // Nothing typed yet: nothing to wait for.
    const pause = q ? debounceMs : 0;
    const timer = setTimeout(() => {
      search({ q, chain, limit: TOKEN_SEARCH_LIMIT }, controller.signal).then(
        (results) => {
          const items = results.map((result) =>
            tokenPickerItem(result, Boolean(chain)),
          );
          const kept = cache.current;
          kept.set(key, items);
          if (kept.size > CACHED_QUERIES)
            kept.delete(kept.keys().next().value!);
          if (!controller.signal.aborted)
            setAnswer({ key, items, failed: false });
        },
        () => {
          if (!controller.signal.aborted)
            setAnswer({ key, items: [], failed: true });
        },
      );
    }, pause);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [chain, debounceMs, key, q, search]);

  if (key === null) return { items: [], status: "idle" };
  if (answer?.key !== key)
    return { items: answer?.items ?? [], status: "loading" };
  return { items: answer.items, status: answer.failed ? "failed" : "ready" };
}

/** What a bare "$" lists: the registry's most used tokens, asked for once. */
function useCommonTokens() {
  const aomi = useAomi();
  const client = useAomiDisplayCache()?.client ?? standalone;
  const origin = useHostOrigin();
  return useCallback(
    () =>
      client.fetchQuery({
        queryKey: ["common-tokens", origin],
        queryFn: () =>
          aomi.raw
            .searchTokens({ q: "", limit: TOKEN_SEARCH_LIMIT })
            .then(parseTokenSearch),
        staleTime: 5 * 60_000,
      }),
    [aomi, client, origin],
  );
}

/** Gets a bare "$" and its marks ready while the person starts typing. */
export function usePrepareTokens() {
  const common = useCommonTokens();
  const preload = usePreloadMarks();
  return useCallback(() => {
    common().then(
      (rows) => preload(rows.map(({ icon }) => markUrl(icon ?? undefined))),
      // Opening "$" asks again and shows its own failure.
      () => {},
    );
  }, [common, preload]);
}

/** `useTokenResults` against the backend's token search. */
export function useTokenSearch(
  query: string | null,
  chain: string | undefined,
): TokenSearchState {
  const aomi = useAomi();
  const common = useCommonTokens();
  const search = useCallback<TokenSearch>(
    ({ q, chain, limit }, signal) =>
      q || chain
        ? aomi.raw
            .searchTokens({ q, chain, limit }, { signal })
            .then(parseTokenSearch)
        : common(),
    [aomi, common],
  );
  return useTokenResults(query, chain, search);
}
