import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Aomi } from "@aomi-labs/client";
import { PlusIcon } from "@aomi-labs/widget/icons";
import {
  aomiButton,
  PackageTile,
  Segmented,
  StatusPill,
} from "@aomi-labs/widget/host-composition";

import { UrlLink as Link } from "@/components/url-link";
import { ListPanel } from "@/components/control-plane/list-panel";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import { operateFetch } from "@/features/operate/client";

import { agentsUsingPackage, shortName, type Package } from "./client";
import { useAgents, usePackages, usePublisher } from "./hooks";
import { channelLabel } from "./inventory-view";
import { AgentMark, Card, Cell, HeaderNote, ListHeader, Row } from "./ui";
import {
  formatCount,
  formatCredits,
  formatDate,
  formatMs,
  formatUsd,
  plural,
  EmptyState,
  Notice,
  Chip,
  LoadingPane,
} from "@aomi-labs/widget/controls";

const PERIODS = ["7 days", "30 days", "This month"] as const;
type Period = (typeof PERIODS)[number];

export function fromDate(period: Period) {
  const now = new Date();
  if (period === "This month")
    return `${now.toISOString().slice(0, 8)}01`;
  const days = period === "7 days" ? 6 : 29;
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
}

export type UsageDay = { agent?: string; creditsUsed?: number };
export type Usage = {
  daily?: UsageDay[];
  /** `available` is false when the statement could not be read. */
  statement?: {
    available: boolean;
    revenue: { subject: string; events: number }[];
  };
};

/** Tool calls billed in a usage read; null when the statement could not be read. */
export const toolCalls = (usage: Usage) =>
  usage.statement?.available
    ? usage.statement.revenue
        .filter((row) => row.subject === "tool_invocation")
        .reduce((sum, row) => sum + row.events, 0)
    : null;

/** Model credits per agent name over a period, from the Usage read. */
export function useUsage(from: string) {
  return useQuery({
    queryKey: ["build", "usage", from],
    queryFn: () => operateFetch<Usage>("usage", { fromDate: from }),
    retry: false,
  });
}


/**
 * A package's calls for its row: counts, or "Unavailable" before counting
 * started, with the day it started when that falls inside the window.
 */
export function callsLabel(calls: Package["calls"] | undefined, today = new Date()) {
  if (calls === undefined) return { count: "–", note: null };
  if (!calls?.coverage_from) return { count: "Unavailable", note: null };
  const errors = calls.errors ? ` · ${plural(calls.errors, "error")}` : "";
  const start = new Date(today.getTime() - (calls.days - 1) * 86_400_000).toISOString().slice(0, 10);
  return {
    count: `${formatCount(calls.calls)}${errors}`,
    note: calls.coverage_from > start ? `Since ${formatDate(calls.coverage_from)}` : null,
  };
}

/** A package's calls and P95, aggregates only; `detail` is undefined until it is read. */
function CallCells({ detail }: { detail: Package | undefined }) {
  const label = callsLabel(detail?.calls);
  const p95 = detail?.calls?.coverage_from ? detail.calls.p95_ms : null;
  return (
    <>
      <Cell width={140}>
        <span className="flex flex-col">
          <span className="type-meta">{label.count}</span>
          {label.note ? <span className="type-meta text-aomi-muted">{label.note}</span> : null}
        </span>
      </Cell>
      <Cell width={130}>
        <span className="type-meta">
          {formatMs(p95)}
        </span>
      </Cell>
    </>
  );
}

