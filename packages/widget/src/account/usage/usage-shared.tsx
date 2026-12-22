"use client";

import type { ReactNode } from "react";
import type {
  AgentModelRow,
  AgentOutcomeItem,
  AgentToolItem,
  AgentUsageEntry,
  MonthlyStatement,
  UsagePeriod,
} from "./types";
import { ArrowSquareOutIcon, CircleNotchIcon } from "@/icons/ui-icons";
import { SectionHeader } from "@/ui/aomi/section-header";
import { Tag } from "@/ui/aomi/status-pill";
import { dataTable } from "@/ui/aomi/data-table";
import { cn } from "@/lib/cn";
import { shortAddress } from "@aomi-labs/client";

/* ---------------------------------------------------------------------- */
/* Formatting                                                              */
/* ---------------------------------------------------------------------- */

export function usd(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(n);
}

export function formatTokens(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

const MODEL_NAMES: Record<string, string> = {
  "claude-opus-4-8": "Opus 4.8",
  "claude-sonnet-4-6": "Sonnet 4.6",
  "claude-haiku-4-5": "Haiku 4.5",
};

export function modelName(id: string): string {
  return MODEL_NAMES[id] ?? id;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function parseYMD(s: string): { y: number; m: number; d: number } {
  const [y, m, d] = s.split("-").map(Number);
  return { y, m, d };
}

export function formatShortDate(s: string): string {
  const { m, d } = parseYMD(s);
  return `${MONTHS[m - 1]} ${d}`;
}

export function formatPeriodRange(period: UsagePeriod): string {
  const from = parseYMD(period.from);
  const to = parseYMD(period.to);
  const issued = parseYMD(period.issued);
  const issuedStr = `${MONTHS[issued.m - 1]} ${issued.d}`;
  const range =
    from.y === to.y && from.m === to.m
      ? `${MONTHS[from.m - 1]} ${from.d}–${to.d}, ${to.y}`
      : `${MONTHS[from.m - 1]} ${from.d} – ${MONTHS[to.m - 1]} ${to.d}, ${to.y}`;
  return `${range} · issued ${issuedStr}`;
}

/** "Jul 2026" — compact month-pill label. */
export function monthShortLabel(period: UsagePeriod): string {
  const { y, m } = parseYMD(period.from);
  return `${MONTHS[m - 1]} ${y}`;
}

/** `byAgent[].agent` uses id-style keys for some agents ("default") and
 * name-style for others ("foo agent") — match against either. */
export function findAgentEntry(
  month: MonthlyStatement,
  key: string,
): AgentUsageEntry | undefined {
  const norm = key.trim().toLowerCase();
  return month.agents.find(
    (a) =>
      a.id === key ||
      a.id.toLowerCase() === norm ||
      a.name.toLowerCase() === norm,
  );
}

/* ---------------------------------------------------------------------- */
/* By-agent matrix (frameless)                                               */
/* ---------------------------------------------------------------------- */

const MATRIX_COLS = "grid-cols-[1fr_96px_96px_96px_96px]";

export function MatrixTable({
  month,
  agentScope,
}: {
  month: MonthlyStatement;
  /** When set (and not "all"), show only that agent's row and hide the total. */
  agentScope?: string;
}) {
  const showTotal = !agentScope || agentScope === "all";
  const rows = month.byAgent.filter(
    (r) => showTotal || findAgentEntry(month, r.agent)?.id === agentScope,
  );

  // The table is the card: the shared frame, grey header, hairline rows.
  return (
    <div className={dataTable.frame}>
      <div className="min-w-[540px]">
        <div
          className={cn(
            "grid h-9 items-center gap-2 px-4",
            MATRIX_COLS,
            dataTable.head,
          )}
        >
          <span>Agent</span>
          <span className="text-right">Model</span>
          <span className="text-right">Tool use</span>
          <span className="text-right">Outcome</span>
          <span className="text-right">Total</span>
        </div>

        <div className={dataTable.body}>
          {rows.map((row) => {
            const entry = findAgentEntry(month, row.agent);
            const txns = entry?.outcome?.txns ?? 0;
            return (
              <div
                key={row.agent}
                className={cn(
                  "aomi-row-padding grid items-center gap-2",
                  MATRIX_COLS,
                )}
              >
                <span className="truncate type-meta">{row.agent}</span>
                <MatrixCell
                  value={row.modelUsd}
                  tooltip={entry ? `${entry.model.turns} turns` : undefined}
                  chip={entry?.settings.agentByok ? "agent key" : undefined}
                />
                <MatrixCell
                  value={row.toolUsd}
                  tooltip={
                    entry?.tool ? `${entry.tool.calls} calls` : undefined
                  }
                />
                <MatrixCell
                  value={row.outcomeUsd}
                  tooltip={
                    entry?.outcome
                      ? `${txns} transaction${txns === 1 ? "" : "s"} · ${entry.outcome.items[0]?.bps ?? 0} bps`
                      : undefined
                  }
                />
                <span className="text-right type-meta font-semibold font-mono tabular-nums">
                  {usd(row.totalUsd)}
                </span>
              </div>
            );
          })}
          {showTotal && (
            <div
              className={cn(
                "aomi-row-padding bg-aomi-surface grid items-center gap-2",
                MATRIX_COLS,
              )}
            >
              <span className="type-meta font-semibold">Total</span>
              <span className="text-right type-meta font-semibold font-mono tabular-nums">
                {usd(month.columnTotals.modelUsd)}
              </span>
              <span className="text-right type-meta font-semibold font-mono tabular-nums">
                {usd(month.columnTotals.toolUsd)}
              </span>
              <span className="text-right type-meta font-semibold font-mono tabular-nums">
                {usd(month.columnTotals.outcomeUsd)}
              </span>
              <span className="text-right type-meta font-semibold font-mono tabular-nums">
                {usd(month.columnTotals.totalUsd)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MatrixCell({
  value,
  tooltip,
  chip,
}: {
  value: number | null;
  tooltip?: string;
  chip?: string;
}) {
  if (value === null) {
    return <span className="text-aomi-muted text-right type-meta">—</span>;
  }
  return (
    <div className="group relative flex justify-end">
      <span className="flex items-center gap-1.5 text-right type-meta font-mono tabular-nums">
        {usd(value)}
        {chip && (
          <Tag>{chip}</Tag>
        )}
      </span>
      {tooltip && (
        <span className="border-aomi-border bg-aomi-surface-2 text-aomi-fg z-popover pointer-events-none absolute bottom-full right-0 mb-1.5 hidden whitespace-nowrap rounded-control border px-2.5 py-1.5 type-label group-hover:block">
          {tooltip}
        </span>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Itemized building blocks                                                */
/* ---------------------------------------------------------------------- */

export const MODEL_COLS = "grid-cols-[1fr_140px_60px_90px_120px]";
export const OUTCOME_COLS =
  "grid-cols-[60px_minmax(160px,1fr)_90px_70px_150px_90px_140px]";

export function StatementSection({
  title,
  subtitle,
  total,
  children,
}: {
  title: string;
  subtitle: string;
  total: string;
  children: ReactNode;
}) {
  return (
    <div className={dataTable.frame}>
      <div className="border-aomi-border flex items-center justify-between border-b px-4 py-3">
        <div className="flex flex-col gap-0.5">
          <span className="type-meta font-semibold">{title}</span>
          <span className="text-aomi-muted type-label">{subtitle}</span>
        </div>
        <span className="type-meta font-semibold font-mono tabular-nums">{total}</span>
      </div>
      {children}
    </div>
  );
}

export function AgentGroup({
  agent,
  showModels = true,
  showTools = true,
}: {
  agent: AgentUsageEntry;
  showModels?: boolean;
  showTools?: boolean;
}) {
  return (
    <div className="flex flex-col">
      <div className="bg-aomi-surface flex items-center gap-2 px-4 py-2">
        <span className="type-meta font-semibold">{agent.name}</span>
        <SettingsChip agent={agent} />
      </div>
      <div className="divide-aomi-border flex flex-col divide-y">
        {showModels &&
          agent.model.byModel.map((row) => (
            <ModelRow
              key={`${row.provider ?? "unknown"}:${row.model}:${row.paymentMethod ?? "fixture"}`}
              agent={agent}
              row={row}
            />
          ))}
        {showTools && agent.tool && (
          <>
            <div className={dataTable.group}>Tool calls</div>
            {agent.tool.items.map((item) => (
              <ToolRow key={item.tool} item={item} />
            ))}
          </>
        )}
      </div>
    </div>
  );
}

export function SettingsChip({ agent }: { agent: AgentUsageEntry }) {
  if (agent.builtin) return <Chip>builtin · base</Chip>;
  const paymentMethods = new Set(
    agent.model.byModel
      .map((row) => row.paymentMethod)
      .filter((method): method is string => Boolean(method)),
  );
  if ([...paymentMethods].some(isOwnKeyFunding) && paymentMethods.size > 1) {
    return <Chip>mixed billing</Chip>;
  }
  if (agent.settings.agentByok) return <Chip>agent key · model free</Chip>;
  return <Chip accent>{`managed · +${agent.settings.managedMarkupPct}%`}</Chip>;
}

/** A billing label beside an agent or model: a borderless `Tag`; `accent`
 * marks the managed markup. */
export function Chip({
  children,
  accent,
}: {
  children: ReactNode;
  accent?: boolean;
}) {
  return (
    <Tag
      className={accent ? "bg-aomi-accent-tint text-aomi-accent" : undefined}
    >
      {children}
    </Tag>
  );
}

export function ModelRow({
  agent,
  row,
}: {
  agent: AgentUsageEntry;
  row: AgentModelRow;
}) {
  const isByok = row.paymentMethod
    ? isOwnKeyFunding(row.paymentMethod)
    : agent.settings.agentByok;
  const hasMarkup = !isByok && row.baseUsd !== row.chargedUsd;

  return (
    <>
      <div className={`grid ${MODEL_COLS} items-center gap-2 px-4 py-2.5`}>
        <span className="type-meta">{modelName(row.model)}</span>
        <span className="text-aomi-muted type-address">
          in {formatTokens(row.inputTokens)} · out{" "}
          {formatTokens(row.outputTokens)}
        </span>
        <span className="text-aomi-muted text-right type-meta font-mono tabular-nums">
          {row.turns}
        </span>
        <span
          className={`text-right type-meta font-mono tabular-nums ${isByok ? "text-aomi-muted" : ""}`}
        >
          {usd(row.baseUsd)}
        </span>
        <span className="flex items-center justify-end gap-1.5">
          {isByok ? (
            <span className="text-aomi-success type-meta">free</span>
          ) : (
            <>
              <span className="type-meta font-medium font-mono tabular-nums">
                {usd(row.chargedUsd)}
              </span>
              {hasMarkup && (
                <Chip accent>{`+${agent.settings.managedMarkupPct}%`}</Chip>
              )}
            </>
          )}
        </span>
      </div>
      {isByok && row.note && (
        <div className="text-aomi-muted -mt-1.5 px-4 pb-2 type-label">
          {row.note}
        </div>
      )}
    </>
  );
}

function isOwnKeyFunding(funding: string): boolean {
  return funding === "user_key" || funding === "builder_key";
}

export function ToolRow({ item }: { item: AgentToolItem }) {
  return (
    <div className="grid grid-cols-[1fr_80px_80px_90px] items-center gap-2 px-4 py-2.5">
      <span className="font-mono type-meta">{item.tool}</span>
      <span className="text-aomi-muted text-right type-meta">
        {item.calls} calls
      </span>
      <span className="text-aomi-muted text-right type-meta">
        {item.unitCredits} cr
      </span>
      <span className="text-right type-meta font-mono tabular-nums">
        {usd(item.usd)}
      </span>
    </div>
  );
}

export function OutcomeTable({
  pairs,
}: {
  pairs: { agent: AgentUsageEntry; item: AgentOutcomeItem }[];
}) {
  return (
    <div className="overflow-x-auto">
      <div className="divide-aomi-border min-w-[760px] divide-y">
        <div
          className={cn(
            "grid h-9 items-center gap-2 px-4",
            OUTCOME_COLS,
            dataTable.head,
          )}
        >
          <span>Date</span>
          <span>Agent · action</span>
          <span className="text-right">Flow</span>
          <span className="text-right">Rate</span>
          <span className="text-right">Fee</span>
          <span className="text-right">Chain</span>
          <span className="text-right">Tx</span>
        </div>
        {pairs.map(({ agent, item }, i) => (
          <div
            key={`${agent.id}-${i}`}
            className={`grid ${OUTCOME_COLS} items-center gap-2 px-4 py-2.5`}
          >
            <span className="text-aomi-muted type-meta">
              {formatShortDate(item.date)}
            </span>
            <span className="truncate type-meta">
              {agent.name} · {item.action}
            </span>
            <span className="text-right type-meta font-mono tabular-nums">
              {item.flow}
            </span>
            <span className="text-aomi-muted text-right type-meta">
              {item.bps} bps
            </span>
            <span className="text-right type-meta font-mono tabular-nums">
              {item.feeToken}
              <span className="text-aomi-muted block type-label">
                {usd(item.usd)}
              </span>
            </span>
            <Tag className="justify-self-end">{item.chain}</Tag>
            <span className="text-aomi-accent flex items-center justify-end gap-1 type-address">
              {shortAddress(item.tx)}
              <ArrowSquareOutIcon size={11} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Usage + Statement summary sections                                      */
/* ---------------------------------------------------------------------- */

export function StatTile({
  label,
  value,
  detail,
  primary,
  muted,
}: {
  label: string;
  value: string;
  detail?: string;
  primary?: boolean;
  /** A zero/none value, drawn quieter than a real figure. */
  muted?: boolean;
}) {
  return (
    <div className="border-aomi-border bg-aomi-raised flex min-w-0 flex-col gap-1 rounded-card border px-3 py-3 sm:px-4 sm:py-3.5">
      <span className="text-aomi-muted truncate type-meta">{label}</span>
      <span
        className={`truncate font-mono tabular-nums ${
          primary ? "type-title" : "type-section-page"
        } ${muted ? "text-aomi-muted-soft" : ""}`}
      >
        {value}
      </span>
      {detail && (
        <span className="text-aomi-muted truncate type-meta">{detail}</span>
      )}
    </div>
  );
}

export const USAGE_MATRIX_HINT =
  "Hover a cell for counts. — means not billed. $0 with an agent key means the agent uses its own key.";

const SPEND_BREAKDOWN_HINT =
  "Compute is models plus tool calls, billed against your allowance. On-chain fees settle separately, in-token, on your transactions.";

/** Usage's section heading: the shared `SectionHeader` with Usage's prop names. */
export function SectionHeading({
  title,
  detail,
  hint,
}: {
  title: string;
  detail?: string;
  hint?: string;
}) {
  return <SectionHeader title={title} detail={detail} help={hint} />;
}

export function PeriodTotalHero({
  periodLabel,
  totalUsd,
  periodCaption = "Current period",
}: {
  periodLabel: string;
  totalUsd: number;
  periodCaption?: string;
}) {
  return (
    <div className="border-aomi-border flex items-end justify-between gap-4 border-b pb-4">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-aomi-muted type-meta">{periodCaption}</span>
        <span className="type-section-page">
          {periodLabel}
        </span>
      </div>
      <div className="shrink-0 text-right">
        <span className="type-title font-mono tabular-nums">
          {usd(totalUsd)}
        </span>
        <span className="text-aomi-muted mt-1 block type-label">
          Total spend this period
        </span>
      </div>
    </div>
  );
}

function monthActivityStats(month: MonthlyStatement) {
  const turns = month.agents.reduce((s, a) => s + a.model.turns, 0);
  const toolCalls = month.agents.reduce((s, a) => s + (a.tool?.calls ?? 0), 0);
  const txns = month.agents.reduce((s, a) => s + (a.outcome?.txns ?? 0), 0);
  const hasToolData = month.agents.some((a) => a.tool !== null);
  const hasOutcomeData = month.agents.some((a) => a.outcome !== null);
  const { payment, summary } = month;
  const over = payment.creditBankAppliedUsd > 0;
  const hasAllowance = payment.allowanceCredits.included > 0;
  const creditsPct = hasAllowance
    ? Math.min(
        100,
        (payment.allowanceCredits.used / payment.allowanceCredits.included) *
          100,
      )
    : 0;
  const computeShare =
    summary.totalUsd > 0
      ? Math.round((summary.computeUsd / summary.totalUsd) * 100)
      : 0;
  const onchainShare = 100 - computeShare;

  return {
    turns,
    toolCalls,
    txns,
    hasToolData,
    hasOutcomeData,
    over,
    hasAllowance,
    creditsPct,
    computeShare,
    onchainShare,
  };
}

export function SpendBreakdownSection({ month }: { month: MonthlyStatement }) {
  const { summary } = month;
  const {
    turns,
    toolCalls,
    txns,
    hasToolData,
    hasOutcomeData,
    computeShare,
    onchainShare,
  } = monthActivityStats(month);

  return (
    <section className="flex flex-col gap-2.5">
      <SectionHeading
        title="Spend breakdown"
        detail={
          summary.totalUsd > 0
            ? `${computeShare}% compute · ${onchainShare}% on-chain`
            : "No spend yet"
        }
        hint={
          summary.managedMarkupUsd > 0
            ? `${SPEND_BREAKDOWN_HINT} Compute includes ${usd(summary.managedMarkupUsd)} managed markup on third-party agents.`
            : SPEND_BREAKDOWN_HINT
        }
      />
      <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
        <StatTile
          label="Models"
          value={usd(summary.modelUsd)}
          detail={`${turns} turns`}
        />
        <StatTile
          label="Tool calls"
          value={hasToolData ? usd(summary.toolUsd) : usd(0)}
          muted={!hasToolData}
          detail={hasToolData ? `${toolCalls} calls` : "No charges"}
        />
        <StatTile
          label="On-chain"
          value={hasOutcomeData ? usd(summary.onchainUsd) : usd(0)}
          muted={!hasOutcomeData}
          detail={
            hasOutcomeData
              ? `${txns} txn${txns === 1 ? "" : "s"}`
              : "No charges"
          }
        />
      </div>
    </section>
  );
}

export function AllowanceSettlementSection({
  month,
  showAllowance = true,
  allowanceStatus = "ready",
  allowanceError,
  onRetryAllowance,
  children,
}: {
  /** Null while the statement loads: the allowance row waits, children show. */
  month: MonthlyStatement | null;
  /** Hide when viewing a past month — profile credits only match the current month. */
  showAllowance?: boolean;
  allowanceStatus?: "idle" | "loading" | "ready" | "error";
  allowanceError?: string;
  onRetryAllowance?: () => void;
  children?: ReactNode;
}) {
  if (!showAllowance && !children) return null;
  if (!month) {
    return (
      <AllowanceSettlementFrame>
        {showAllowance ? (
          <AllowanceRow
            status={allowanceStatus === "error" ? "error" : "loading"}
            error={allowanceError}
            onRetry={onRetryAllowance}
          />
        ) : null}
        {children}
      </AllowanceSettlementFrame>
    );
  }
  const { payment } = month;
  const { over, hasAllowance, creditsPct } = monthActivityStats(month);

  return (
    <AllowanceSettlementFrame>
      {showAllowance && allowanceStatus === "ready" && hasAllowance ? (
        <>
          <div className="border-aomi-border flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
            <span className="text-aomi-fg type-meta font-medium">
              Monthly allowance
            </span>
            <span className="text-aomi-muted type-meta font-mono tabular-nums">
              <span className="text-aomi-fg font-medium">
                {usd(
                  Math.max(
                    0,
                    payment.allowanceCredits.included -
                      payment.allowanceCredits.used,
                  ) / 100,
                )}
              </span>{" "}
              of {usd(payment.allowanceCredits.included / 100)} left ·{" "}
              {usd(payment.allowanceCredits.used / 100)} used
            </span>
          </div>
          <div className="flex flex-col gap-2.5 px-4 py-3.5 sm:px-5">
            <Meter pct={creditsPct} over={over} />
            <span className="text-aomi-muted type-meta leading-snug">
              Paid via {payment.settledVia}.{" "}
              {over
                ? `${usd(payment.creditBankAppliedUsd)} applied from your added balance beyond your ${usd(
                    payment.allowanceAppliedUsd,
                  )} monthly allowance.`
                : `Compute fully covered by your allowance (${usd(
                    payment.allowanceAppliedUsd,
                  )} applied).`}
              {payment.onchainNote.trim() && (
                <> On-chain fees {payment.onchainNote.trim()}.</>
              )}
            </span>
          </div>
        </>
      ) : showAllowance ? (
        <AllowanceRow
          status={allowanceStatus}
          error={allowanceError}
          onRetry={onRetryAllowance}
          summary={
            hasAllowance
              ? `${usd(payment.allowanceCredits.used / 100)} / ${usd(payment.allowanceCredits.included / 100)} used`
              : undefined
          }
        />
      ) : null}
      {children}
    </AllowanceSettlementFrame>
  );
}

/** Same element tree with or without a statement, so children never remount. */
function AllowanceSettlementFrame({ children }: { children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <SectionHeading
        title="Allowance & settlement"
        detail="How usage is paid"
      />
      <div className="border-aomi-border bg-aomi-raised overflow-hidden rounded-card border">
        {children}
      </div>
    </section>
  );
}

function AllowanceRow({
  status,
  error,
  onRetry,
  summary,
}: {
  status: "idle" | "loading" | "ready" | "error";
  error?: string;
  onRetry?: () => void;
  summary?: string;
}) {
  return (
    <div className="border-aomi-border flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
      <span className="text-aomi-fg type-meta font-medium">
        Monthly allowance
      </span>
      <span className="text-aomi-muted type-meta">
        {status === "loading" || status === "idle" ? (
          <CircleNotchIcon
            aria-label="Loading"
            className="inline size-3.5 animate-spin motion-reduce:animate-none"
          />
        ) : (
          (summary ?? "Unavailable")
        )}
        {status === "error" && onRetry ? (
          <button
            type="button"
            title={error}
            onClick={onRetry}
            className="hover:text-aomi-fg ml-2 underline underline-offset-2"
          >
            Retry
          </button>
        ) : null}
      </span>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Meter                                                                   */
/* ---------------------------------------------------------------------- */

export function Meter({ pct, over }: { pct: number; over?: boolean }) {
  // Flat fills (aomi reads flat): sky accent normally, pink once over allowance.
  return (
    <div className="bg-aomi-surface-2 h-1.5 w-full overflow-hidden rounded-full">
      <div
        className={`h-full rounded-full ${over ? "bg-aomi-pink" : "bg-aomi-accent"}`}
        style={{ width: `${Math.max(pct, 2)}%` }}
      />
    </div>
  );
}
