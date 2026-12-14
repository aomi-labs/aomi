"use client";

import {
  normalizeSolanaCluster,
  shortAddress,
  type SvmCluster,
} from "@aomi-labs/client";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { type ReactNode, useState } from "react";
import { cn } from "@/lib/cn";
import { Input } from "@/ui/input";
import { dataTable } from "@/ui/aomi/data-table";
import { AomiButton } from "@/ui/aomi/button";
import { StatusPill } from "@/ui/aomi/status-pill";
import {
  assetFallback,
  formatAssetAmount,
} from "@/sidebar/activity/presentation";
import { getDefaultSvmNetworkLabel } from "@/wallet/catalog/svm-networks";
import { explorerUrl, type IdentifierKind } from "../explorer-links";
import { ToolCard } from "./tool-card";
import {
  asFiniteNumber,
  asRecord,
  asString,
  parseToolResultRecord,
} from "./types";

type Cell = { value: string | number; display?: ReactNode; search?: string };
type Row = Record<string, Cell>;
type TableData = {
  toolName: string;
  title: string;
  summary?: ReactNode;
  notice?: string;
  rows: Row[];
  defaultSort: string;
};

function records(input: unknown) {
  return Array.isArray(input)
    ? input.map(asRecord).filter((row) => row !== null)
    : [];
}

function link(
  chain: number | SvmCluster | undefined,
  kind: IdentifierKind,
  id: string,
  label = shortAddress(id),
  name?: string,
): Cell {
  const href = chain && explorerUrl(chain, kind, id);
  return {
    value: label,
    search: [label, name, id].join(" "),
    display: (
      <>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-medium hover:underline"
          >
            {label}
          </a>
        ) : (
          label
        )}
        {name && name !== label && (
          <span className="text-aomi-muted type-label block">{name}</span>
        )}
      </>
    ),
  };
}

function amount(value: string): Cell {
  return { value, display: <span title={value}>{shortAmount(value)}</span> };
}

function usd(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return "—";
  if (value > 0 && value < 0.01) return "<$0.01";
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: value >= 1000 ? 0 : 2,
  });
}

const mainnetSymbols: Record<string, string> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  So11111111111111111111111111111111111111112: "SOL",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
};

