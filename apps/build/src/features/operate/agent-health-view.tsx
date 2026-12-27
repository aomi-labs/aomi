// Per-agent drill-down dashboard shared by the live product route and the fixture
// design harness. Product data is rendered as received; empty series are an
// honest no-data state rather than substituted example values.

import { ArrowLeftIcon, ArrowSquareOutIcon } from "@aomi-labs/widget/icons";
import type { AgentFixture } from "@/features/operate/fixtures";

import type { ObservabilityWindow } from "./client";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import {
  aomiButton,
  dataTable,
  EmptyState,
  Segmented,
  StatusPill,
  type StatusTone,
  ago,
  formatCount,
  formatCredits,
  formatDuration,
  formatTime,
  plural,
  RowCaret,
} from "@aomi-labs/widget/controls";
import { TransactionStatus } from "./tx-rows";

const WINDOW_SECONDS = {
  "1h": 3600,
  "24h": 86400,
  "7d": 604800,
  "30d": 2592000,
};

/** A chart's time axis: how long before now. */
const before = (seconds: number) => ago(-seconds, 0);

function BarChart({
  series,
  height = 96,
}: {
  series: Array<{ values: number[]; className: string }>;
  height?: number;
}) {
  if (!series.some((item) => item.values.length)) {
    return (
      <div
        className="text-aomi-muted type-meta flex items-center justify-center"
        style={{ height }}
      >
        No data in this window.
      </div>
    );
  }
  const max = Math.max(...series.flatMap((s) => s.values), 1);
  const n = Math.max(...series.map((s) => s.values.length), 1);
  const band = 100 / n;
  return (
    <svg
      viewBox={`0 0 100 ${height}`}
      preserveAspectRatio="none"
      className="w-full"
      style={{ height }}
      aria-hidden
    >
      {series.map((s, si) => {
        const w = (band * 0.7) / series.length;
        return s.values.map((v, i) => {
          const h = (v / max) * (height - 8);
          return (
            <rect
              key={`${si}-${i}`}
              x={i * band + band * 0.15 + si * w}
              y={height - h}
              width={w}
              height={h}
              className={s.className}
              rx={0.4}
            />
          );
        });
      })}
    </svg>
  );
}

export function LatencyChart({
  values,
  window = "24h",
  height = 96,
}: {
  values: Array<number | null>;
  window?: ObservabilityWindow;
  height?: number;
}) {
  const samples = values.filter(
    (value): value is number => value !== null && Number.isFinite(value),
  );
  if (!samples.length) {
    return (
      <div
        className="text-aomi-muted type-meta flex items-center justify-center"
        style={{ height }}
      >
        No latency samples in the selected {window} window.
      </div>
    );
  }
  const max = Math.max(...samples, 1);
  const point = (value: number, index: number) => {
    const x = values.length > 1 ? (index / (values.length - 1)) * 100 : 50;
    const y = height - 6 - (value / max) * (height - 14);
    return { x, y };
  };
  const segments = values.reduce<Array<Array<{ x: number; y: number }>>>(
    (all, value, index) => {
      if (value === null || !Number.isFinite(value)) {
        all.push([]);
      } else {
        all[all.length - 1]?.push(point(value, index));
      }
      return all;
    },
    [[]],
  );
  return (
    <div
      className="relative"
      style={{ height }}
      role="img"
      aria-label={`P95 turn latency: ${plural(samples.length, "sample")} in the selected ${window} window`}
    >
      <svg
        viewBox={`0 0 100 ${height}`}
        preserveAspectRatio="none"
        className="text-aomi-accent w-full"
        style={{ height }}
        aria-hidden
      >
        {segments.map((segment, index) =>
          segment.length > 1 ? (
            <polyline
              className="aui-draw"
              key={index}
              points={segment.map(({ x, y }) => `${x},${y}`).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          ) : null,
        )}
      </svg>
      {values.map((value, index) => {
        if (value === null || !Number.isFinite(value)) return null;
        const { x, y } = point(value, index);
        const secondsAgo =
          ((values.length - 1 - index) * WINDOW_SECONDS[window]) / 24;
        const label = `${before(secondsAgo)}: ${formatDuration(value)}`;
        return (
          <span
            key={index}
            title={label}
            className="bg-aomi-accent-strong absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ left: `${x}%`, top: y }}
          />
        );
      })}
    </div>
  );
}

function Tile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "bad" | "warn";
}) {
  return (
    <div className="border-aomi-border bg-aomi-raised rounded-card border px-4 py-3">
      <div className="text-aomi-muted type-meta">{label}</div>
      <div
        className={`type-section-page tabular-nums ${tone === "bad" ? "text-aomi-danger" : tone === "warn" ? "text-aomi-warning" : "text-aomi-fg"}`}
      >
        {value}
      </div>
      {sub ? <div className="text-aomi-muted type-meta">{sub}</div> : null}
    </div>
  );
}

