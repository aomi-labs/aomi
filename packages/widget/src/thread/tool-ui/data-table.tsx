"use client";

import { cn } from "@/lib/cn";
import { normalizeSolanaCluster, type SvmCluster } from "@aomi-labs/client";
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
import { explorerUrl, type IdentifierKind } from "../explorer-links";
import {
  asFiniteNumber,
  asRecord,
  asString,
  parseToolResultRecord,
  type ParseResult,
  type ToolUiRendererProps,
} from "./types";

const DEFAULT_VISIBLE_ROWS = 8;

type Column<Row> = {
  label: string;
  align?: "left" | "right";
  sortValue?: (row: Row) => number | string;
  render: (row: Row) => ReactNode;
};

type TableProps<Row> = {
  title: string;
  subtitle?: string;
  icon: ReactNode;
  stats: Record<string, string | number>;
  notice?: string;
  rows: readonly Row[];
  columns: readonly Column<Row>[];
  defaultSort: string;
  searchText: (row: Row) => string;
  toolName: string;
};

function compareValues(a: number | string, b: number | string): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function ToolDataTable<Row extends { id: string }>({
  title,
  subtitle,
  icon,
  stats,
  notice,
  rows,
  columns,
  defaultSort,
  searchText,
  toolName,
}: TableProps<Row>) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState({ label: defaultSort, ascending: false });
  const [expanded, setExpanded] = useState(false);
  const sorted = useMemo(() => {
    const term = query.trim().toLowerCase();
    const filtered = term
      ? rows.filter((row) => searchText(row).toLowerCase().includes(term))
      : [...rows];
    const value = columns.find((col) => col.label === sort.label)?.sortValue;
    if (!value) return filtered;
    const factor = sort.ascending ? 1 : -1;
    return filtered.sort((a, b) => compareValues(value(a), value(b)) * factor);
  }, [columns, rows, query, searchText, sort]);

  const visibleRows = expanded ? sorted : sorted.slice(0, DEFAULT_VISIBLE_ROWS);
  const canExpand = sorted.length > DEFAULT_VISIBLE_ROWS;

  return (
    <div
      data-tier="1b-read"
      data-tool-ui={toolName}
      className="aui-tool-data-table my-2 overflow-hidden rounded-card border border-aomi-border bg-aomi-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-aomi-border bg-aomi-raised px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-aomi-muted">{icon}</span>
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

        <div className="flex flex-wrap items-center gap-1.5">
          {Object.entries(stats).map(([label, value]) => (
            <span
              key={label}
              className="inline-flex items-center gap-1 rounded-full border border-aomi-border bg-aomi-surface px-2 py-0.5 tabular-nums type-meta"
            >
              <span className="text-aomi-muted">{label}</span>
              <span className="font-medium text-aomi-fg">{value}</span>
            </span>
          ))}
        </div>
      </div>

      {rows.length >= 6 ? (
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
          {query.trim()
            ? `No matches for “${query.trim()}”.`
            : "No rows returned."}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-aomi-border bg-aomi-raised/50">
                {columns.map((column) => {
                  const active = sort.label === column.label;
                  const SortIcon = !active
                    ? CaretUpDownIcon
                    : sort.ascending
                      ? CaretUpIcon
                      : CaretDownIcon;
                  return (
                    <th
                      key={column.label}
                      scope="col"
                      aria-sort={
                        active
                          ? sort.ascending
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                      className={cn(
                        "whitespace-nowrap px-3.5 py-2 font-medium text-aomi-muted type-meta",
                        column.align === "right" && "text-right",
                      )}
                    >
                      {column.sortValue ? (
                        <button
                          type="button"
                          onClick={() =>
                            setSort({
                              label: column.label,
                              ascending: active && !sort.ascending,
                            })
                          }
                          className={cn(
                            "inline-flex items-center gap-1 transition-colors hover:text-aomi-fg",
                            column.align === "right" && "flex-row-reverse",
                          )}
                        >
                          <span>{column.label}</span>
                          <SortIcon
                            className={cn("size-3", !active && "opacity-60")}
                          />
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
              {visibleRows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-aomi-border/60 last:border-b-0 hover:bg-aomi-raised/40"
                >
                  {columns.map((column) => (
                    <td
                      key={column.label}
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

      {(canExpand || notice) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-aomi-border bg-aomi-raised/40 px-3.5 py-2 type-meta">
          <span className="text-aomi-muted">{notice ?? ""}</span>
          {canExpand ? (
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

function records(input: unknown): Record<string, unknown>[] {
  return Array.isArray(input)
    ? input.map(asRecord).filter((row) => row !== null)
    : [];
}

function explorerLink(
  chain: number | SvmCluster | undefined,
  kind: IdentifierKind,
  id: string,
  label: string,
  className = "font-medium text-aomi-fg",
) {
  const href = chain !== undefined && explorerUrl(chain, kind, id);
  return href ? (
    <a
      target="_blank"
      rel="noreferrer"
      href={href}
      className={cn(className, "hover:underline")}
    >
      {label}
    </a>
  ) : (
    <span className={className}>{label}</span>
  );
}

const chainColumn: Column<{ chainName?: string }> = {
  label: "Chain",
  sortValue: (row) => row.chainName ?? "",
  render: (row) => (
    <span className="text-aomi-muted">{row.chainName ?? "—"}</span>
  ),
};

type EvmHoldingRow = {
  id: string;
  symbol: string;
  name?: string;
  tokenAddress: string;
  chainId?: number;
  chainName?: string;
  balance: string;
  priceUsd?: number;
  valueUsd?: number;
};

type EvmHoldingsData = {
  holder?: string;
  multiChain: boolean;
  chainLabel?: string;
  rows: EvmHoldingRow[];
  totalUsd?: number;
  notice?: string;
};

export function parseEvmHoldings(
  part: ToolCallMessagePart,
): ParseResult<EvmHoldingsData> {
  const result = parseToolResultRecord(part);
  if (!result) return { success: false };

  const rows: EvmHoldingRow[] = [];
  const multiChain = !Array.isArray(result.items);
  const chains = multiChain ? records(result.chains) : [result];
  const names = new Set<string>();
  let holder = asString(result.holder);
  let flaggedHidden = 0;
  let totalUsd: number | undefined;
  for (const chain of chains) {
    const holdings = multiChain ? asRecord(chain.holdings) : chain;
    if (!Array.isArray(holdings?.items)) continue;
    const chainId =
      asFiniteNumber(holdings.chain_id) ?? asFiniteNumber(chain.chain_id);
    const chainName =
      asString(holdings.chain_name) ?? asString(chain.chain_name);
    holder ||= asString(holdings.holder);
    if (chainName) names.add(chainName);
    flaggedHidden += asFiniteNumber(asRecord(holdings.hidden)?.flagged) ?? 0;
    for (const item of records(holdings.items)) {
      const balance = asString(item.balance) ?? asString(item.balance_raw);
      if (!balance) continue;
      const tokenAddress = asString(item.token_address) ?? "";
      const symbol =
        asString(item.symbol)?.trim() || shortId(tokenAddress) || "Unknown";
      const name = asString(item.name)?.trim();
      const valueUsd = asFiniteNumber(item.value_usd);
      if (valueUsd !== undefined) totalUsd = (totalUsd ?? 0) + valueUsd;
      rows.push({
        id: `${chainId}:${tokenAddress || symbol}:${rows.length}`,
        symbol,
        name: name !== symbol ? name : undefined,
        tokenAddress,
        chainId,
        chainName,
        balance,
        priceUsd: asFiniteNumber(item.price_usd),
        valueUsd,
      });
    }
  }
  if (!rows.length) return { success: false };
  const chainLabel =
    names.size <= 3 ? [...names].join(", ") : `${names.size} chains`;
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
      notice,
    },
  };
}

export const EvmTokenHoldingsTable: FC<
  ToolUiRendererProps<EvmHoldingsData>
> = ({ data }) => {
  const columns: Column<EvmHoldingRow>[] = [
    {
      label: "Token",
      sortValue: (row) => row.symbol,
      render: (row) => (
        <div className="flex flex-col">
          {explorerLink(row.chainId, "token", row.tokenAddress, row.symbol)}
          {row.name && (
            <span className="text-aomi-muted text-[11px]">{row.name}</span>
          )}
        </div>
      ),
    },
    ...(data.multiChain ? [chainColumn] : []),
    {
      label: "Balance",
      align: "right",
      sortValue: (row) => asFiniteNumber(row.balance) ?? 0,
      render: (row) => formatBalance(row.balance),
    },
    {
      label: "Price",
      align: "right",
      sortValue: (row) => row.priceUsd ?? -1,
      render: (row) => (
        <span className="text-aomi-muted">{formatUsd(row.priceUsd)}</span>
      ),
    },
    {
      label: "Value",
      align: "right",
      sortValue: (row) => row.valueUsd ?? -1,
      render: (row) => (
        <span className="font-medium">{formatUsd(row.valueUsd)}</span>
      ),
    },
  ];

  return (
    <ToolDataTable
      title="Token holdings"
      subtitle={[
        data.chainLabel,
        data.holder ? shortId(data.holder) : undefined,
      ]
        .filter(Boolean)
        .join(" · ")}
      icon={<CoinsIcon className="size-4" />}
      stats={{
        Tokens: data.rows.length,
        ...(data.totalUsd !== undefined && { Total: formatUsd(data.totalUsd) }),
      }}
      notice={data.notice}
      rows={data.rows}
      columns={columns}
      defaultSort={data.totalUsd !== undefined ? "Value" : "Balance"}
      searchText={(row) =>
        `${row.symbol} ${row.name ?? ""} ${row.chainName ?? ""} ${row.tokenAddress}`
      }
      toolName="evm_get_token_holdings"
    />
  );
};

type SvmHoldingRow = {
  id: string;
  symbol: string;
  mint: string;
  amount: string;
};

type SvmHoldingsData = {
  owner: string;
  cluster: SvmCluster;
  rows: SvmHoldingRow[];
};

export function parseSvmHoldings(
  part: ToolCallMessagePart,
): ParseResult<SvmHoldingsData> {
  const result = parseToolResultRecord(part);
  if (!result) return { success: false };
  const owner = asString(result.owner);
  if (!owner) return { success: false };

  const cluster = normalizeSolanaCluster(result.cluster) ?? "solana:mainnet";
  const rows: SvmHoldingRow[] = [];

  const add = (
    mint: string | undefined,
    token: Record<string, unknown> | null,
    symbol?: string,
  ) => {
    const amount =
      asString(token?.ui_amount_string) ??
      asString(token?.uiAmountString) ??
      (typeof token?.uiAmount === "number"
        ? String(token.uiAmount)
        : undefined);
    if (!mint || !amount) return;
    rows.push({
      id: `${mint}:${rows.length}`,
      symbol:
        symbol?.trim() ||
        (cluster === "solana:mainnet" && KNOWN_SOLANA_SYMBOLS[mint]) ||
        shortId(mint, 4, 4),
      mint,
      amount,
    });
  };

  for (const rec of records(result.holdings)) {
    add(asString(rec.mint), rec, asString(rec.symbol));
  }
  if (!rows.length) {
    for (const program of [
      result,
      result.token_program,
      result.token_2022_program,
    ]) {
      for (const { account } of records(asRecord(program)?.accounts)) {
        const data = asRecord(asRecord(account)?.data);
        const info = asRecord(asRecord(data?.parsed)?.info);
        add(asString(info?.mint), asRecord(info?.tokenAmount));
      }
    }
  }

  if (rows.length === 0) return { success: false };

  return { success: true, data: { owner, cluster, rows } };
}

export const SvmTokenHoldingsTable: FC<
  ToolUiRendererProps<SvmHoldingsData>
> = ({ data }) => {
  const columns: Column<SvmHoldingRow>[] = [
    {
      label: "Token",
      sortValue: (row) => row.symbol,
      render: (row) =>
        explorerLink(data.cluster, "token", row.mint, row.symbol),
    },
    {
      label: "Mint",
      render: (row) => (
        <span className="font-mono text-aomi-muted">
          {shortId(row.mint, 6, 4)}
        </span>
      ),
    },
    {
      label: "Balance",
      align: "right",
      sortValue: (row) => asFiniteNumber(row.amount) ?? 0,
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
      stats={{ Tokens: data.rows.length }}
      rows={data.rows}
      columns={columns}
      defaultSort="Balance"
      searchText={(row) => `${row.symbol} ${row.mint}`}
      toolName="svm_get_token_holdings"
    />
  );
};

type TransactionRow = {
  id: string;
  chain: string;
  chainId?: number;
  hash: string;
  time?: string;
  timeMs: number;
  movement: string;
};

type TransactionsData = {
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
  for (const rec of records(result.transactions)) {
    const hash =
      asString(rec.transaction_hash) ??
      asString(rec.signature) ??
      asString(rec.hash);
    if (!hash) continue;
    const chain = asString(rec.chain) ?? asString(rec.chain_name) ?? "—";
    const chainId = asFiniteNumber(rec.chain_id);
    const time = asString(rec.time) ?? asString(rec.timestamp);
    const timeMs = time ? Date.parse(time) || 0 : 0;
    const moves = records(
      Array.isArray(rec.moves)
        ? rec.moves
        : asRecord(rec.effects)?.balance_changes,
    );
    const formattedMoves = moves.flatMap((move) => {
      const amount = asString(move.amount);
      if (!amount) return [];
      const symbol = asString(move.symbol);
      return [
        `${move.direction === "out" ? "−" : "+"}${formatBalance(amount)}${symbol ? ` ${symbol}` : ""}`,
      ];
    });

    rows.push({
      id: `${chain}:${hash}:${rows.length}`,
      chain,
      chainId,
      hash,
      time,
      timeMs,
      movement: formattedMoves.slice(0, 2).join(", ") || "—",
    });
  }

  if (rows.length === 0) return { success: false };

  const hiddenSpam = asFiniteNumber(result.hidden_spam) ?? 0;
  const notice =
    hiddenSpam > 0
      ? `${hiddenSpam} spam ${hiddenSpam === 1 ? "transaction" : "transactions"} hidden`
      : undefined;

  return { success: true, data: { rows, notice } };
}

export const TransactionsDataTable: FC<
  ToolUiRendererProps<TransactionsData>
> = ({ data }) => {
  const columns: Column<TransactionRow>[] = [
    {
      label: "Time",
      sortValue: (row) => row.timeMs,
      render: (row) => (
        <span className="whitespace-nowrap text-aomi-muted">
          {formatShortTime(row.time)}
        </span>
      ),
    },
    {
      label: "Chain",
      sortValue: (row) => row.chain,
      render: (row) => <span className="capitalize">{row.chain}</span>,
    },
    {
      label: "Movement",
      render: (row) => (
        <span className="font-medium tabular-nums">{row.movement}</span>
      ),
    },
    {
      label: "Transaction",
      align: "right",
      render: (row) =>
        explorerLink(
          row.chainId ??
            (/solana/i.test(row.chain) ? "solana:mainnet" : undefined),
          "tx",
          row.hash,
          shortId(row.hash),
          "font-mono text-aomi-muted hover:text-aomi-fg",
        ),
    },
  ];

  return (
    <ToolDataTable
      title="Transactions"
      icon={<ReceiptIcon className="size-4" />}
      stats={{ Shown: data.rows.length }}
      notice={data.notice}
      rows={data.rows}
      columns={columns}
      defaultSort="Time"
      searchText={(row) => `${row.chain} ${row.movement} ${row.hash}`}
      toolName="list_transactions"
    />
  );
};

type ApprovalRow = {
  id: string;
  token: string;
  spender: string;
  spenderLabel: string;
  allowance: string;
  unlimited: boolean;
  chainId?: number;
  chainName?: string;
};

type ApprovalsData = {
  rows: ApprovalRow[];
  unlimitedCount: number;
};

export function parseApprovalsList(
  part: ToolCallMessagePart,
): ParseResult<ApprovalsData> {
  const result = parseToolResultRecord(part);
  if (!result) return { success: false };

  const rows: ApprovalRow[] = [];
  for (const rec of records(
    Array.isArray(result.approvals) ? result.approvals : result.items,
  )) {
    const spender = asString(rec.spender) ?? asString(rec.spender_address);
    const tokenAddress = asString(rec.token_address) ?? asString(rec.token);
    const token =
      asString(rec.symbol) ?? asString(rec.token_symbol) ?? tokenAddress;
    if (!spender || !token) continue;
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
      id: `${token}:${spender}:${rows.length}`,
      token,
      spender,
      spenderLabel:
        asString(rec.spender_name) ??
        asString(rec.protocol) ??
        shortId(spender),
      allowance: rawAllowance,
      unlimited,
      chainId: asFiniteNumber(rec.chain_id) ?? asFiniteNumber(result.chain_id),
      chainName: asString(rec.chain_name) ?? asString(result.chain_name),
    });
  }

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
  const columns: Column<ApprovalRow>[] = [
    {
      label: "Token",
      sortValue: (row) => row.token,
      render: (row) => <span className="font-medium">{row.token}</span>,
    },
    ...(hasChain ? [chainColumn] : []),
    {
      label: "Spender",
      sortValue: (row) => row.spenderLabel,
      render: (row) =>
        explorerLink(
          row.chainId,
          "address",
          row.spender,
          row.spenderLabel,
          "text-aomi-fg",
        ),
    },
    {
      label: "Allowance",
      align: "right",
      sortValue: (row) =>
        row.unlimited ? Number.POSITIVE_INFINITY : Number(row.allowance) || 0,
      render: (row) =>
        row.unlimited ? (
          <span className="inline-flex items-center rounded-full border border-aomi-danger/40 bg-aomi-danger/10 px-2 py-0.5 font-medium text-aomi-danger text-[11px]">
            Unlimited
          </span>
        ) : (
          <span>{formatBalance(row.allowance)}</span>
        ),
    },
  ];

  return (
    <ToolDataTable
      title="Token approvals"
      icon={<ShieldWarningIcon className="size-4" />}
      stats={{
        Active: data.rows.length,
        ...(data.unlimitedCount > 0 && { Unlimited: data.unlimitedCount }),
      }}
      rows={data.rows}
      columns={columns}
      defaultSort="Allowance"
      searchText={(row) =>
        `${row.token} ${row.spenderLabel} ${row.spender} ${row.chainName ?? ""}`
      }
      toolName="review_approvals"
    />
  );
};
