"use client";

import { cn } from "@/lib/cn";
import { normalizeSolanaCluster } from "@aomi-labs/client";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { type FC, type ReactNode, useMemo, useState } from "react";
import {
  CaretDownIcon,
  CaretUpDownIcon,
  CaretUpIcon,
  CoinsIcon,
  MagnifyingGlassIcon,
  ReceiptIcon,
  ShieldWarningIcon,
} from "@/icons/ui-icons";
import { explorerUrl } from "../explorer-links";
import {
  asFiniteNumber,
  asRecord,
  asString,
  parseToolResultRecord,
  type ParseResult,
  type ToolUiRendererProps,
} from "./types";

const DEFAULT_VISIBLE_ROWS = 8;
const SEARCH_THRESHOLD = 6;

export type DataTableColumn<Row> = {
  id: string;
  label: string;
  align?: "left" | "right";
  sortValue?: (row: Row) => number | string;
  render: (row: Row) => ReactNode;
};

export type DataTableStat = {
  label: string;
  value: string;
};

export type ToolDataTableProps<Row> = {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  stats?: DataTableStat[];
  notice?: string;
  rows: readonly Row[];
  rowKey: (row: Row, index: number) => string;
  columns: readonly DataTableColumn<Row>[];
  defaultSort?: { columnId: string; direction: "asc" | "desc" };
  searchText?: (row: Row) => string;
  emptyMessage?: string;
  tier?: string;
  toolName?: string;
};

