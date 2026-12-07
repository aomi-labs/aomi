"use client";
import { useCallback, useEffect, useRef, useState, type FC } from "react";
import { getChainInfo } from "@aomi-labs/react";
import type { CapabilityHint, TokenTier } from "@aomi-labs/client";
import { useAomi } from "@/account/transport";
import { TokenIcon } from "@/icons/token-icon";
import { traceIcon } from "@/thread/trace-icons";
import type { StatusTone } from "@/ui/aomi/status-pill";
import type { PickerItem } from "./model";

/** One `/api/tokens/search` row. */
export type TokenResult = {
  chain: string;
  address: string;
  symbol: string;
  name: string;
  decimals: number | null;
  tier: TokenTier;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  lookalike: boolean;
  icon: string | null;
  otherChains: { chain: string; address: string }[];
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
const amount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** The search's rows; a row without a chain, address or symbol is dropped. */
export function parseTokenSearch(value: unknown): TokenResult[] {
  const rows = (value as { results?: unknown } | null)?.results;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((raw): TokenResult[] => {
    if (!raw || typeof raw !== "object") return [];
    const row = raw as Record<string, unknown>;
    const chain = text(row.chain);
    const address = text(row.address);
    const symbol = text(row.symbol);
    if (!chain || !address || !symbol) return [];
    const tier: TokenTier =
      row.tier === "verified" || row.tier === "listed" ? row.tier : "market";
    return [
      {
        chain,
        address,
        symbol,
        name: text(row.name),
        decimals: amount(row.decimals),
        tier,
        marketCapUsd: amount(row.market_cap_usd),
        liquidityUsd: amount(row.liquidity_usd),
        lookalike: row.lookalike === true,
        icon: text(row.icon) || null,
        otherChains: Array.isArray(row.other_chains)
          ? row.other_chains.flatMap((other) =>
              other &&
              typeof other === "object" &&
              typeof other.chain === "string" &&
              typeof other.address === "string"
                ? [{ chain: other.chain, address: other.address }]
                : [],
            )
          : [],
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
  if (namespace === "eip155")
    return getChainInfo(Number(reference))?.name ?? `Chain ${reference}`;
  return chain;
}

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

/** `1_234_000_000` → "$1.2B". */
export const compactUsd = (value: number) => usd.format(value);

/** The row's badge: a lookalike warns above all, else the tier. */
export function tokenBadge(token: Pick<TokenResult, "tier" | "lookalike">): {
  label: string;
  tone: StatusTone;
} {
  if (token.lookalike) return { label: "Lookalike", tone: "danger" };
  return token.tier === "verified"
    ? { label: "Verified", tone: "success" }
    : { label: "Unverified", tone: "warning" };
}

const urlMarks = new Map<string, FC<{ className?: string }>>();

/**
 * The token's mark: a lookalike's is the warning glyph (never the ticker it
 * copies); a registry icon key or URL draws as the trace draws it; anything
 * else, the generic disc with its symbol.
 */
function tokenMark(
  icon: string | null,
  symbol: string,
  lookalike: boolean,
): FC<{ className?: string }> {
  if (lookalike) return traceIcon("glyph:warning");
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

/** A search row as a "$" picker row; its id is `<chain>/<address>`. */
export function tokenPickerItem(token: TokenResult): PickerItem {
  const id = `${token.chain}/${token.address}`;
  return {
    key: `token:${id}`,
    kind: "token",
    id,
    label: token.symbol,
    description: token.name || undefined,
    searchText: `${token.symbol} ${token.name} ${token.address}`,
    tier: token.tier,
    ...(token.lookalike ? { lookalike: true } : {}),
    token,
    Icon: tokenMark(token.icon, token.symbol, token.lookalike),
    ChainMark: traceIcon(`chain:${token.chain}`),
  };
}

/** Tokens picked on this page, or named by a sent message's hint: an edit
 * or a restored draft shows their `$SYMBOL` as a tag again. */
const remembered = new Map<string, PickerItem>();

export function rememberToken(item: PickerItem): void {
  remembered.set(item.key, item);
}

export const knownTokenItems = (): PickerItem[] => [...remembered.values()];

/** A sent message's token hint as a tag: the picked row when this page has
 * it (its mark), else one built from the hint (the generic disc). */
export function tokenItemFromHint(
  hint: Pick<CapabilityHint, "id" | "label" | "tier" | "lookalike">,
): PickerItem {
  const known = remembered.get(`token:${hint.id}`);
  if (known) return known;
  const split = hint.id.indexOf("/");
  const item = tokenPickerItem({
    chain: hint.id.slice(0, split),
    address: hint.id.slice(split + 1),
    symbol: hint.label || "?",
    name: "",
    decimals: null,
    tier: hint.tier ?? "market",
    marketCapUsd: null,
    liquidityUsd: null,
    lookalike: hint.lookalike === true,
    icon: null,
    otherChains: [],
  });
  rememberToken(item);
  return item;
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
          const items = results.map(tokenPickerItem);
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
