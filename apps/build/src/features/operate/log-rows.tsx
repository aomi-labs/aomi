// Dense log viewer: one line per record, click to expand. Handles both
// record kinds — invocation traces (tool, args, result, duration) and
// control-plane events. The backend combines both record types on this
// surface. Privacy: user intents never reach it; args/results are operational
// payloads.

import { useState, type ReactNode } from "react";
import { LockIcon } from "@aomi-labs/widget/icons";
import { PAGE_LIST_MAX_HEIGHT } from "@/components/control-plane/list-panel";
import {
  dataTable,
  EmptyState,
  NavigationTab,
  Menu,
  PageBar,
  PageTools,
  StatusPill,
  formatCredits,
  formatDate,
  formatMs,
  formatTime,
  formatUsd,
  plural,
  shortAddress,
  Fold,
  FoldCaret,
} from "@aomi-labs/widget/controls";
import { creditsToUsd } from "@aomi-labs/internal/operate-format";

type LogRow = Record<string, any>;

export type LogsPageFilter = {
  agent: string | null;
  tool: string | null;
  errorsOnly: boolean;
  paymentsOnly: boolean;
};

export const EMPTY_LOGS_PAGE_FILTER: LogsPageFilter = {
  agent: null,
  tool: null,
  errorsOnly: false,
  paymentsOnly: false,
};

const DOT: Record<string, string> = {
  ok: "bg-aomi-success",
  error: "bg-aomi-danger",
  info: "bg-aomi-surface-2",
};

function statusOf(row: LogRow): "ok" | "error" | "info" {
  if (row.status === "ok" || row.status === "error" || row.status === "info")
    return row.status;
  return /error|failed|revert/i.test(String(row.eventType ?? ""))
    ? "error"
    : "info";
}

function isInvocation(row: LogRow): boolean {
  return row.kind === "invocation" || (row.tool != null && row.args != null);
}

/** Payment rows are usage events the billing pipeline tags at `details.source`. */
type PaymentSource = "partner_fee" | "partner_settlement";

function paymentSource(row: LogRow): PaymentSource | null {
  const source = row.details?.source;
  return source === "partner_fee" || source === "partner_settlement"
    ? source
    : null;
}

function modelKeyLabel(row: LogRow): string | null {
  if (row.eventType !== "usage" || !row.modelKey) return null;
  const label =
    String(row.modelKey.label ?? "").trim() ||
    `Key #${String(row.modelKey.id)}`;
  const prefix = String(row.modelKey.prefix ?? "").trim();
  return prefix ? `${label} · ${prefix}…` : label;
}

