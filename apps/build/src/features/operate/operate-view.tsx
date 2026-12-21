import type { UserProjectRef } from "@aomi-labs/deploy";
import { UrlLink as Link } from "@/components/url-link";
import {
  useLocation,
  useRouter,
  type RouterHistory,
} from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { ControlPlaneLink } from "@/components/control-plane/control-plane-link";
import { useGitHubSession } from "@/components/control-plane/github-session-context";
import { LoadingPanel } from "@/components/control-plane/state-panels";
import {
  buildQueryKeys,
  buildQueryStaleTime,
  githubAccountKey,
} from "@/lib/query-keys";
import { operateFetch, operatePaymentsFetch, type OperateKind } from "./client";
import {
  countLabel,
  numberLabel,
  percentLabel,
  unitLabel,
  usdLabel,
} from "./format";
import { TransactionRows } from "./tx-rows";
import {
  EMPTY_LOGS_PAGE_FILTER,
  LogRows,
  type LogsPageFilter,
} from "./log-rows";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import {
  aomiButton,
  dataTable,
  EmptyState,
  PillDropdown,
  StatusPill,
  type StatusTone,
} from "@aomi-labs/widget/controls";
import { Card } from "./table";
import { SectionHeader } from "@aomi-labs/widget/host-composition";

// OperateView renders every operate surface except Channels, which has its own
// dedicated ChannelsView (register form + table) instead of the generic
// kind-indexed rows below.
export type ViewKind = Exclude<OperateKind, "channels" | "usage">;

type OperatePayload = {
  /** The real projects among the agents shown; empty when the builder has none. */
  projects?: UserProjectRef[];
  transactions?: Array<Record<string, any>>;
  daily?: Array<Record<string, any>>;
  breakdown?: Array<Record<string, any>>;
  statement?: Record<string, any> | null;
  logs?: Array<Record<string, any>>;
  agents?: Array<Record<string, any>>;
  dashboardLinks?: Array<Record<string, any>>;
  monitoring?: Record<string, any> | null;
  platformMetrics?: Array<Record<string, any>>;
  payments?: Record<string, any> | null;
  nextCursor?: unknown | null;
};

type PaymentPayload = {
  payments?: Record<string, any> | null;
};

type PaymentState = {
  payments: Record<string, any> | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
};

const meta: Record<ViewKind, { title: string; summary?: string }> = {
  transactions: { title: "Transactions" },
  logs: {
    title: "Logs",
    summary:
      "Review tool calls and model usage. Search and row filters apply to loaded records.",
  },
  observability: {
    title: "Health",
    summary:
      "Review runtime metrics and past deployments. Check Agents for current readiness.",
  },
};

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

function projectLabel({ project }: UserProjectRef) {
  return project.repositoryLink || `Source #${project.id}`;
}

/** Keep shareable filters in the current history entry. */
function syncQuery(
  history: RouterHistory,
  patch: Record<string, string | null>,
) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(patch)) {
    if (value == null || value === "") url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history.replace(url.pathname + url.search + url.hash, history.location.state);
  history.flush();
}

/** "No transactions yet": the shared empty state in a table frame. */
function NoRows({
  title,
  description,
  actionHref,
  actionLabel,
}: {
  title: string;
  description?: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className={dataTable.frame}>
      <EmptyState
        title={`No ${title.toLowerCase()} yet`}
        description={description}
        action={
          actionHref && actionLabel ? (
            <Link
              href={actionHref}
              preload={false}
              className={aomiButton({ variant: "primary" })}
            >
              {actionLabel}
            </Link>
          ) : null
        }
      />
    </div>
  );
}

function agentDetailHref(agent: Record<string, any>): string | null {
  const agentId = Number(agent.agentId);
  if (!Number.isSafeInteger(agentId) || agentId <= 0) {
    return null;
  }
  return `/operate/observability/${agentId}`;
}

/** An agent's runtime state: loaded and serving, deployed but not loaded,
 * or switched off. */
const AGENT_TONE: Record<string, StatusTone> = {
  healthy: "success",
  not_loaded: "warning",
  inactive: "neutral",
};