/** A titled card. `table` drops the body padding so a table fills it. */
function Panel({
  title,
  right,
  table = false,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  table?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="border-aomi-border bg-aomi-raised rounded-card overflow-hidden border">
      <div className="border-aomi-border flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <span className="text-aomi-fg type-row font-normal">{title}</span>
        {right}
      </div>
      <div className={table ? "overflow-x-auto" : "px-4 py-3"}>{children}</div>
    </div>
  );
}

/** An agent's runtime state: loaded and serving, deployed but not loaded,
 * or switched off. */
const AGENT_TONE: Record<string, StatusTone> = {
  healthy: "success",
  not_loaded: "warning",
  inactive: "neutral",
};

export function AgentHealthView({
  agent,
  displayName,
  example = false,
  dashboardHref,
  window = "24h",
  onWindowChange,
  onBack,
  onOpenTrace,
  onOpenTx,
}: {
  agent: AgentFixture;
  displayName?: string;
  example?: boolean;
  dashboardHref?: string | null;
  window?: ObservabilityWindow;
  onWindowChange?: (window: ObservabilityWindow) => void;
  onBack: () => void;
  onOpenTrace: (tool: string) => void;
  onOpenTx: (txId: string) => void;
}) {
  const { meta, detail } = agent;
  const seconds = WINDOW_SECONDS[window];
  const latencySamples = detail.p95Hourly.filter(
    (value): value is number => value !== null && Number.isFinite(value),
  );
  const recentTx = agent.transactions.slice(0, 4);
  const recentEvents = agent.logs
    .filter((log) => log.kind === "event")
    .slice(0, 4);
  return (
    <div className={pageFrame}>
      <PageHeader
        leading={
          <button
            type="button"
            aria-label="Back to observability"
            onClick={onBack}
            className={aomiButton({ size: "icon" })}
          >
            <ArrowLeftIcon className="size-4" />
          </button>
        }
        title={displayName ?? meta.name}
        badges={
          <>
            {example ? (
              <StatusPill title="Live data for this view isn't connected yet — showing example data.">
                Example data
              </StatusPill>
            ) : null}
            <StatusPill dot tone={AGENT_TONE[meta.status] ?? "neutral"}>
              {String(meta.status).replace(/_/g, " ")}
            </StatusPill>
            {meta.families.map((family) => (
              <StatusPill key={family}>{family}</StatusPill>
            ))}
          </>
        }
        description={
          <p>
            {[
              meta.releaseTag &&
                `${meta.releaseTag} · SDK ${meta.sdkVersion ?? "–"}`,
              meta.repo !== "–" && meta.repo,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        }
        actions={
          <>
            <Segmented
              label="Activity time range"
              value={window}
              disabled={!onWindowChange}
              onChange={(range) => onWindowChange?.(range)}
              options={(["1h", "24h", "7d", "30d"] as const).map((range) => ({
                value: range,
                label: range,
              }))}
            />
            {dashboardHref ? (
              <a
                href={dashboardHref}
                target="_blank"
                rel="noreferrer"
                className={aomiButton()}
              >
                Grafana <ArrowSquareOutIcon className="size-3" />
              </a>
            ) : null}
          </>
        }
      />

      {/* Funnel */}
      <Panel title={`Conversion funnel · ${window}`}>
        <div className="flex flex-wrap items-stretch gap-0">
          {detail.funnel.map((stage, i) => {
            const prev = i > 0 ? detail.funnel[i - 1].value : null;
            const conv =
              prev && stage.value !== null
                ? Math.round((stage.value / prev) * 100)
                : null;
            return (
              <div key={stage.label} className="flex items-center">
                {i > 0 ? (
                  <div className="text-aomi-muted type-meta px-3 text-center">
                    <div>→</div>
                    <div>{prev ? `${conv}%` : "–"}</div>
                  </div>
                ) : null}
                <div className="bg-aomi-surface-2 rounded-control min-w-28 px-4 py-3 text-center">
                  <div className="type-title-page tabular-nums">
                    {formatCount(stage.value)}
                  </div>
                  <div className="text-aomi-muted type-meta">{stage.label}</div>
                </div>
              </div>
            );
          })}
          <div className="text-aomi-muted type-meta ml-auto flex flex-col justify-center pl-4">
            {detail.funnelNote.map((note) => (
              <div key={note}>{note}</div>
            ))}
          </div>
        </div>
      </Panel>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
        {detail.kpis.map((kpi) => (
          <Tile
            key={kpi.label}
            label={kpi.label}
            value={kpi.value}
            sub={kpi.sub}
            tone={kpi.tone}
          />
        ))}
      </div>

      {/* Charts */}
      <div className="grid gap-2 lg:grid-cols-3">
        <Panel
          title={`Activity · ${window}`}
          right={
            <span className="text-aomi-muted type-meta flex items-center gap-3">
              <span className="flex items-center gap-1">
                <span className="rounded-control bg-aomi-success size-2" />{" "}
                chats
              </span>
              <span className="flex items-center gap-1">
                <span className="bg-aomi-accent rounded-control size-2" /> tool
                calls
              </span>
            </span>
          }
        >
          <BarChart
            series={[
              {
                values: detail.toolCallsHourly,
                className: "fill-aomi-accent",
              },
              { values: detail.chatsHourly, className: "fill-aomi-success" },
            ]}
          />
          <div className="text-aomi-muted type-label mt-1 flex justify-between">
            {[1, 0.75, 0.5, 0.25, 0]
              .map((fraction) => before(seconds * fraction))
              .map((label) => (
                <span key={label}>{label}</span>
              ))}
          </div>
        </Panel>
        <Panel
          title="P95 turn latency"
          right={
            <span className="text-aomi-muted type-meta">
              seconds · {window}
            </span>
          }
        >
          <LatencyChart values={detail.p95Hourly} window={window} />
          <div className="text-aomi-muted type-label mt-1 flex justify-between">
            <span>{before((seconds * 23) / 24)}</span>
            <span>
              peak{" "}
              {latencySamples.length
                ? formatDuration(Math.max(...latencySamples))
                : "–"}
            </span>
            <span>Now</span>
          </div>
          <p className="text-aomi-muted type-meta mt-2">
            {plural(latencySamples.length, "sample")} · Gaps mean no
            measurements.
          </p>
        </Panel>
        <Panel
          title="Credits per day"
          right={
            <span className="text-aomi-muted type-meta">
              7d · from usage ledger
            </span>
          }
        >
          <BarChart
            series={[
              {
                values: detail.creditsDaily.values,
                className: "fill-aomi-accent",
              },
            ]}
          />
          <div className="text-aomi-muted type-label mt-1 flex justify-between">
            <span>{detail.creditsDaily.days[0] ?? "–"}</span>
            <span>
              {detail.creditsDaily.days.at(-1) ?? "–"} ·{" "}
              {formatCredits(detail.creditsDaily.values.at(-1))}
            </span>
          </div>
        </Panel>
      </div>

      {/* Tools table → click a row to open its trace in Logs */}
      <Panel
        table
        title={`Tools · ${window}`}
        right={
          <span className="text-aomi-muted type-meta">
            {detail.toolsSummary}
          </span>
        }
      >
        <table className={dataTable.table}>
          <thead className={dataTable.head}>
            <tr>
              <th className={dataTable.th}>Tool</th>
              <th className={`${dataTable.th} text-right`}>Calls</th>
              <th className={`${dataTable.th} text-right`}>Errors</th>
              <th className={`${dataTable.th} text-right`}>Error rate</th>
              <th className={`${dataTable.th} text-right`}>P95</th>
              <th className={dataTable.th}>Last error</th>
              <th className={`${dataTable.th} w-12`} />
            </tr>
          </thead>
          <tbody className={dataTable.body}>
            {detail.tools.length ? (
              detail.tools.map((row) => (
                <tr
                  key={row.tool}
                  onClick={() => onOpenTrace(row.tool)}
                  className={dataTable.rowInteractive}
                >
                  <td className={`${dataTable.td} type-address`}>
                    {/* The row's click, for the keyboard. */}
                    <button type="button" className="rounded-chip text-left">
                      {row.tool}
                    </button>
                  </td>
                  <td className={`${dataTable.td} text-right tabular-nums`}>
                    {formatCount(row.calls)}
                  </td>
                  <td className={`${dataTable.td} text-right tabular-nums`}>
                    {formatCount(row.errors)}
                  </td>
                  <td
                    className={`${dataTable.td} text-right font-medium tabular-nums ${row.bad ? "text-aomi-danger" : ""}`}
                  >
                    {row.errorRate}
                  </td>
                  <td className={`${dataTable.td} text-right tabular-nums`}>
                    {row.p95}
                  </td>
                  <td className={`${dataTable.td} text-aomi-muted type-meta`}>
                    {row.last}
                  </td>
                  <td className={dataTable.td}>
                    <RowCaret />
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={7} className="p-0">
                  <EmptyState compact title="No tool calls in this window" />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Panel>

      {/* Transactions + right column */}
      <div className="grid gap-2 lg:grid-cols-[1fr_340px]">
        <Panel
          table
          title="Recent transactions"
          right={
            <span className="text-aomi-muted type-meta">{detail.fees24h}</span>
          }
        >
          {recentTx.length ? (
            <table className={dataTable.table}>
              <thead className={dataTable.head}>
                <tr>
                  <th className={dataTable.th}>Time</th>
                  <th className={dataTable.th}>Action</th>
                  <th className={dataTable.th}>Network</th>
                  <th className={dataTable.th}>Status</th>
                  <th className={`${dataTable.th} text-right`}>Fee</th>
                  <th className={`${dataTable.th} text-right`}>Platform fee</th>
                  <th className={`${dataTable.th} w-12`} />
                </tr>
              </thead>
              <tbody className={dataTable.body}>
                {recentTx.map((tx) => (
                  <tr
                    key={tx.id}
                    onClick={() => onOpenTx(tx.id)}
                    className={dataTable.rowInteractive}
                  >
                    <td className={`${dataTable.td} text-aomi-muted type-meta`}>
                      {formatTime(tx.time)}
                    </td>
                    <td className={`${dataTable.td} max-w-64`}>
                      <button
                        type="button"
                        className="rounded-chip block max-w-full truncate text-left"
                      >
                        {tx.description || "Transaction"}
                      </button>
                    </td>
                    <td className={dataTable.td}>{tx.chain}</td>
                    <td className={dataTable.td}>
                      <TransactionStatus status={tx.status} />
                    </td>
                    <td className={`${dataTable.td} text-right tabular-nums`}>
                      {tx.txFee ?? "–"}
                    </td>
                    <td className={`${dataTable.td} text-right tabular-nums`}>
                      {tx.platformFee ?? "–"}
                    </td>
                    <td className={dataTable.td}>
                      <RowCaret />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState
              compact
              title="No transactions"
              description="This agent is read-only."
            />
          )}
        </Panel>

        <div className="flex flex-col gap-2">
          <Panel title="Lifecycle">
            <dl className="type-row space-y-1.5 font-normal">
              {detail.lifecycle.map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <dt className="text-aomi-muted">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          <Panel title="Past deployments">
            <div className="type-row space-y-2 font-normal">
              {detail.releases.length ? (
                detail.releases.map((release) => (
                  <div
                    key={release.id ?? release.tag}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="type-address min-w-0 truncate">
                      {release.tag}
                    </span>
                    <span className="text-aomi-muted type-meta">
                      {release.when}
                    </span>
                    {release.current ? (
                      <StatusPill tone="success">current</StatusPill>
                    ) : (
                      <span className="text-aomi-muted type-meta">
                        {release.note}
                      </span>
                    )}
                  </div>
                ))
              ) : (
                <EmptyState compact title="No past deployments" />
              )}
            </div>
          </Panel>
        </div>
      </div>

      {/* Events */}
      <Panel
        title="Recent events"
        right={
          <span className="text-aomi-muted type-meta">
            agent-filtered · full stream in Logs
          </span>
        }
      >
        <div className="space-y-2">
          {recentEvents.length ? (
            recentEvents.map((entry) => (
              <div
                key={`${entry.at}-${entry.eventType}`}
                className="type-row flex items-baseline justify-between gap-3 font-normal"
              >
                <span
                  className={`min-w-0 truncate ${entry.status === "error" ? "text-aomi-danger" : ""}`}
                >
                  {entry.summary}
                </span>
                <span className="text-aomi-muted type-meta shrink-0">
                  {entry.eventType} · {entry.at}
                </span>
              </div>
            ))
          ) : (
            <EmptyState compact title="No recent events" />
          )}
        </div>
      </Panel>
    </div>
  );
}
