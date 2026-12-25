import { packageVersion } from "@aomi-labs/internal/release-format";
import { CaretRightIcon, PlusIcon, WarningIcon } from "@aomi-labs/widget/icons";
import {
  aomiButton,
  IdentityMark,
  PackageTile,
  StatusPill,
} from "@aomi-labs/widget/host-composition";
import {
  EmptyState,
  formatCount,
  formatCredits,
  formatDate,
  formatUsd,
  Notice,
  plural,
  SkeletonRow,
  shortDigest,
  Spark,
} from "@aomi-labs/widget/controls";

import { UrlLink as Link } from "@/components/url-link";
import {
  LoadingPage,
  PageHeader,
  pageFrame,
} from "@/components/control-plane/page";
import { total, totalHourly, useActivity } from "@/features/operate/activity";

import { HourlyChart } from "./activity-chart";
import { usedPackages } from "./agent-packages";
import { agentStatus, ChannelTags } from "./inventory-view";
import { shortName, type Agent, type Publisher } from "./client";
import {
  useAgents,
  useAllReleases,
  useCredits,
  usePackageCatalog,
  usePackages,
  usePublisher,
  type ReleaseEntry,
} from "./hooks";
import { OwnedPackages } from "./owned-packages";
import {
  AgentMark,
  Card,
  Columns,
  Dim,
  Mono,
  More,
  PackageMarks,
  ROW_LINK,
  Source,
  Stats,
} from "./ui";
import { fromDate, toolCalls, useUsage, type Usage } from "./usage-view";

/** This many agents fit on Overview; the Agents page has them all. */
const AGENT_CARDS = 6;

type ListedAgent = Publisher["agents"][number];

/** Agents that cannot answer, each a way to fix it. */
function Blocked({ agents }: { agents: ListedAgent[] }) {
  if (agents.length === 0) return null;
  const more = agents.length - 3;
  const sameName = ({ id, display_name }: ListedAgent) =>
    agents.some(
      (other) => other.id !== id && other.display_name === display_name,
    );
  return (
    <section
      aria-label="Needs you"
      className="bg-aomi-warning-tint rounded-card divide-aomi-border divide-y"
    >
      {agents.slice(0, 3).map((agent) => (
        <Link
          key={agent.id}
          href={`/agents/${shortName(agent.id)}`}
          className="rounded-card flex min-h-[60px] items-center gap-3 px-4 py-2.5 focus-visible:-outline-offset-2"
        >
          <AgentMark id={agent.id} />
          <span className="min-w-0 flex-1">
            <span className="type-row block">
              {agent.display_name}
              {sameName(agent) ? ` (${shortName(agent.id)})` : ""} can’t answer
            </span>
            <span className="type-meta text-aomi-muted-strong block">
              It needs a rebuild. Check its packages first.
            </span>
          </span>
          <span className="type-control flex items-center gap-1 font-medium">
            Open
            <CaretRightIcon className="size-3" aria-hidden />
          </span>
        </Link>
      ))}
      {more > 0 ? (
        <Link
          href="/agents"
          className="type-control rounded-card block px-4 py-3 font-medium"
        >
          {plural(more, "more agent")} can’t answer
        </Link>
      ) : null}
    </section>
  );
}

function AgentCard({
  agent,
  detail,
  packages,
  chats,
  hourly,
}: {
  agent: ListedAgent;
  detail: Agent | undefined;
  packages: ReturnType<typeof usedPackages>;
  chats: number | null | undefined;
  hourly: number[] | null | undefined;
}) {
  const status = agentStatus(agent);
  const live = detail?.live;
  const blocked =
    !agent.ready &&
    (agent.status === "needs_rebuild" || agent.status === "active");
  return (
    <article className="border-aomi-border bg-aomi-raised rounded-card hover:border-aomi-muted-soft relative flex min-w-0 flex-col border transition-colors">
      <div className="flex items-start gap-3 p-4 pb-3">
        <AgentMark id={agent.id} />
        <div className="min-w-0 flex-1">
          <h3 className="type-row truncate">
            <Link href={`/agents/${shortName(agent.id)}`} className={ROW_LINK}>
              {agent.display_name}
            </Link>
          </h3>
          <p className="text-aomi-muted truncate">
            <Mono>{agent.id}</Mono>
          </p>
        </div>
        <StatusPill tone={status.tone} dot={status.tone === "success"}>
          {status.label}
        </StatusPill>
      </div>
      <div className="flex flex-1 flex-col gap-3 px-4 pb-4">
        {live ? (
          <Source repo={live.source_repo} commit={live.commit} />
        ) : null}
        <div className="flex min-h-6 flex-wrap items-center gap-1.5">
          {detail ? <ChannelTags channels={detail.channels} /> : null}
          {live ? (
            <span className="ml-auto flex items-center gap-2">
              <PackageMarks packages={packages} />
              <Dim>
                {packages.length}
                <span className="@max-5xl:hidden">
                  {packages.length === 1 ? " package" : " packages"}
                </span>
              </Dim>
            </span>
          ) : null}
        </div>
      </div>
      <div className="border-aomi-border flex min-h-[46px] items-center gap-3 border-t px-4">
        {blocked ? (
          <>
            <WarningIcon className="text-aomi-warning size-4" aria-hidden />
            <span className="type-meta">Can’t answer yet</span>
          </>
        ) : (
          <>
            <Dim>Chats, 24 hours</Dim>
            {/* Above the card's link, so its bars can be pointed at. */}
            <HourlyChart
              values={hourly}
              noun="chat"
              height={20}
              className="z-10 flex-1"
            />
            <span className="type-control ml-auto tabular-nums">
              {formatCount(chats)}
            </span>
          </>
        )}
      </div>
    </article>
  );
}