function compareValues(a: number | string, b: number | string): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function ToolDataTable<Row>({
  title,
  subtitle,
  icon,
  stats,
  notice,
  rows,
  rowKey,
  columns,
  defaultSort,
  searchText,
  emptyMessage = "No rows returned.",
  tier = "1b-read",
  toolName,
}: ToolDataTableProps<Row>) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{
    columnId: string;
    direction: "asc" | "desc";
  } | null>(defaultSort ?? null);
  const [expanded, setExpanded] = useState(false);

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed || !searchText) return rows;
    return rows.filter((row) =>
      searchText(row).toLowerCase().includes(trimmed),
    );
  }, [query, rows, searchText]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const col = columns.find((c) => c.id === sort.columnId);
    if (!col?.sortValue) return filtered;
    const getVal = col.sortValue;
    const factor = sort.direction === "asc" ? 1 : -1;
    return [...filtered].sort(
      (left, right) => compareValues(getVal(left), getVal(right)) * factor,
    );
  }, [columns, filtered, sort]);

  const visibleRows =
    expanded || sorted.length <= DEFAULT_VISIBLE_ROWS
      ? sorted
      : sorted.slice(0, DEFAULT_VISIBLE_ROWS);
  const hiddenCount = Math.max(0, sorted.length - visibleRows.length);

  const toggleSort = (columnId: string) => {
    setSort((prev) => {
      if (prev?.columnId !== columnId) return { columnId, direction: "desc" };
      return {
        columnId,
        direction: prev.direction === "desc" ? "asc" : "desc",
      };
    });
  };

  return (
    <div
      data-tier={tier}
      data-tool-ui={toolName}
      className="aui-tool-data-table my-2 overflow-hidden rounded-card border border-aomi-border bg-aomi-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-aomi-border bg-aomi-raised px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {icon ? (
            <span className="shrink-0 text-aomi-muted">{icon}</span>
          ) : null}
          <div className="min-w-0">
            <div className="truncate font-medium text-aomi-fg type-row">
              {title}
            </div>
            {subtitle ? (
              <div className="truncate text-aomi-muted type-meta">
                {subtitle}
              </div>
            ) : null}
          </div>
        </div>

        {stats && stats.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {stats.map((stat) => (
              <span
                key={stat.label}
                className="inline-flex items-center gap-1 rounded-full border border-aomi-border bg-aomi-surface px-2 py-0.5 tabular-nums type-meta"
              >
                <span className="text-aomi-muted">{stat.label}</span>
                <span className="font-medium text-aomi-fg">{stat.value}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {searchText && rows.length >= SEARCH_THRESHOLD ? (
        <div className="flex items-center gap-2 border-b border-aomi-border bg-aomi-surface px-3.5 py-1.5">
          <MagnifyingGlassIcon className="size-3.5 shrink-0 text-aomi-muted" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Filter ${rows.length} rows…`}
            aria-label={`Filter ${title}`}
            className="w-full bg-transparent text-aomi-fg placeholder:text-aomi-muted type-meta outline-none"
          />
        </div>
      ) : null}

      {visibleRows.length === 0 ? (
        <div className="px-3.5 py-4 text-aomi-muted type-meta">
          {query.trim() ? `No matches for “${query.trim()}”.` : emptyMessage}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-aomi-border bg-aomi-raised/50">
                {columns.map((column) => {
                  const sortable = Boolean(column.sortValue);
                  const active = sort?.columnId === column.id;
                  return (
                    <th
                      key={column.id}
                      scope="col"
                      className={cn(
                        "whitespace-nowrap px-3.5 py-2 font-medium text-aomi-muted type-meta",
                        column.align === "right" && "text-right",
                      )}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(column.id)}
                          className={cn(
                            "inline-flex items-center gap-1 transition-colors hover:text-aomi-fg",
                            column.align === "right" && "flex-row-reverse",
                          )}
                        >
                          <span>{column.label}</span>
                          {active ? (
                            sort.direction === "asc" ? (
                              <CaretUpIcon className="size-3" />
                            ) : (
                              <CaretDownIcon className="size-3" />
                            )
                          ) : (
                            <CaretUpDownIcon className="size-3 opacity-60" />
                          )}
                        </button>
                      ) : (
                        column.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, index) => (
                <tr
                  key={rowKey(row, index)}
                  className="border-b border-aomi-border/60 last:border-b-0 hover:bg-aomi-raised/40"
                >
                  {columns.map((column) => (
                    <td
                      key={column.id}
                      className={cn(
                        "px-3.5 py-2 text-aomi-fg type-meta",
                        column.align === "right" && "text-right tabular-nums",
                      )}
                    >
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(hiddenCount > 0 || expanded || notice) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-aomi-border bg-aomi-raised/40 px-3.5 py-2 type-meta">
          <span className="text-aomi-muted">{notice ?? ""}</span>
          {sorted.length > DEFAULT_VISIBLE_ROWS ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="font-medium text-aomi-fg hover:underline"
            >
              {expanded
                ? `Show top ${DEFAULT_VISIBLE_ROWS}`
                : `Show all ${sorted.length} rows`}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

// =============================================================================
// Formatting helpers
// =============================================================================

function shortId(value: string, head = 6, tail = 4): string {
  if (value.length <= head + tail + 2) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function formatUsd(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  if (value > 0 && value < 0.01) return "<$0.01";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: value >= 1000 ? 0 : 2,
  }).format(value);
}

function formatBalance(raw: string | undefined): string {
  if (!raw) return "—";
  const num = Number(raw);
  if (!Number.isFinite(num)) return raw;
  if (num === 0) return "0";
  if (Math.abs(num) >= 1000) {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(
      num,
    );
  }
  const [intPart, fracPart] = raw.split(".");
  if (!fracPart) return intPart;
  return `${intPart}.${fracPart.slice(0, 6).replace(/0+$/, "")}`.replace(
    /\.$/,
    "",
  );
}

function formatShortTime(iso: string | undefined): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const KNOWN_SOLANA_SYMBOLS: Record<string, string> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  So11111111111111111111111111111111111111112: "SOL",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
};

// =============================================================================
// 1. EVM Token Holdings (`evm_get_token_holdings`)
// =============================================================================

export type EvmHoldingRow = {
  id: string;
  symbol: string;
  name?: string;
  tokenAddress: string;
  chainId?: number;
  chainName?: string;
  balance: string;
  balanceNum: number;
  priceUsd?: number;
  valueUsd?: number;
};

export type EvmHoldingsData = {
  holder?: string;
  multiChain: boolean;
  chainLabel?: string;
  rows: EvmHoldingRow[];
  totalUsd: number;
  hasPricedRows: boolean;
  notice?: string;
};

function extractEvmHoldingRow(
  item: Record<string, unknown>,
  chainId: number | undefined,
  chainName: string | undefined,
  index: number,
): EvmHoldingRow | null {
  const tokenAddress = asString(item.token_address) ?? "";
  const balance = asString(item.balance) ?? asString(item.balance_raw);
  if (!balance) return null;
  const symbol =
    asString(item.symbol)?.trim() ||
    (tokenAddress ? shortId(tokenAddress) : "Unknown");
  const name = asString(item.name)?.trim();
  const priceUsd = asFiniteNumber(item.price_usd);
  const valueUsd = asFiniteNumber(item.value_usd);
  return {
    id: `${chainId ?? "evm"}:${tokenAddress || symbol}:${index}`,
    symbol,
    name: name && name !== symbol ? name : undefined,
    tokenAddress,
    chainId,
    chainName,
    balance,
    balanceNum: asFiniteNumber(balance) ?? 0,
    priceUsd,
    valueUsd,
  };
}

export function parseEvmHoldings(
  part: ToolCallMessagePart,
): ParseResult<EvmHoldingsData> {
  const result = parseToolResultRecord(part);
  if (!result) return { success: false };

  const rows: EvmHoldingRow[] = [];
  let multiChain = false;
  let chainLabel: string | undefined;
  let holder = asString(result.holder);
  let flaggedHidden = 0;

  if (Array.isArray(result.items)) {
    const chainId = asFiniteNumber(result.chain_id);
    const chainName = asString(result.chain_name);
    chainLabel = chainName;
    result.items.forEach((raw, idx) => {
      const rec = asRecord(raw);
      if (!rec) return;
      const row = extractEvmHoldingRow(rec, chainId, chainName, idx);
      if (row) rows.push(row);
    });
    const hidden = asRecord(result.hidden);
    flaggedHidden += asFiniteNumber(hidden?.flagged) ?? 0;
  } else if (Array.isArray(result.chains)) {
    multiChain = true;
    const names = new Set<string>();
    result.chains.forEach((chainRaw) => {
      const chain = asRecord(chainRaw);
      if (!chain) return;
      const holdings = asRecord(chain.holdings);
      if (!holdings || !Array.isArray(holdings.items)) return;
      const chainId =
        asFiniteNumber(holdings.chain_id) ?? asFiniteNumber(chain.chain_id);
      const chainName =
        asString(holdings.chain_name) ?? asString(chain.chain_name);
      if (!holder) holder = asString(holdings.holder);
      if (chainName) names.add(chainName);
      const hidden = asRecord(holdings.hidden);
      flaggedHidden += asFiniteNumber(hidden?.flagged) ?? 0;
      holdings.items.forEach((raw, idx) => {
        const rec = asRecord(raw);
        if (!rec) return;
        const row = extractEvmHoldingRow(rec, chainId, chainName, idx);
        if (row) rows.push(row);
      });
    });
    if (names.size > 0) {
      chainLabel =
        names.size <= 3 ? [...names].join(", ") : `${names.size} chains`;
    }
  } else {
    return { success: false };
  }

  if (rows.length === 0) return { success: false };

  let totalUsd = 0;
  let hasPricedRows = false;
  for (const row of rows) {
    if (row.valueUsd !== undefined) {
      totalUsd += row.valueUsd;
      hasPricedRows = true;
    }
  }

  const notice =
    flaggedHidden > 0
      ? `${flaggedHidden} flagged ${flaggedHidden === 1 ? "token" : "tokens"} hidden`
      : undefined;

  return {
    success: true,
    data: {
      holder,
      multiChain,
      chainLabel,
      rows,
      totalUsd,
      hasPricedRows,
      notice,
    },
  };
}

export const EvmTokenHoldingsTable: FC<ToolUiRendererProps<EvmHoldingsData>> = ({
  data,
}) => {
  const columns: DataTableColumn<EvmHoldingRow>[] = [
    {
      id: "token",
      label: "Token",
      sortValue: (row) => row.symbol,
      render: (row) => {
        const href =
          row.chainId !== undefined && row.tokenAddress
            ? explorerUrl(row.chainId, "token", row.tokenAddress)
            : null;
        return (
          <div className="flex flex-col">
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-aomi-fg hover:underline"
              >
                {row.symbol}
              </a>
            ) : (
              <span className="font-medium text-aomi-fg">{row.symbol}</span>
            )}
            {row.name ? (
              <span className="text-aomi-muted text-[11px]">{row.name}</span>
            ) : null}
          </div>
        );
      },
    },
    ...(data.multiChain
      ? [
          {
            id: "chain",
            label: "Chain",
            sortValue: (row: EvmHoldingRow) => row.chainName ?? "",
            render: (row: EvmHoldingRow) => (
              <span className="text-aomi-muted">{row.chainName ?? "—"}</span>
            ),
          },
        ]
      : []),
    {
      id: "balance",
      label: "Balance",
      align: "right",
      sortValue: (row) => row.balanceNum,
      render: (row) => formatBalance(row.balance),
    },
    {
      id: "price",
      label: "Price",
      align: "right",
      sortValue: (row) => row.priceUsd ?? -1,
      render: (row) => (
        <span className="text-aomi-muted">{formatUsd(row.priceUsd)}</span>
      ),
    },
    {
      id: "value",
      label: "Value",
      align: "right",
      sortValue: (row) => row.valueUsd ?? -1,
      render: (row) => (
        <span className="font-medium">{formatUsd(row.valueUsd)}</span>
      ),
    },
  ];

  const stats: DataTableStat[] = [
    { label: "Tokens", value: String(data.rows.length) },
    ...(data.hasPricedRows
      ? [{ label: "Total", value: formatUsd(data.totalUsd) }]
      : []),
  ];

  return (
    <ToolDataTable
      title="Token holdings"
      subtitle={[data.chainLabel, data.holder ? shortId(data.holder) : undefined]
        .filter(Boolean)
        .join(" · ")}
      icon={<CoinsIcon className="size-4" />}
      stats={stats}
      notice={data.notice}
      rows={data.rows}
      rowKey={(row) => row.id}
      columns={columns}
      defaultSort={{
        columnId: data.hasPricedRows ? "value" : "balance",
        direction: "desc",
      }}
      searchText={(row) =>
        `${row.symbol} ${row.name ?? ""} ${row.chainName ?? ""} ${row.tokenAddress}`
      }
      toolName="evm_get_token_holdings"
    />
  );
};

// =============================================================================
// 2. Solana Token Holdings (`svm_get_token_holdings`)
// =============================================================================

export type SvmHoldingRow = {
  id: string;
  symbol: string;
  mint: string;
  amount: string;
  amountNum: number;
};

export type SvmHoldingsData = {
  owner: string;
  cluster: "solana:mainnet" | "solana:devnet" | "solana:testnet";
  rows: SvmHoldingRow[];
};

export function parseSvmHoldings(
  part: ToolCallMessagePart,
): ParseResult<SvmHoldingsData> {
  const result = parseToolResultRecord(part);
  if (!result) return { success: false };
  const owner = asString(result.owner);
  if (!owner) return { success: false };

  const cluster =
    normalizeSolanaCluster(result.cluster ?? "solana:mainnet") ??
    "solana:mainnet";
  const isMainnet = cluster === "solana:mainnet";
  const rows: SvmHoldingRow[] = [];

  const pushEntry = (
    mint: string | undefined,
    amount: string | undefined,
    explicitSymbol: string | undefined,
    index: number,
  ) => {
    if (!mint || !amount) return;
    const symbol =
      explicitSymbol?.trim() ||
      (isMainnet ? KNOWN_SOLANA_SYMBOLS[mint] : undefined) ||
      shortId(mint, 4, 4);
    rows.push({
      id: `${mint}:${index}`,
      symbol,
      mint,
      amount,
      amountNum: asFiniteNumber(amount) ?? 0,
    });
  };

  if (Array.isArray(result.holdings)) {
    result.holdings.forEach((raw, idx) => {
      const rec = asRecord(raw);
      if (!rec) return;
      const amount =
        asString(rec.ui_amount_string) ??
        asString(rec.uiAmountString) ??
        (typeof rec.uiAmount === "number" ? String(rec.uiAmount) : undefined);
      pushEntry(asString(rec.mint), amount, asString(rec.symbol), idx);
    });
  }

  if (rows.length === 0) {
    const accountsFrom = (value: unknown): unknown[] => {
      const rec = asRecord(value);
      return Array.isArray(rec?.accounts) ? rec.accounts : [];
    };
    const rawAccounts = [
      ...(Array.isArray(result.accounts) ? result.accounts : []),
      ...accountsFrom(result.token_program),
      ...accountsFrom(result.token_2022_program),
    ];
    rawAccounts.forEach((raw, idx) => {
      const info = asRecord(
        asRecord(asRecord(asRecord(raw)?.account)?.data)?.parsed,
      )?.info;
      const infoRec = asRecord(info);
      const tokenAmount = asRecord(infoRec?.tokenAmount);
      const amount =
        asString(tokenAmount?.uiAmountString) ??
        (typeof tokenAmount?.uiAmount === "number"
          ? String(tokenAmount.uiAmount)
          : undefined);
      pushEntry(asString(infoRec?.mint), amount, undefined, idx);
    });
  }

  if (rows.length === 0) return { success: false };

  return { success: true, data: { owner, cluster, rows } };
}

export const SvmTokenHoldingsTable: FC<ToolUiRendererProps<SvmHoldingsData>> = ({
  data,
}) => {
  const columns: DataTableColumn<SvmHoldingRow>[] = [
    {
      id: "token",
      label: "Token",
      sortValue: (row) => row.symbol,
      render: (row) => {
        const href = explorerUrl(data.cluster, "token", row.mint);
        return href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-aomi-fg hover:underline"
          >
            {row.symbol}
          </a>
        ) : (
          <span className="font-medium text-aomi-fg">{row.symbol}</span>
        );
      },
    },
    {
      id: "mint",
      label: "Mint",
      render: (row) => (
        <span className="font-mono text-aomi-muted">
          {shortId(row.mint, 6, 4)}
        </span>
      ),
    },
    {
      id: "balance",
      label: "Balance",
      align: "right",
      sortValue: (row) => row.amountNum,
      render: (row) => (
        <span className="font-medium">{formatBalance(row.amount)}</span>
      ),
    },
  ];

  const clusterLabel =
    data.cluster === "solana:devnet"
      ? "Solana Devnet"
      : data.cluster === "solana:testnet"
        ? "Solana Testnet"
        : "Solana";

  return (
    <ToolDataTable
      title="Solana token holdings"
      subtitle={`${clusterLabel} · ${shortId(data.owner)}`}
      icon={<CoinsIcon className="size-4" />}
      stats={[{ label: "Tokens", value: String(data.rows.length) }]}
      rows={data.rows}
      rowKey={(row) => row.id}
      columns={columns}
      defaultSort={{ columnId: "balance", direction: "desc" }}
      searchText={(row) => `${row.symbol} ${row.mint}`}
      toolName="svm_get_token_holdings"
    />
  );
};

// =============================================================================
// 3. Transaction History (`list_transactions`)
// =============================================================================

export type TransactionRow = {
  id: string;
  chain: string;
  chainId?: number;
  hash: string;
  time?: string;
  timeMs: number;
  movement: string;
  status?: string;
};

export type TransactionsData = {
  rows: TransactionRow[];
  notice?: string;
};

export function parseTransactionsList(
  part: ToolCallMessagePart,
): ParseResult<TransactionsData> {
  const result = parseToolResultRecord(part);
  if (!result || !Array.isArray(result.transactions)) {
    return { success: false };
  }

  const rows: TransactionRow[] = [];
  result.transactions.forEach((raw, idx) => {
    const rec = asRecord(raw);
    if (!rec) return;
    const hash =
      asString(rec.transaction_hash) ??
      asString(rec.signature) ??
      asString(rec.hash);
    if (!hash) return;
    const chain = asString(rec.chain) ?? asString(rec.chain_name) ?? "—";
    const chainId = asFiniteNumber(rec.chain_id);
    const time = asString(rec.time) ?? asString(rec.timestamp);
    const timeMs = time ? Date.parse(time) || 0 : 0;
    const movesRaw = Array.isArray(rec.moves)
      ? rec.moves
      : Array.isArray(asRecord(rec.effects)?.balance_changes)
        ? (asRecord(rec.effects)?.balance_changes as unknown[])
        : [];
    const formattedMoves = movesRaw
      .map((move) => {
        const m = asRecord(move);
        const amt = asString(m?.amount);
        if (!m || !amt) return null;
        const sign = m.direction === "out" ? "−" : "+";
        const sym = asString(m.symbol);
        return `${sign}${formatBalance(amt)}${sym ? ` ${sym}` : ""}`;
      })
      .filter((entry): entry is string => Boolean(entry));

    rows.push({
      id: `${chain}:${hash}:${idx}`,
      chain,
      chainId,
      hash,
      time,
      timeMs,
      movement: formattedMoves.slice(0, 2).join(", ") || "—",
      status: asString(rec.status),
    });
  });

  if (rows.length === 0) return { success: false };

  const hiddenSpam = asFiniteNumber(result.hidden_spam) ?? 0;
  const notice =
    hiddenSpam > 0
      ? `${hiddenSpam} spam ${hiddenSpam === 1 ? "transaction" : "transactions"} hidden`
      : undefined;

  return { success: true, data: { rows, notice } };
}

export const TransactionsDataTable: FC<ToolUiRendererProps<TransactionsData>> = ({
  data,
}) => {
  const columns: DataTableColumn<TransactionRow>[] = [
    {
      id: "time",
      label: "Time",
      sortValue: (row) => row.timeMs,
      render: (row) => (
        <span className="whitespace-nowrap text-aomi-muted">
          {formatShortTime(row.time)}
        </span>
      ),
    },
    {
      id: "chain",
      label: "Chain",
      sortValue: (row) => row.chain,
      render: (row) => <span className="capitalize">{row.chain}</span>,
    },
    {
      id: "movement",
      label: "Movement",
      render: (row) => (
        <span className="font-medium tabular-nums">{row.movement}</span>
      ),
    },
    {
      id: "tx",
      label: "Transaction",
      align: "right",
      render: (row) => {
        const isSolana = row.chain.toLowerCase().includes("solana");
        const href =
          row.chainId !== undefined
            ? explorerUrl(row.chainId, "tx", row.hash)
            : isSolana
              ? explorerUrl("solana:mainnet", "tx", row.hash)
              : null;
        return href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-aomi-muted hover:text-aomi-fg hover:underline"
          >
            {shortId(row.hash)}
          </a>
        ) : (
          <span className="font-mono text-aomi-muted">
            {shortId(row.hash)}
          </span>
        );
      },
    },
  ];

  return (
    <ToolDataTable
      title="Transactions"
      icon={<ReceiptIcon className="size-4" />}
      stats={[{ label: "Shown", value: String(data.rows.length) }]}
      notice={data.notice}
      rows={data.rows}
      rowKey={(row) => row.id}
      columns={columns}
      defaultSort={{ columnId: "time", direction: "desc" }}
      searchText={(row) => `${row.chain} ${row.movement} ${row.hash}`}
      toolName="list_transactions"
    />
  );
};

// =============================================================================
// 4. Token Approvals (`review_approvals` / `evm_get_token_approvals`)
// =============================================================================

export type ApprovalRow = {
  id: string;
  token: string;
  tokenAddress?: string;
  spender: string;
  spenderLabel: string;
  allowance: string;
  unlimited: boolean;
  chainId?: number;
  chainName?: string;
};

export type ApprovalsData = {
  rows: ApprovalRow[];
  unlimitedCount: number;
};

export function parseApprovalsList(
  part: ToolCallMessagePart,
): ParseResult<ApprovalsData> {
  const result = parseToolResultRecord(part);
  if (!result) return { success: false };

  const list = Array.isArray(result.approvals)
    ? result.approvals
    : Array.isArray(result.items)
      ? result.items
      : null;
  if (!list) return { success: false };

  const rows: ApprovalRow[] = [];
  list.forEach((raw, idx) => {
    const rec = asRecord(raw);
    if (!rec) return;
    const spender = asString(rec.spender) ?? asString(rec.spender_address);
    const tokenAddress = asString(rec.token_address) ?? asString(rec.token);
    const token = asString(rec.symbol) ?? asString(rec.token_symbol) ?? tokenAddress;
    if (!spender || !token) return;
    const rawAllowance =
      asString(rec.allowance) ??
      asString(rec.amount) ??
      asString(rec.formatted_allowance) ??
      "—";
    const unlimited =
      rec.unlimited === true ||
      rec.is_unlimited === true ||
      /unlimited|infinite|max/i.test(rawAllowance);
    rows.push({
      id: `${token}:${spender}:${idx}`,
      token,
      tokenAddress,
      spender,
      spenderLabel:
        asString(rec.spender_name) ?? asString(rec.protocol) ?? shortId(spender),
      allowance: unlimited ? "Unlimited" : formatBalance(rawAllowance),
      unlimited,
      chainId: asFiniteNumber(rec.chain_id) ?? asFiniteNumber(result.chain_id),
      chainName: asString(rec.chain_name) ?? asString(result.chain_name),
    });
  });

  if (rows.length === 0) return { success: false };

  return {
    success: true,
    data: {
      rows,
      unlimitedCount: rows.filter((r) => r.unlimited).length,
    },
  };
}

export const ApprovalsDataTable: FC<ToolUiRendererProps<ApprovalsData>> = ({
  data,
}) => {
  const hasChain = data.rows.some((r) => Boolean(r.chainName));
  const columns: DataTableColumn<ApprovalRow>[] = [
    {
      id: "token",
      label: "Token",
      sortValue: (row) => row.token,
      render: (row) => <span className="font-medium">{row.token}</span>,
    },
    ...(hasChain
      ? [
          {
            id: "chain",
            label: "Chain",
            sortValue: (row: ApprovalRow) => row.chainName ?? "",
            render: (row: ApprovalRow) => (
              <span className="text-aomi-muted">{row.chainName ?? "—"}</span>
            ),
          },
        ]
      : []),
    {
      id: "spender",
      label: "Spender",
      sortValue: (row) => row.spenderLabel,
      render: (row) => {
        const href =
          row.chainId !== undefined
            ? explorerUrl(row.chainId, "address", row.spender)
            : null;
        return href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="text-aomi-fg hover:underline"
          >
            {row.spenderLabel}
          </a>
        ) : (
          <span>{row.spenderLabel}</span>
        );
      },
    },
    {
      id: "allowance",
      label: "Allowance",
      align: "right",
      sortValue: (row) => (row.unlimited ? Number.POSITIVE_INFINITY : Number(row.allowance) || 0),
      render: (row) =>
        row.unlimited ? (
          <span className="inline-flex items-center rounded-full border border-aomi-danger/40 bg-aomi-danger/10 px-2 py-0.5 font-medium text-aomi-danger text-[11px]">
            Unlimited
          </span>
        ) : (
          <span>{row.allowance}</span>
        ),
    },
  ];

  const stats: DataTableStat[] = [
    { label: "Active", value: String(data.rows.length) },
    ...(data.unlimitedCount > 0
      ? [{ label: "Unlimited", value: String(data.unlimitedCount) }]
      : []),
  ];

  return (
    <ToolDataTable
      title="Token approvals"
      icon={<ShieldWarningIcon className="size-4" />}
      stats={stats}
      rows={data.rows}
      rowKey={(row) => row.id}
      columns={columns}
      defaultSort={{ columnId: "allowance", direction: "desc" }}
      searchText={(row) =>
        `${row.token} ${row.spenderLabel} ${row.spender} ${row.chainName ?? ""}`
      }
      toolName="review_approvals"
    />
  );
};