function Sparkline({ points }: { points: number[] }) {
  const max = Math.max(...points, 1);
  const step = points.length > 1 ? 100 / (points.length - 1) : 100;
  const path = points
    .map(
      (p, i) => `${(i * step).toFixed(1)},${(23 - (p / max) * 20).toFixed(1)}`,
    )
    .join(" ");
  return (
    <svg
      viewBox="0 0 100 24"
      preserveAspectRatio="none"
      className="text-aomi-accent h-6 w-full"
      aria-hidden
    >
      <polyline
        points={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** 24h count tile with an hourly sparkline; renders nothing without data. */
function TrendTile({
  label,
  count,
  series,
}: {
  label: string;
  count: unknown;
  series?: number[] | null;
}) {
  return (
    <div className="min-w-0">
      <div className="text-aomi-muted">{label}</div>
      <div className="text-aomi-fg type-section tabular-nums">
        {countLabel(count)}
      </div>
      {series?.length ? <Sparkline points={series} /> : null}
    </div>
  );
}

type ViewState = {
  txAgentFilter: string | null;
  setTxAgentFilter: (agent: string | null) => void;
  txOpen: string | null;
  setTxOpen: (id: string | null) => void;
  logsFilter: LogsPageFilter;
  setLogsFilter: (filter: LogsPageFilter) => void;
  logOpen: string | null;
  setLogOpen: (id: string | null) => void;
};

function Rows({
  kind,
  payload,
  view,
  payment,
}: {
  kind: ViewKind;
  payload: OperatePayload;
  view: ViewState;
  payment: PaymentState | null;
}) {
  const { history } = useRouter();
  if (kind === "transactions") {
    const rows = payload.transactions ?? [];
    if (!rows.length)
      return (
        <NoRows
          title="Transactions"
          description="On-chain actions from your agents show up here after chat activity."
          actionHref="/agents"
          actionLabel="Open Agents"
        />
      );
    const agents = [...new Set(rows.map((tx) => String(tx.agent)))];
    return (
      <TransactionRows
        rows={rows}
        agents={agents}
        agentFilter={view.txAgentFilter}
        onAgentFilterChange={(agent) => {
          view.setTxAgentFilter(agent);
          syncQuery(history, { agent });
        }}
        openId={view.txOpen}
        onToggle={(id) => {
          view.setTxOpen(id);
          syncQuery(history, { tx: id });
        }}
      />
    );
  }

  if (kind === "logs") {
    const rows = payload.logs ?? [];
    if (!rows.length) return <NoRows title="Logs" />;
    const agents = [...new Set(rows.map((row) => String(row.agent)))];
    const tools = [
      ...new Set(
        rows.filter((row) => row.tool != null).map((row) => String(row.tool)),
      ),
    ];
    return (
      <LogRows
        rows={rows}
        agents={agents}
        tools={tools}
        filter={view.logsFilter}
        onFilterChange={(filter) => {
          view.setLogsFilter(filter);
          syncQuery(history, {
            agent: filter.agent,
            tool: filter.tool,
            errors: filter.errorsOnly ? "1" : null,
            payments: filter.paymentsOnly ? "1" : null,
          });
        }}
        openId={view.logOpen}
        onToggle={view.setLogOpen}
      />
    );
  }

  const agents = payload.agents ?? [];
  if (!agents.length) return <NoRows title="Health" />;
  const monitoring = payload.monitoring;
  const platformMetrics = payload.platformMetrics ?? [];
  const dashboardLinks = payload.dashboardLinks ?? [];
  const payments = payment?.payments ?? payload.payments;
  const paymentSummary = payments?.summary;
  return (
    <div className="space-y-4">
      <div className="border-aomi-border bg-aomi-raised rounded-card type-row flex flex-wrap items-center justify-between gap-3 border px-4 py-2.5 font-normal">
        <div>
          <span className="text-aomi-muted">Monitoring</span>{" "}
          <span className="text-aomi-fg">
            {monitoring?.status ?? "unconfigured"}
          </span>
          {monitoring?.windowSeconds ? (
            <span className="text-aomi-muted">
              {" "}
              · {Math.round(Number(monitoring.windowSeconds) / 60)}m window
            </span>
          ) : null}
        </div>
        {dashboardLinks.length ? (
          <div className="flex flex-wrap gap-2">
            {dashboardLinks.map((link, index) => (
              <a
                key={`${link.url}-${index}`}
                href={String(link.url)}
                target="_blank"
                rel="noreferrer"
                className={aomiButton({ size: "sm" })}
              >
                {link.label || "Open dashboard"}
              </a>
            ))}
          </div>
        ) : null}
      </div>

      {payment?.loading ? (
        <div className="border-aomi-border bg-aomi-raised rounded-card border px-4 py-3">
          <div className="text-aomi-fg type-row font-normal">
            Payment health
          </div>
          <div className="text-aomi-muted type-meta mt-2">
            Loading payment health…
          </div>
        </div>
      ) : payment?.error ? (
        <div className="bg-aomi-danger-tint rounded-card px-4 py-3">
          <div className="text-aomi-fg type-row font-normal">
            Payment health
          </div>
          <div className="text-aomi-danger type-meta mt-1">{payment.error}</div>
          <button
            type="button"
            onClick={payment.retry}
            className={aomiButton({ size: "sm", className: "mt-2" })}
          >
            Retry
          </button>
        </div>
      ) : payments?.available ||
        (Array.isArray(payments?.resources) && payments.resources.length) ? (
        <section className="flex flex-col gap-2">
          <SectionHeader
            as="h2"
            size="page"
            title="Payment health"
            detail="24h activity"
            help="Outstanding is the live recipient-bucket balance."
          />
          <div className="border-aomi-border bg-aomi-raised rounded-card type-meta grid grid-cols-2 gap-3 border px-4 py-3 lg:grid-cols-4">
            <div>
              <div className="text-aomi-muted">Priced calls</div>
              <div className="text-aomi-fg type-section tabular-nums">
                {countLabel(paymentSummary?.pricedCalls)}
              </div>
            </div>
            <div>
              <div className="text-aomi-muted">Accrued</div>
              <div className="text-aomi-fg type-section tabular-nums">
                {usdLabel(paymentSummary?.accruedUsd)}
              </div>
            </div>
            <div>
              <div className="text-aomi-muted">Settled</div>
              <div className="text-aomi-fg type-section tabular-nums">
                {usdLabel(paymentSummary?.settledUsd)}
              </div>
            </div>
            <div>
              <div className="text-aomi-muted">Outstanding</div>
              <div
                className={`type-section tabular-nums ${
                  Number(paymentSummary?.outstandingUsd ?? 0) > 0
                    ? "text-aomi-warning"
                    : "text-aomi-success"
                }`}
              >
                {usdLabel(paymentSummary?.outstandingUsd)}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <SectionHeader
          as="h2"
          size="page"
          title="Agents"
          count={agents.length}
        />
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {agents.map((agent) => {
            const metrics = agent.metrics ?? {};
            const hasTrend =
              metrics.chats24h != null ||
              metrics.toolCalls24h != null ||
              metrics.transactions24h != null;
            const hasErrorSplit =
              metrics.toolErrorRate != null || metrics.txErrorRate != null;
            const lifecycle = [
              agent.sdkVersion ? `SDK ${agent.sdkVersion}` : null,
              Object.keys(agent.pricing?.config?.resources ?? {}).length
                ? `${Object.keys(agent.pricing.config.resources).length} priced tool${Object.keys(agent.pricing.config.resources).length === 1 ? "" : "s"}`
                : null,
              metrics.coldStartMs != null
                ? `cold start ${unitLabel(metrics.coldStartMs, "ms", 0)}`
                : null,
            ].filter(Boolean);
            const detailHref = agentDetailHref(agent);
            const card = (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="type-row truncate font-normal">
                      {agent.agent}
                    </div>
                    <div className="text-aomi-muted type-meta truncate">
                      {agent.releaseTag ?? "No release"}
                    </div>
                  </div>
                  <StatusPill
                    dot
                    tone={AGENT_TONE[String(agent.status)] ?? "neutral"}
                  >
                    {capitalize(
                      String(agent.status ?? "unknown").replace(/_/g, " "),
                    )}
                  </StatusPill>
                </div>
                {hasTrend ? (
                  <div className="type-meta mt-3 grid grid-cols-3 gap-x-3">
                    <TrendTile
                      label="Chats 24h"
                      count={metrics.chats24h}
                      series={metrics.chatsHourly}
                    />
                    <TrendTile
                      label="Tool calls 24h"
                      count={metrics.toolCalls24h}
                      series={metrics.toolCallsHourly}
                    />
                    <TrendTile
                      label="Tx 24h"
                      count={metrics.transactions24h}
                      series={metrics.transactionsHourly}
                    />
                  </div>
                ) : null}
                <div className="type-meta mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
                  {hasTrend ? null : (
                    <div>
                      <div className="text-aomi-muted">Requests/min</div>
                      <div className="text-aomi-fg font-medium">
                        {numberLabel(metrics.requestsPerMinute)}
                      </div>
                    </div>
                  )}
                  <div>
                    <div className="text-aomi-muted">
                      {hasErrorSplit ? "Chat errors" : "Error rate"}
                    </div>
                    <div className="text-aomi-fg font-medium">
                      {percentLabel(metrics.errorRate)}
                    </div>
                  </div>
                  {hasErrorSplit ? (
                    <>
                      <div>
                        <div className="text-aomi-muted">Tool errors</div>
                        <div className="text-aomi-fg font-medium">
                          {percentLabel(metrics.toolErrorRate)}
                        </div>
                      </div>
                      <div>
                        <div className="text-aomi-muted">Tx failures</div>
                        <div className="text-aomi-fg font-medium">
                          {percentLabel(metrics.txErrorRate)}
                        </div>
                      </div>
                    </>
                  ) : null}
                  <div>
                    <div className="text-aomi-muted">P95 latency</div>
                    <div className="text-aomi-fg font-medium">
                      {unitLabel(metrics.p95LatencyMs, "ms", 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-aomi-muted">Inflight</div>
                    <div className="text-aomi-fg font-medium">
                      {numberLabel(metrics.inflightRequests, 0)}
                    </div>
                  </div>
                </div>
                {lifecycle.length ? (
                  <div className="border-aomi-border text-aomi-muted type-meta mt-3 border-t pt-2">
                    {lifecycle.join(" · ")}
                  </div>
                ) : null}
              </>
            );
            const key = String(agent.agentId);
            const className =
              "border-aomi-border bg-aomi-raised rounded-card border px-4 py-3";
            return detailHref ? (
              <ControlPlaneLink
                key={key}
                href={detailHref}
                aria-label={`Open ${agent.agent} observability details`}
                className={`${className} hover:bg-aomi-hover focus-visible:ring-aomi-ring transition focus-visible:outline-none focus-visible:ring-1`}
              >
                {card}
              </ControlPlaneLink>
            ) : (
              <div key={key} className={className}>
                {card}
              </div>
            );
          })}
        </div>
      </section>

      {platformMetrics.length ? (
        <Card title="Platform metrics">
          <table className={dataTable.table}>
            <thead className={dataTable.head}>
              <tr>
                <th className={dataTable.th}>Metric</th>
                <th className={dataTable.th}>Value</th>
                <th className={dataTable.th}>Scope</th>
              </tr>
            </thead>
            <tbody className={dataTable.body}>
              {platformMetrics.map((metric, index) => (
                <tr key={`${metric.label}-${index}`}>
                  <td className={dataTable.td}>
                    <div>{metric.label}</div>
                    {metric.description ? (
                      <div className="text-aomi-muted type-meta">
                        {metric.description}
                      </div>
                    ) : null}
                  </td>
                  <td className={dataTable.td}>
                    {unitLabel(metric.value, String(metric.unit ?? ""))}
                  </td>
                  <td className={`${dataTable.td} text-aomi-muted`}>
                    {metric.scope}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : null}
    </div>
  );
}

function projectIdFromSearch(raw: string | null): number | null {
  if (!raw) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function OperateView({ kind }: { kind: ViewKind }) {
  const { account } = useGitHubSession();
  const searchParams = new URLSearchParams(
    useLocation({ select: (location) => location.searchStr }),
  );
  const projectFromUrl = projectIdFromSearch(searchParams.get("project"));
  const agentFromUrl = searchParams.get("agent");
  const toolFromUrl = searchParams.get("tool");
  const errorsFromUrl = searchParams.get("errors") === "1";
  const paymentsFromUrl = searchParams.get("payments") === "1";
  const txFromUrl = searchParams.get("tx");
  const accountKey = githubAccountKey(account.githubLogin);
  const [projectId, setSourceId] = useState<number | null>(projectFromUrl);
  const [txAgentFilter, setTxAgentFilter] = useState<string | null>(
    agentFromUrl,
  );
  const [txOpen, setTxOpen] = useState<string | null>(txFromUrl);
  const [logsFilter, setLogsFilter] = useState<LogsPageFilter>({
    ...EMPTY_LOGS_PAGE_FILTER,
    agent: agentFromUrl,
    tool: toolFromUrl,
    errorsOnly: errorsFromUrl,
    paymentsOnly: paymentsFromUrl,
  });
  const [logOpen, setLogOpen] = useState<string | null>(null);
  const [paginationError, setPaginationError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = buildQueryKeys.operate(
    accountKey ?? "unavailable",
    kind,
    projectId,
  );
  const dataQuery = useQuery({
    queryKey,
    queryFn: () => operateFetch<OperatePayload>(kind, { projectId }),
    enabled: account.signedIn && accountKey !== null,
    staleTime: buildQueryStaleTime.operate,
  });
  // The payment ledger is optional and source-scoped. Start it only after the
  // monitoring snapshot has resolved so a slow ledger never holds the page.
  const paymentQuery = useQuery({
    queryKey: buildQueryKeys.operate(
      accountKey ?? "unavailable",
      "payments",
      projectId,
    ),
    queryFn: () => operatePaymentsFetch<PaymentPayload>({ projectId }),
    enabled:
      kind === "observability" &&
      dataQuery.isSuccess &&
      account.signedIn &&
      accountKey !== null,
    staleTime: buildQueryStaleTime.operate,
  });
  const payload = dataQuery.data ?? null;
  const loading = dataQuery.isPending;
  const queryError =
    dataQuery.error && !dataQuery.data
      ? dataQuery.error instanceof Error
        ? dataQuery.error.message
        : String(dataQuery.error)
      : null;
  const error = paginationError ?? queryError;
  const payment: PaymentState | null =
    kind === "observability"
      ? {
          payments: paymentQuery.data?.payments ?? null,
          loading: paymentQuery.isLoading,
          error: paymentQuery.isError
            ? paymentQuery.error instanceof Error
              ? paymentQuery.error.message
              : String(paymentQuery.error)
            : null,
          retry: () => {
            void paymentQuery.refetch();
          },
        }
      : null;
  const projects = useMemo(() => payload?.projects ?? [], [payload?.projects]);
  const canPage = kind === "transactions" || kind === "logs";
  const nextCursor = canPage ? payload?.nextCursor : null;

  useEffect(() => {
    if (projectFromUrl != null) setSourceId(projectFromUrl);
  }, [projectFromUrl]);

  // Deep links (?agent=&tool=&errors=&tx=) win over local filter state so a
  // pasted investigation URL always lands on what it pointed at.
  useEffect(() => {
    if (agentFromUrl != null) {
      setTxAgentFilter(agentFromUrl);
      setLogsFilter((current) => ({ ...current, agent: agentFromUrl }));
    }
  }, [agentFromUrl]);
  useEffect(() => {
    if (toolFromUrl != null) {
      setLogsFilter((current) => ({ ...current, tool: toolFromUrl }));
    }
  }, [toolFromUrl]);
  useEffect(() => {
    if (txFromUrl != null) setTxOpen(txFromUrl);
  }, [txFromUrl]);
  useEffect(() => {
    setPaginationError(null);
  }, [accountKey, kind, projectId]);

  if (account.loading) {
    return (
      <div className={pageFrame}>
        <LoadingPanel label="Checking GitHub session..." />
      </div>
    );
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setPaginationError(null);
    try {
      const next = await operateFetch<OperatePayload>(kind, {
        projectId,
        cursor: nextCursor,
      });
      queryClient.setQueryData<OperatePayload>(queryKey, (current) => {
        if (!current) {
          return next;
        }
        let merged: OperatePayload;
        if (kind === "transactions") {
          merged = {
            ...next,
            projects: current.projects ?? next.projects,
            transactions: [
              ...(current.transactions ?? []),
              ...(next.transactions ?? []),
            ],
          };
        } else if (kind === "logs") {
          merged = {
            ...next,
            projects: current.projects ?? next.projects,
            logs: [...(current.logs ?? []), ...(next.logs ?? [])],
          };
        } else {
          merged = next;
        }
        return merged;
      });
    } catch (err) {
      setPaginationError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingMore(false);
    }
  }

  const view: ViewState = {
    txAgentFilter,
    setTxAgentFilter,
    txOpen,
    setTxOpen,
    logsFilter,
    setLogsFilter,
    logOpen,
    setLogOpen,
  };

  return (
    <div className={pageFrame}>
      <PageHeader
        title={meta[kind].title}
        description={meta[kind].summary ? <p>{meta[kind].summary}</p> : null}
        actions={
          projects.length ? (
            <PillDropdown
              label="Filter by source repository"
              prefix="Repository"
              align="end"
              value={projectId == null ? "" : String(projectId)}
              onChange={(value) => setSourceId(value ? Number(value) : null)}
              options={[
                { id: "", label: "All" },
                ...projects.map((ref) => ({
                  id: String(ref.project.id),
                  label: projects.some(other => other.project.id !== ref.project.id && projectLabel(other) === projectLabel(ref))
                    ? `${projectLabel(ref)} (#${ref.project.id})`
                    : projectLabel(ref),
                })),
              ]}
            />
          ) : null
        }
      />
      {loading ? (
        <LoadingPanel label="Loading" />
      ) : error ? (
        <div className="bg-aomi-danger-tint text-aomi-danger rounded-card type-row px-4 py-3 font-normal">
          {error}
        </div>
      ) : payload ? (
        <>
          <Rows kind={kind} payload={payload} view={view} payment={payment} />
          {nextCursor ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className={aomiButton()}
              >
                {loadingMore ? "Loading" : kind === "logs" ? "Load older records" : "Load more"}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
