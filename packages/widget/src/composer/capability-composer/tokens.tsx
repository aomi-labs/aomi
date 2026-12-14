"use client";
import { useCallback, useEffect, useRef, useState, type FC } from "react";
import { getChainInfo, useAomiDisplayCache } from "@aomi-labs/react";
import { QueryClient, useQuery } from "@tanstack/react-query";
import {
  PACKAGE_EVM_CHAINS,
  normalizeSolanaCluster,
  packageChainLabel,
  type CapabilityHint,
} from "@aomi-labs/client";
import { useAomi } from "@/account/transport";
import { useHostAsset } from "@/lib/widget-storage";
import { TokenIcon } from "@/icons/token-icon";
import { traceIcon } from "@/thread/trace-icons";
import type { PickerItem } from "./model";

/** Where an asset lives on one chain; `address` is `NATIVE` for the chain's
 * own coin (ETH, SOL), as the host writes it (`eip155:8453/native`). */
export type TokenDeployment = { chain: string; address: string };

export const NATIVE = "native";

/** One `/api/tokens/search` row: an asset in Aomi's registry and its
 * deployments on the chains Aomi supports (only the tagged one when the
 * search named a chain). */
export type TokenResult = {
  symbol: string;
  name: string;
  icon: string | null;
  deployments: TokenDeployment[];
};

export type TokenSearchParams = { q: string; chain?: string; limit: number };
export type TokenSearch = (
  params: TokenSearchParams,
  signal: AbortSignal,
) => Promise<TokenResult[]>;

export const TOKEN_SEARCH_DEBOUNCE_MS = 180;
const TOKEN_SEARCH_LIMIT = 8;
const CACHED_QUERIES = 32;

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** The search's rows; a row without a symbol or a deployment is dropped. */
export function parseTokenSearch(value: unknown): TokenResult[] {
  const rows = (value as { results?: unknown } | null)?.results;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw): TokenResult[] => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>;
    const symbol = text(row.symbol);
    const deployments = Array.isArray(row.deployments)
      ? row.deployments.flatMap((entry): TokenDeployment[] => {
          const chain = text(entry?.chain);
          const address = text(entry?.address);
          return chain && address ? [{ chain, address }] : [];
        })
      : [];
    if (!symbol || deployments.length === 0) return [];
    return [
      {
        symbol,
        name: text(row.name),
        icon: text(row.icon) || null,
        deployments,
      },
    ];
  });
}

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

/** `eip155:8453` → "Base"; a Solana cluster → "Solana". */
export function tokenChainLabel(chain: string): string {
  const [namespace, reference = ""] = chain.split(":");
  if (namespace === "solana")
    return /devnet|testnet/u.test(reference) ? "Solana Devnet" : "Solana";
  if (namespace === "eip155") {
    const id = Number(reference);
    const chain = getChainInfo(id);
    if (chain) return chain.name;
    // Portfolio also reads package networks outside the wallet switcher.
    for (const [name, chainId] of PACKAGE_EVM_CHAINS)
      if (chainId === id) return packageChainLabel(name);
    return `Chain ${reference}`;
  }
  return chain;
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

/** Tokens picked on this page, or named by a sent message's hint: an edit
 * or a restored draft shows their `$SYMBOL` as a tag again. */
const remembered = new Map<string, PickerItem>();

export function rememberToken(item: PickerItem): void {
  // This icon cache is shared across messages. Wallets belong to the pick.
  remembered.set(
    item.key,
    item.holdings ? { ...item, holdings: undefined, holding: undefined } : item,
  );
}

export const knownTokenItems = (): PickerItem[] => [...remembered.values()];

/** A remembered token by its id (first deployment), the asset-wide tag
 * first: a host's request to tag it (the Portfolio's token buttons). */
export const knownTokenItem = (id: string): PickerItem | undefined =>
  remembered.get(`token:asset:${id}`) ??
  knownTokenItems().find((item) => item.id === id);

const standalone = new QueryClient();

export function deploymentKey({ chain, address }: TokenDeployment) {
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

/** Reuse the picked row on this page or recover its mark from the registry. */
export function useRegistryToken(symbol: string, deployment?: TokenDeployment) {
  const id = deployment && deploymentKey(deployment);
  const q =
    deployment && deployment.address !== NATIVE
      ? deployment.address
      : symbol || NATIVE;

  const aomi = useAomi();
  const cache = useAomiDisplayCache();
  const { data } = useQuery(
    {
      queryKey: ["token-mark", useHostAsset("/"), q, deployment?.chain],
      queryFn: ({ signal }) =>
        aomi.raw
          .searchTokens(
            { q, chain: deployment?.chain, limit: TOKEN_SEARCH_LIMIT },
            { signal },
          )
          .then(parseTokenSearch),
      staleTime: Infinity,
      retry: false,
    },
    cache?.client ?? standalone,
  );
  const matches = data?.filter(
    (row) =>
      (!symbol || row.symbol.toLowerCase() === symbol.toLowerCase()) &&
      (!id ||
        row.deployments.some((candidate) => deploymentKey(candidate) === id)),
  );
  const match = matches?.length === 1 ? matches[0] : undefined;
  return match;
}
export function tokenItemFromHint(
  hint: Pick<CapabilityHint, "id" | "label" | "deployments" | "holdings">,
  scoped = false,
): PickerItem {
  const key = `token:${scoped ? "" : "asset:"}${hint.id}`;
  const known = remembered.get(key);
  if (known)
    return {
      ...known,
      deployments: hint.deployments ?? known.deployments,
      holdings: hint.holdings,
    };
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
  rememberToken(item);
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
    }, debounceMs);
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

/** `useTokenResults` against the backend's token search. */
export function useTokenSearch(
  query: string | null,
  chain: string | undefined,
): TokenSearchState {
  const aomi = useAomi();
  const search = useCallback<TokenSearch>(
    ({ q, chain, limit }, signal) =>
      aomi.raw
        .searchTokens({ q, chain, limit }, { signal })
        .then(parseTokenSearch),
    [aomi],
  );
  return useTokenResults(query, chain, search);
}