/** What a release did, and what it can do now. Its date is when it was uploaded. */
function happened({ kind, id, name, release, live, liveNumber }: ReleaseEntry) {
  const what =
    kind === "agent"
      ? `${name} #${release.number}`
      : `${shortName(id)} ${"size" in release ? packageVersion(release, release.number) : `#${release.number}`}`;
  if (live)
    return {
      title: kind === "agent" ? `${what} selected` : `${what} is live`,
      note: shortDigest(release.digest),
    };
  return {
    title: `${what} uploaded`,
    note:
      liveNumber !== null && release.number < liveNumber
        ? "Can roll back"
        : "Ready to promote",
  };
}

function Feed({ releases }: { releases: ReturnType<typeof useAllReleases> }) {
  if (releases.entries.length === 0)
    return releases.pending ? (
      <SkeletonRow />
    ) : (
      <EmptyState compact title="Nothing released yet" />
    );
  return (
    <ul className="py-1.5">
      {releases.entries.slice(0, 5).map((entry) => {
        const { title, note } = happened(entry);
        return (
          <li
            key={`${entry.kind}:${entry.id}:${entry.release.number}`}
            className="hover:bg-aomi-hover relative flex items-center gap-3 px-4 py-2 transition-colors"
          >
            {entry.kind === "agent" ? (
              <IdentityMark id={entry.id} kind="agent" size={32} />
            ) : (
              <PackageTile id={entry.id} iconUrl={entry.iconUrl} />
            )}
            <span className="min-w-0 flex-1">
              <Link
                href="/releases"
                className="type-control block truncate after:absolute after:inset-0"
              >
                {title}
              </Link>
              <span className="type-meta text-aomi-muted block truncate">
                {note}
              </span>
            </span>
            <span className="type-meta text-aomi-muted shrink-0">
              {formatDate(entry.release.created_at)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** What pays for hosting. */
function Balance({ liveAgents }: { liveAgents: number }) {
  const credits = useCredits();
  const { data } = credits;
  return (
    <Card
      title="Balance"
      action={<More href="/settings/billing">Payments</More>}
      className="divide-y-0 p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="type-title-page tabular-nums">
          {data ? formatUsd(data.balance_microusd / 1_000_000) : "–"}
        </span>
        <Link
          href="/settings/billing"
          className={aomiButton({ variant: "primary", size: "sm" })}
        >
          <PlusIcon />
          Add funds
        </Link>
      </div>
      <p className="type-meta text-aomi-muted mt-1 text-pretty">
        {credits.error
          ? "Your balance could not be read."
          : `Hosting is $10 a month for each live agent. You have ${liveAgents || "none"}.`}
      </p>
    </Card>
  );
}

/** Credits per day over the last seven days, oldest first. */
function creditsByDay(usage: Usage, from: string) {
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(Date.parse(`${from}T00:00:00Z`) + index * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return {
      day,
      credits: (usage.daily ?? [])
        .filter((row) => row.periodUtcDay?.slice(0, 10) === day)
        .reduce((sum, row) => sum + (row.creditsUsed ?? 0), 0),
    };
  });
}

/** Build's home: what the agents did today, what needs the builder, and what
 * they own. */
export function OverviewView() {
  const { data, error, isPending, refetch } = usePublisher();
  const packages = usePackages(data?.packages.map((pkg) => pkg.id) ?? []);
  const agents = useAgents(data?.agents.map((agent) => agent.id) ?? []);
  const catalog = usePackageCatalog();
  const releases = useAllReleases(data);
  const activity = useActivity();
  const from = fromDate("7 days");
  const usage = useUsage(from);
  if (isPending) return <LoadingPage label="Loading your overview" />;
  if (error)
    return (
      <div className={pageFrame}>
        <Notice onRetry={() => void refetch()}>{error.message}</Notice>
      </div>
    );

  const metrics = [...activity.agents.values()].map((agent) => agent.metrics);
  const today = (
    label: string,
    noun: string,
    href: string,
    value: number | null,
    hourly: number[] | null,
  ) => ({
    label,
    href,
    value: formatCount(value),
    note:
      value === null
        ? activity.loading
          ? "Loading…"
          : "Unavailable"
        : "24 hours",
    chart: <HourlyChart values={hourly} noun={noun} height={30} />,
  });
  const credits = total(usage.data?.daily?.map((day) => day.creditsUsed) ?? []);
  const billed = usage.data && toolCalls(usage.data);
  const days = usage.data ? creditsByDay(usage.data, from) : [];

  return (
    <div className={pageFrame}>
      <PageHeader
        title="Overview"
        actions={
          <Link href="/new" className={aomiButton({ variant: "primary" })}>
            <PlusIcon />
            New
          </Link>
        }
      />
      <Blocked
        agents={data.agents.filter((agent) => agent.status === "needs_rebuild")}
      />
      <Stats
        label="Summary"
        items={[
          today(
            "Chats",
            "chat",
            "/operate/observability",
            total(metrics.map((row) => row?.chats24h)),
            totalHourly(metrics.map((row) => row?.chatsHourly)),
          ),
          today(
            "Tool calls",
            "tool call",
            "/operate/logs",
            total(metrics.map((row) => row?.toolCalls24h)),
            totalHourly(metrics.map((row) => row?.toolCallsHourly)),
          ),
          today(
            "Transactions",
            "transaction",
            "/operate/transactions",
            total(metrics.map((row) => row?.transactions24h)),
            totalHourly(metrics.map((row) => row?.transactionsHourly)),
          ),
          {
            label: "Credits used",
            href: "/operate/usage",
            value: usage.data ? formatCredits(credits ?? 0) : "–",
            note: usage.data
              ? billed == null
                ? "7 days"
                : `7 days · ${plural(billed, "billed call")}`
              : usage.isPending
                ? "Loading…"
                : "Unavailable",
            chart: days.length ? (
              <Spark
                label="Credits by day, last 7 days"
                values={days.map((day) => day.credits)}
                at={(index) => formatDate(days[index].day)}
                format={(value) => `${formatCredits(value)} credits`}
                height={30}
              />
            ) : null,
          },
        ]}
      />
      <Columns
        main={
          <>
            <Card
              title="Agents"
              count={data.agents.length}
              action={<More href="/agents" />}
              className={
                data.agents.length
                  ? "grid gap-3 divide-y-0 overflow-visible rounded-none border-0 bg-transparent @xl:grid-cols-2"
                  : undefined
              }
            >
              {data.agents.length === 0 ? (
                <EmptyState compact title="No agents yet" />
              ) : (
                data.agents.slice(0, AGENT_CARDS).map((agent, index) => {
                  const day = activity.agents.get(agent.id)?.metrics;
                  return (
                    <AgentCard
                      key={agent.id}
                      agent={agent}
                      detail={agents[index]}
                      packages={usedPackages(
                        agents[index],
                        data.packages,
                        catalog.data,
                      )}
                      chats={day?.chats24h}
                      hourly={day?.chatsHourly}
                    />
                  );
                })
              )}
            </Card>
            <Card
              title="Packages"
              count={data.packages.length}
              action={<More href="/packages" />}
            >
              <OwnedPackages
                items={data.packages.map((pkg, index) => ({
                  pkg,
                  detail: packages[index],
                }))}
                noRelease={(id) =>
                  releases.entries.some(
                    (row) => row.kind === "package" && row.id === id,
                  )
                    ? "Uploaded"
                    : "Nothing yet"
                }
              />
            </Card>
          </>
        }
        side={
          <>
            <Card
              title="What happened"
              action={<More href="/releases">Releases</More>}
            >
              <Feed releases={releases} />
            </Card>
            <Balance
              liveAgents={data.agents.filter((agent) => agent.ready).length}
            />
          </>
        }
      />
    </div>
  );
}