function pretty(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function ExpandedDetail({ row }: { row: LogRow }) {
  const status = statusOf(row);
  return (
    <div className="border-aomi-border bg-aomi-surface grid gap-x-6 gap-y-2 border-t px-8 py-3 lg:grid-cols-2">
      <div>
        <div className="text-aomi-muted mb-1 type-eyebrow">
          Arguments
        </div>
        <pre className="whitespace-pre-wrap type-address leading-5">
          {pretty(String(row.args ?? ""))}
        </pre>
      </div>
      <div>
        <div className="text-aomi-muted mb-1 type-eyebrow">
          {status === "error" ? "Error" : "Result"}
        </div>
        <pre
          className={`whitespace-pre-wrap type-address leading-5 ${status === "error" ? "text-aomi-danger" : ""}`}
        >
          {pretty(String(row.result ?? ""))}
        </pre>
      </div>
      <div className="text-aomi-muted type-meta lg:col-span-2">
        {row.retries ? `${plural(row.retries, "retry", "retries")} · ` : ""}
        {row.threadId ? `${row.threadId} · ` : ""}
        {row.agent}
      </div>
    </div>
  );
}

function PaymentDetail({
  row,
  source,
}: {
  row: LogRow;
  source: PaymentSource;
}) {
  const details = row.details ?? {};
  const settled = source === "partner_settlement";
  const credits = Number(
    (settled ? details.paid_credits : details.credits_used) ?? 0,
  );
  const billingItems: LogRow[] = Array.isArray(details.billing?.items)
    ? details.billing.items
    : [];
  return (
    <div className="border-aomi-border bg-aomi-surface grid gap-3 border-t px-8 py-3 type-meta sm:grid-cols-3">
      <div>
        <div className="text-aomi-muted type-eyebrow">
          Amount
        </div>
        <div className="mt-1 tabular-nums">
          {formatCredits(credits)} credits · {formatUsd(creditsToUsd(credits))}
        </div>
      </div>
      <div>
        <div className="text-aomi-muted type-eyebrow">
          Beneficiary
        </div>
        <div className="mt-1 font-mono" title={String(details.recipient ?? "")}>
          {shortAddress(details.recipient ?? "") || "–"}
        </div>
      </div>
      <div>
        <div className="text-aomi-muted type-eyebrow">
          Settlement
        </div>
        <div
          className="mt-1 font-mono"
          title={String(details.receipt_id ?? "")}
        >
          {shortAddress(details.receipt_id ?? "") ||
            (settled ? "–" : "awaiting recipient-bucket settlement")}
        </div>
      </div>
      {billingItems.length ? (
        <div className="sm:col-span-3">
          <div className="text-aomi-muted type-eyebrow">
            Priced calls
          </div>
          <div className="divide-aomi-border border-aomi-border bg-aomi-raised rounded-card mt-1 divide-y overflow-hidden border">
            {billingItems.map((item, index) => (
              <div
                key={`${String(item.tool ?? "priced-tool")}-${index}`}
                className="flex items-center justify-between gap-3 px-3 py-1.5"
              >
                <span className="truncate font-mono">
                  {item.tool ?? "Priced tool"}
                </span>
                <span className="text-aomi-muted shrink-0 tabular-nums">
                  {formatCredits(Number(item.credits ?? 0))} credits
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function LogRows({
  repository,
  onClearRepository,
  rows,
  agents,
  tools,
  filter,
  onFilterChange,
  openId,
  onToggle,
}: {
  /** The page's repository filter. */
  repository?: ReactNode;
  /** Set while it is filtered by one. */
  onClearRepository?: () => void;
  rows: LogRow[];
  agents: string[];
  tools: string[];
  filter: LogsPageFilter;
  onFilterChange: (next: LogsPageFilter) => void;
  openId: string | null;
  onToggle: (id: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = rows.filter((row) => {
    if (
      needle &&
      ![row.tool, row.eventType, row.summary, row.agent].some((text) =>
        String(text ?? "").toLowerCase().includes(needle),
      )
    )
      return false;
    if (filter.agent && row.agent !== filter.agent) return false;
    if (filter.tool && (!isInvocation(row) || row.tool !== filter.tool))
      return false;
    if (filter.errorsOnly && statusOf(row) !== "error") return false;
    if (filter.paymentsOnly && !paymentSource(row)) return false;
    return true;
  });
  const active =
    filter.agent || filter.tool || filter.errorsOnly || filter.paymentsOnly;

  return (
    <div className="space-y-3">
      <PageBar>
        <PageTools
          search={{ label: "Search logs", query, onChange: setQuery }}
          onClear={
            query || active || onClearRepository
              ? () => {
                  onClearRepository?.();
                  setQuery("");
                  onFilterChange(EMPTY_LOGS_PAGE_FILTER);
                }
              : undefined
          }
        >
          {repository}
          <Menu
            label="Filter by agent"
            value={filter.agent ?? ""}
            onChange={(agent) =>
              onFilterChange({ ...filter, agent: agent || null })
            }
            options={[
              { id: "", label: "All agents" },
              ...agents.map((agent) => ({ id: agent, label: agent })),
            ]}
          />
          {tools.length ? (
            <Menu
              label="Filter by tool"
              value={filter.tool ?? ""}
              onChange={(tool) =>
                onFilterChange({ ...filter, tool: tool || null })
              }
              options={[
                { id: "", label: "Any tool" },
                ...tools.map((tool) => ({ id: tool, label: tool })),
              ]}
            />
          ) : null}
          <NavigationTab
            active={filter.errorsOnly}
            onClick={() =>
              onFilterChange({ ...filter, errorsOnly: !filter.errorsOnly })
            }
          >
            Errors only
          </NavigationTab>
          <NavigationTab
            active={filter.paymentsOnly}
            onClick={() =>
              onFilterChange({ ...filter, paymentsOnly: !filter.paymentsOnly })
            }
          >
            Partner payments only
          </NavigationTab>
        </PageTools>
      </PageBar>

      {/* Stream: one line per record */}
      <div
        role="region"
        aria-label="Log records"
        tabIndex={0}
        className={`${dataTable.frame} ${PAGE_LIST_MAX_HEIGHT} divide-aomi-border focus-visible:ring-aomi-ring divide-y overflow-y-auto overscroll-contain outline-none focus-visible:ring-2`}
      >
        {visible.map((row, position) => {
          const rowId = `${row.eventType ?? "invocation"}-${row.id}`;
          const prev = position > 0 ? visible[position - 1] : null;
          const day = formatDate(row.occurredAt);
          const showDay = !prev || formatDate(prev.occurredAt) !== day;
          const payment = paymentSource(row);
          const expandable = isInvocation(row) || payment != null;
          const open = openId === rowId;
          const status = statusOf(row);
          const keyLabel = modelKeyLabel(row);
          return (
            <div key={rowId}>
              {showDay ? (
                <div className={`${dataTable.group} border-aomi-border sticky top-0 z-10 border-b`}>
                  {day}
                </div>
              ) : null}
              <div
                onClick={
                  expandable ? () => onToggle(open ? null : rowId) : undefined
                }
                className={`grid grid-cols-[8px_66px_150px_1fr_14px] items-baseline gap-x-3 px-4 py-1.5 type-address sm:grid-cols-[8px_66px_150px_60px_1fr_110px_14px] ${
                  expandable ? "hover:bg-aomi-hover cursor-pointer" : ""
                } ${open ? "bg-aomi-surface" : ""}`}
              >
                <span
                  className={`size-2 self-center rounded-full ${DOT[status]}`}
                />
                <span className="text-aomi-muted">{formatTime(Number(row.occurredAt) || null, true)}</span>
                {expandable ? (
                  // The row's click, for the keyboard.
                  <button
                    type="button"
                    aria-expanded={open}
                    className="text-aomi-fg rounded-chip text-left"
                  >
                    {isInvocation(row)
                      ? row.tool
                      : payment === "partner_settlement"
                        ? "settlement confirmed"
                        : "fee accrued"}
                  </button>
                ) : (
                  <span className="text-aomi-muted">{row.eventType}</span>
                )}
                <span className="text-aomi-muted hidden text-right sm:block">
                  {row.durationMs != null ? formatMs(row.durationMs) : ""}
                </span>
                <span
                  className={`flex min-w-0 items-center gap-2 ${
                    status === "error"
                      ? "text-aomi-danger"
                      : expandable
                        ? "text-aomi-fg"
                        : "text-aomi-muted"
                  }`}
                  title={String(row.summary ?? "")}
                >
                  <span className="min-w-0 truncate">
                    {row.retries ? `[retry ${row.retries}] ` : ""}
                    {row.summary}
                  </span>
                  {keyLabel ? (
                    <StatusPill
                      title={`Funded by model key ${keyLabel}`}
                    >
                      {keyLabel}
                    </StatusPill>
                  ) : null}
                </span>
                <span className="text-aomi-muted hidden truncate text-right sm:block">
                  {row.agent}
                </span>
                {expandable ? (
                  <FoldCaret open={open} className="self-center" />
                ) : null}
              </div>
              {expandable ? (
                <Fold open={open}>
                  {payment ? (
                    <PaymentDetail row={row} source={payment} />
                  ) : (
                    <ExpandedDetail row={row} />
                  )}
                </Fold>
              ) : null}
            </div>
          );
        })}
        {!visible.length ? (
          <EmptyState
            compact
            title="No records"
            description="No loaded records match these filters."
          />
        ) : null}
      </div>
      <p className="text-aomi-muted flex items-center gap-1.5 px-0.5 type-meta">
        <LockIcon className="size-3" aria-hidden />
        User messages and intents are never shown.
      </p>
    </div>
  );
}