function evmHoldings(result: Record<string, unknown>) {
  const rows: Row[] = [];
  const multi = Array.isArray(result.chains);
  let flagged = 0;
  let total: number | undefined;
  let partial = result.complete === false;
  let holder = asString(result.holder);
  for (const chain of multi ? records(result.chains) : [result]) {
    const holdings = multi ? asRecord(chain.holdings) : chain;
    if (!holdings || holdings.complete === false || holdings.next_cursor)
      partial = true;
    if (!holdings) continue;
    const chainId = asFiniteNumber(holdings.chain_id ?? chain.chain_id);
    holder ||= asString(holdings.holder);
    flagged += asFiniteNumber(asRecord(holdings.hidden)?.flagged) ?? 0;
    for (const item of records(holdings.items)) {
      const raw = asString(item.balance_raw);
      const decimals = asFiniteNumber(item.decimals);
      const balance =
        asString(item.balance) ||
        (raw &&
        decimals !== undefined &&
        Number.isInteger(decimals) &&
        decimals >= 0 &&
        decimals <= 255
          ? formatAssetAmount(raw, decimals)
          : undefined);
      if (!balance && !raw) continue;
      const address = asString(item.token_address) ?? "";
      const symbol = asString(item.symbol)?.trim() || assetFallback(address);
      const price = asFiniteNumber(item.price_usd);
      const value = asFiniteNumber(item.value_usd);
      if (value === undefined) partial = true;
      else total = (total ?? 0) + value;
      rows.push({
        Token: link(chainId, "token", address, symbol, asString(item.name)),
        ...(multi && {
          Chain: {
            value: asString(holdings.chain_name ?? chain.chain_name) ?? "—",
          },
        }),
        Balance: balance
          ? amount(balance)
          : { value: -1, display: `${raw} raw` },
        Price: { value: price ?? -1, display: usd(price) },
        Value: { value: value ?? -1, display: usd(value) },
      });
    }
  }
  return {
    rows,
    title: "Token holdings",
    summary: (
      <>
        {total !== undefined && (
          <span className="font-medium">
            {partial ? "Priced subtotal" : "Total"} {usd(total)}
          </span>
        )}
        <span className="text-aomi-muted">
          {[
            !multi && asString(result.chain_name),
            holder && shortAddress(holder),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </>
    ),
    notice:
      flagged > 0
        ? `${flagged} flagged ${flagged === 1 ? "token" : "tokens"} hidden`
        : undefined,
    defaultSort: total === undefined ? "Balance" : "Value",
  };
}

function svmHoldings(result: Record<string, unknown>) {
  const rows: Row[] = [];
  const owner = asString(result.owner);
  if (!owner) return null;
  const cluster = normalizeSolanaCluster(result.cluster ?? "solana:mainnet");
  if (!cluster) return null;
  const holdings = records(result.holdings);
  if (!holdings.length) {
    for (const program of [
      result,
      result.token_program,
      result.token_2022_program,
    ]) {
      for (const { account } of records(asRecord(program)?.accounts)) {
        const data = asRecord(asRecord(account)?.data);
        const info = asRecord(asRecord(data?.parsed)?.info);
        if (info)
          holdings.push({ mint: info.mint, ...asRecord(info.tokenAmount) });
      }
    }
  }
  for (const item of holdings) {
    const mint = asString(item.mint);
    const balance =
      asString(item.ui_amount_string ?? item.uiAmountString) ??
      (typeof item.uiAmount === "number" ? String(item.uiAmount) : undefined);
    if (!mint || !balance) continue;
    const symbol =
      asString(item.symbol)?.trim() ||
      (item.symbol === undefined &&
        cluster === "solana:mainnet" &&
        Object.hasOwn(mainnetSymbols, mint) &&
        mainnetSymbols[mint]) ||
      assetFallback(mint);
    rows.push({
      Token: link(cluster, "token", mint, symbol),
      Mint: { value: mint, display: shortAddress(mint) },
      Balance: amount(balance),
    });
  }
  return {
    rows,
    title: "Solana token holdings",
    summary: (
      <span className="text-aomi-muted">
        {getDefaultSvmNetworkLabel(cluster)} · {shortAddress(owner)}
      </span>
    ),
    defaultSort: "Balance",
  };
}

function transactions(result: Record<string, unknown>) {
  const rows: Row[] = [];
  for (const tx of records(result.transactions)) {
    const hash =
      asString(tx.transaction_hash) ??
      asString(tx.signature) ??
      asString(tx.hash);
    if (!hash) continue;
    const chain = asString(tx.chain) ?? asString(tx.chain_name) ?? "—";
    const network =
      asFiniteNumber(tx.chain_id) ??
      normalizeSolanaCluster(tx.cluster ?? chain);
    const time = asString(tx.time ?? tx.timestamp) ?? "";
    const ms = Date.parse(time);
    const moves = records(
      tx.moves ?? asRecord(tx.effects)?.balance_changes,
    ).flatMap((move) => {
      const value = asString(move.amount);
      if (!value) return [];
      const sign =
        move.direction === "out" ? "−" : move.direction === "in" ? "+" : "";
      const amount = sign ? sign + value.replace(/^[+-]/, "") : value;
      return [`${amount} ${asString(move.symbol) ?? ""}`.trim()];
    });
    rows.push({
      Time: {
        value: ms || 0,
        display: Number.isFinite(ms)
          ? new Date(ms).toLocaleString(undefined, {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })
          : time || "—",
      },
      Chain: { value: chain },
      Movement: { value: moves.join(", ") || "—" },
      Transaction: link(network, "tx", hash),
    });
  }
  const spam = asFiniteNumber(result.hidden_spam) ?? 0;
  return {
    rows,
    title: "Transactions",
    notice:
      spam > 0
        ? `${spam} spam ${spam === 1 ? "transaction" : "transactions"} hidden`
        : undefined,
    defaultSort: "Time",
  };
}

function approvals(result: Record<string, unknown>) {
  const rows: Row[] = [];
  const recordsToShow = records(result.approvals ?? result.items);
  const hasChain =
    Boolean(result.chain_name) || recordsToShow.some((row) => row.chain_name);
  let unlimited = 0;
  for (const item of recordsToShow) {
    const spender = asString(item.spender ?? item.spender_address);
    const token = asString(
      item.symbol ?? item.token_symbol ?? item.token_address ?? item.token,
    );
    if (!spender || !token) continue;
    const allowance =
      asString(item.formatted_allowance ?? item.allowance ?? item.amount) ??
      "—";
    const isUnlimited =
      item.unlimited === true ||
      item.is_unlimited === true ||
      /^(unlimited|infinite|max)$/i.test(allowance);
    if (isUnlimited) unlimited++;
    rows.push({
      Token: { value: token },
      ...(hasChain && {
        Chain: {
          value: asString(item.chain_name ?? result.chain_name) ?? "—",
        },
      }),
      Spender: link(
        asFiniteNumber(item.chain_id ?? result.chain_id),
        "address",
        spender,
        asString(item.spender_name ?? item.protocol),
      ),
      Allowance: isUnlimited
        ? {
            value: Infinity,
            display: <StatusPill tone="danger">Unlimited</StatusPill>,
          }
        : amount(allowance),
    });
  }
  return {
    rows,
    title: "Token approvals",
    summary: unlimited > 0 && `${unlimited} unlimited`,
    defaultSort: "Allowance",
  };
}

const readers = new Map<
  string,
  (result: Record<string, unknown>) => Omit<TableData, "toolName"> | null
>([
  ["evm_get_token_holdings", evmHoldings],
  ["svm_get_token_holdings", svmHoldings],
  ["list_transactions", transactions],
  ["review_approvals", approvals],
  ["evm_get_token_approvals", approvals],
  ["get_token_approvals", approvals],
]);

export function parseTable(part: ToolCallMessagePart): TableData | null {
  const { toolName } = part;
  const read = readers.get(toolName);
  if (!read) return null;
  const result = parseToolResultRecord(part);
  const table = result && read(result);
  return table?.rows.length ? { ...table, toolName } : null;
}

// Token units can exceed Number's precision in either direction.
function compare(a: string | number, b: string | number) {
  if (typeof a === "number" || typeof b === "number")
    return Number(a) - Number(b);
  if (/^\d+(\.\d+)?$/.test(a) && /^\d+(\.\d+)?$/.test(b)) {
    const [left, x = ""] = a.split(".");
    const [right, y = ""] = b.split(".");
    return (
      left.localeCompare(right, "en", { numeric: true }) ||
      x.padEnd(y.length, "0").localeCompare(y.padEnd(x.length, "0"))
    );
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

export function ToolDataTable({ data }: { data: TableData }) {
  const { rows, title, summary, notice, toolName } = data;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState({
    label: data.defaultSort,
    ascending: false,
  });
  const [expanded, setExpanded] = useState(false);
  const columns = Object.keys(rows[0]);
  const sortBy = columns.includes(sort.label) ? sort.label : data.defaultSort;
  const term = query.trim().toLowerCase();
  const sorted = rows
    .filter(
      (row) =>
        !term ||
        Object.values(row).some((cell) =>
          String(cell.search ?? cell.value)
            .toLowerCase()
            .includes(term),
        ),
    )
    .sort(
      (a, b) =>
        compare(a[sortBy].value, b[sortBy].value) * (sort.ascending ? 1 : -1),
    );
  const visible = expanded ? sorted : sorted.slice(0, 8);
  const right = (label: string) =>
    ["Balance", "Price", "Value", "Allowance"].includes(label) &&
    "text-right tabular-nums";
  return (
    <ToolCard
      data-tool-ui={toolName}
      title={
        <>
          {title}{" "}
          <span className="text-aomi-muted font-normal tabular-nums">
            {rows.length}
          </span>
        </>
      }
      aside={
        rows.length >= 6 && (
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label={`Filter ${title}`}
            className="bg-aomi-hover h-8 w-40 shadow-none"
          />
        )
      }
      footer={
        <>
          <span className="mr-auto flex flex-wrap gap-x-3 tabular-nums">
            {summary}
            {notice && <span className="text-aomi-muted">{notice}</span>}
          </span>
          {sorted.length > 8 && (
            <AomiButton
              variant="ghost"
              size="sm"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "Show top 8" : `Show all ${sorted.length}`}
            </AomiButton>
          )}
        </>
      }
    >
      <div className="overflow-x-auto">
        <table className={dataTable.table} aria-label={title}>
          <thead className={cn(dataTable.head, "border-aomi-border border-t")}>
            <tr>
              {columns.map((label) => {
                const active = sortBy === label;
                return (
                  <th
                    key={label}
                    scope="col"
                    aria-sort={
                      active
                        ? sort.ascending
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                    className={cn(dataTable.th, "px-5", right(label))}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSort({ label, ascending: active && !sort.ascending })
                      }
                      className="hover:text-aomi-fg"
                    >
                      {label}{" "}
                      {active && (
                        <span aria-hidden>{sort.ascending ? "↑" : "↓"}</span>
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={dataTable.body}>
            {visible.map((row, index) => (
              <tr key={index} className="hover:bg-aomi-hover transition-colors">
                {columns.map((label) => (
                  <td key={label} className={cn("px-5 py-3", right(label))}>
                    {row[label].display ?? row[label].value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length && (
        <p className="text-aomi-muted px-5 py-3">
          No matches for “{query.trim()}”.
        </p>
      )}
    </ToolCard>
  );
}

const SHORT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

/**
 * An amount as a pill shows it: `14150730.625254 USDC` reads `14.15M USDC`.
 * Display only; the exact text stays on hover. Never rounds to zero.
 */
function shortAmount(label: string): string {
  const match =
    /^([<>~≈]?\s?[-+]?\$?)(\d[\d,]*)(\.\d+)?(\s+[A-Za-z][\w.+-]*|%)?$/.exec(
      label,
    );
  if (!match) return label;
  const [, lead = "", whole = "", fraction = "", unit = ""] = match;
  const value = Number(whole.replaceAll(",", "") + fraction);
  // Plain counts, years and ids stay as written.
  if (!Number.isFinite(value) || (!fraction && value < 1e6)) return label;
  if (!fraction && !unit && !lead) return label;
  const text =
    value >= 1e6
      ? SHORT.format(value)
      : value >= 1_000
        ? value.toLocaleString("en-US", { maximumFractionDigits: 2 })
        : value >= 1
          ? value.toLocaleString("en-US", { maximumFractionDigits: 4 })
          : value === 0
            ? "0"
            : value < 1e-9
              ? value.toExponential(2)
              : value.toLocaleString("en-US", { maximumSignificantDigits: 4 });
  return `${lead}${text}${unit}`;
}