/** Model cost per agent and where each package is used; the builder's credit balance. */
export function UsageView() {
  const [period, setPeriod] = useState<Period>("7 days");
  const publisher = usePublisher();
  const agents = useAgents(publisher.data?.agents.map((agent) => agent.id) ?? []);
  const usage = useUsage(fromDate(period));
  const packages = usePackages(publisher.data?.packages.map((pkg) => pkg.id) ?? []);
  const credits = useQuery({
    queryKey: ["builder-credits"],
    queryFn: () => new Aomi({ baseUrl: "", guest: false }).builder.credits.get(),
    retry: false,
  });
  if (publisher.isPending) return <LoadingPane label="Loading usage" className="h-full" />;
  if (publisher.error)
    return (
      <div className={pageFrame}>
        <Notice onRetry={() => void publisher.refetch()}>{publisher.error.message}</Notice>
      </div>
    );

  const creditsOf = (names: string[]) =>
    (usage.data?.daily ?? [])
      .filter((day) => day.agent && names.includes(day.agent))
      .reduce((sum, day) => sum + (day.creditsUsed ?? 0), 0);
  const usedIn = (id: string) => agentsUsingPackage(agents, id);

  return (
    <div className={pageFrame}>
      <PageHeader
        title="Usage"
        description={
          <p className="max-w-prose lg:pr-8">
            Chats and model costs are counted per agent. Tool calls, fees and
            hosting are counted per package. Calls from other builders&apos;
            agents appear only in totals.
          </p>
        }
        actions={
          <Segmented
            label="Period"
            value={period}
            onChange={setPeriod}
            options={PERIODS.map((name) => ({ value: name, label: name }))}
          />
        }
      />
      <Card
        title="By agent"
        action={
          <HeaderNote>A chat belongs to one agent</HeaderNote>
        }
        footer={usage.error ? `Usage could not be read: ${usage.error.message}` : null}
      >
        <ListPanel
          items={publisher.data.agents.map((agent, index) => ({
            agent,
            detail: agents[index],
          }))}
          itemKey={({ agent }) => agent.id}
          noun="agent"
          label="Usage by agent"
          header={
            <ListHeader
              title="Agent"
              columns={[
                { label: "Channels", width: 240 },
                { label: "Model cost", width: 120 },
                { label: "Paid by", width: 160 },
              ]}
            />
          }
          searchText={({ agent }) => [agent.id, agent.display_name]}
          searchFrom={9}
          empty={<EmptyState compact title="No agents yet" />}
          renderItem={({ agent, detail }) => {
            const config = detail?.live?.manifest;
            return (
              <Row leading={<AgentMark id={agent.id} />} label={agent.display_name} hint="Your agent">
                <Cell width={240}>
                  <span className="flex flex-wrap gap-1">
                    {(detail?.channels ?? []).map((channel) => (
                      <Chip round key={channel.id}>
                        {channelLabel(channel.kind)}
                      </Chip>
                    ))}
                    {detail && detail.channels.length === 0 ? (
                      <span className="type-meta text-aomi-muted">No channels</span>
                    ) : null}
                  </span>
                </Cell>
                <Cell width={120}>
                  <span className="type-meta">
                    {usage.data
                      ? `${formatCredits(creditsOf([agent.display_name, shortName(agent.id), agent.id]))} credits`
                      : "–"}
                  </span>
                </Cell>
                <Cell width={160}>
                  {config ? (
                    <StatusPill tone={config.model_cost === "builder" ? "accent" : "neutral"}>
                      {config.model_cost === "builder"
                        ? "You pay"
                        : "Each person's balance"}
                    </StatusPill>
                  ) : null}
                </Cell>
              </Row>
            );
          }}
        />
      </Card>
      <Card
        title="By package"
        action={
          <HeaderNote>Where each package is used</HeaderNote>
        }
      >
        <ListPanel
          items={publisher.data.packages.map((pkg, index) => ({
            pkg,
            detail: packages[index],
          }))}
          itemKey={({ pkg }) => pkg.id}
          noun="package"
          label="Usage by package"
          header={
            <ListHeader
              title="Package"
              columns={[
                { label: "Used in", width: 240 },
                { label: "Calls · 30 days", width: 140 },
                { label: "P95 · last 14 days", width: 130 },
              ]}
            />
          }
          searchText={({ pkg }) => [pkg.id, pkg.display_name, ...usedIn(pkg.id).map((agent) => agent.display_name)]}
          searchFrom={9}
          empty={<EmptyState compact title="No packages yet" />}
          renderItem={({ pkg, detail }) => (
            <Row
              leading={<PackageTile id={pkg.id} iconUrl={pkg.icon_url} />}
              label={
                <>
                  <span className="text-aomi-muted font-normal">
                    {publisher.data.publisher}/
                  </span>
                  {shortName(pkg.id)}
                </>
              }
            >
              <Cell width={240}>
                <span className="flex flex-wrap gap-1">
                  {usedIn(pkg.id).map((agent) => (
                    <Chip round key={agent.id} icon={<AgentMark id={agent.id} size={16} />}>
                      <span className="truncate">{agent.display_name}</span>
                    </Chip>
                  ))}
                  {pkg.listed && pkg.live_release != null ? (
                    <Chip round>Aomi Chat</Chip>
                  ) : null}
                  {detail?.calls?.where.some((place) => place.kind === "others") ? (
                    <Chip round>Other agents</Chip>
                  ) : null}
                  {pkg.live_release == null ? (
                    <span className="type-meta text-aomi-muted">Not live</span>
                  ) : null}
                </span>
              </Cell>
              <CallCells detail={detail} />
            </Row>
          )}
        />
      </Card>
      <Card
        title="Builder credits"
        action={
          <HeaderNote>Pays hosting and the model cost you cover</HeaderNote>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex flex-col gap-0.5">
            <span className="type-title-page tabular-nums">
              {credits.data ? formatUsd(credits.data.balance_microusd / 1_000_000) : "–"}
            </span>
            <span className="type-meta text-aomi-muted">
              {credits.error
                ? `Balance could not be read: ${credits.error.message}`
                : "Separate from your personal Aomi Chat balance."}
            </span>
          </div>
          <Link
            href="/settings/billing"
            className={aomiButton({ variant: "primary" })}
          >
            <PlusIcon />
            Add credits
          </Link>
        </div>
      </Card>
    </div>
  );
}
