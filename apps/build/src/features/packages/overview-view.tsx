import { releaseState } from "@aomi-labs/internal/release-format";
import {
  ArrowUpRightIcon,
  CaretRightIcon,
  PackageIcon,
  PlusIcon,
  RobotIcon,
} from "@aomi-labs/widget/icons";
import {
  aomiButton,
  ListRow,
  PackageTile,
  StatusPill,
} from "@aomi-labs/widget/host-composition";

import { UrlLink as Link } from "@/components/url-link";
import { ListPanel } from "@/components/control-plane/list-panel";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import {
  ErrorPanel,
  LoadingPanel,
} from "@/components/control-plane/state-panels";

import { agentPackageIds, shortName, type Agent, type Package } from "./client";
import { useAgents, useAllReleases, usePackages, usePublisher } from "./hooks";
import { agentStatus, channelLabel, packageStatus } from "./inventory-view";
import { fromDate, toolCalls, useUsage } from "./usage-view";
import {
  AgentMark,
  Card,
  Cell,
  EmptyRow,
  MessageRow,
  Mono,
  Row,
  VerifiedCheck,
  plural,
} from "./ui";

const ROW_LINK =
  "after:absolute after:inset-0 after:content-[''] hover:underline";

function Stat({
  href,
  label,
  value,
  hint,
}: {
  href: string;
  label: string;
  value: React.ReactNode;
  hint: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="hover:bg-aomi-hover before:bg-aomi-border lg:not-first:before:w-px relative flex min-w-0 flex-col gap-1 px-4 py-[18px] transition-colors before:absolute before:inset-y-0 before:left-0 even:before:w-px focus-visible:-outline-offset-2 sm:px-5"
    >
      <span className="type-meta text-aomi-muted">{label}</span>
      <span className="type-title-page truncate font-mono tabular-nums">{value}</span>
      <span className="type-meta text-aomi-muted truncate">{hint}</span>
    </Link>
  );
}

const ViewAll = ({ href }: { href: string }) => (
  <Link
    href={href}
    className="type-meta text-aomi-accent-strong inline-flex items-center gap-1 hover:underline"
  >
    View all <ArrowUpRightIcon className="size-3.5" aria-hidden />
  </Link>
);

function counts(pkg: Package | undefined) {
  if (!pkg?.live) return null;
  return [
    plural(pkg.live.skills.length, "skill"),
    plural(pkg.live.tools.length, "tool"),
  ].join(" · ");
}

function channelsOf(agent: Agent | undefined) {
  return [...new Set((agent?.channels ?? []).map((c) => channelLabel(c.kind)))];
}

/** Build's home: counts, the package and agent lists and the newest releases. */
export function OverviewView() {
  const { data, error, isPending } = usePublisher();
  const packages = usePackages(data?.packages.map((pkg) => pkg.id) ?? []);
  const agents = useAgents(data?.agents.map((agent) => agent.id) ?? []);
  const releases = useAllReleases(data);
  const usage = useUsage(fromDate("7 days"));
  if (isPending) return <LoadingPanel label="Loading your overview…" />;
  if (error) return <ErrorPanel message={error.message} />;

  const live = data.packages.filter(
    (pkg) => packageStatus(pkg).tone === "success",
  ).length;
  const liveAgents = data.agents.filter(
    (agent) => agent.ready,
  ).length;
  const blocked = data.agents.filter(agent => agent.status === "needs_rebuild");
  const credits = usage.data?.daily?.reduce(
    (sum, day) => sum + (day.creditsUsed ?? 0),
    0,
  );
  const calls = usage.data && toolCalls(usage.data);
  const missing = usage.isPending ? "Loading…" : "Unavailable";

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
      <section
        aria-label="Summary"
        className="border-aomi-border bg-aomi-raised rounded-card grid grid-cols-2 overflow-hidden border lg:grid-cols-4"
      >
        <Stat
          href="/packages"
          label="Packages"
          value={data.packages.length}
          hint={`${live} live`}
        />
        <Stat
          href="/agents"
          label="Agents"
          value={data.agents.length}
          hint={`${liveAgents} live`}
        />
        <Stat
          href="/operate/usage"
          label="Credits used"
          value={credits?.toLocaleString("en-US") ?? "—"}
          hint={credits == null ? missing : "Last 7 days"}
        />
        <Stat
          href="/operate/usage"
          label="Tool calls"
          value={calls?.toLocaleString("en-US") ?? "—"}
          hint={calls == null ? missing : "Last 7 days"}
        />
      </section>
      {blocked.length > 0 && (
        <section className="bg-aomi-raised rounded-card border border-aomi-border p-4 space-y-2">
          <h2 className="type-row">{blocked.length === 1 ? "1 agent needs a rebuild" : `${blocked.length} agents need a rebuild`}</h2>
          <p className="type-control text-aomi-muted">These agents cannot answer yet. Open an agent to check its packages and restore service.</p>
          <div className="flex flex-wrap gap-3">
            {blocked.slice(0, 3).map(agent => <Link key={agent.id} className="underline break-all" href={`/agents/${shortName(agent.id)}`}>{agent.display_name}{blocked.some(other => other.id !== agent.id && other.display_name === agent.display_name) ? ` (${shortName(agent.id)})` : ""}</Link>)}
            {blocked.length > 3 && <Link href="/agents" className="underline">View all agents</Link>}
          </div>
        </section>
      )}
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-5">
          <Card
            title="Packages"
            count={data.packages.length}
            action={<ViewAll href="/packages" />}
          >
            <ListPanel
              items={data.packages.map((pkg, index) => ({
                pkg,
                detail: packages[index],
              }))}
              itemKey={({ pkg }) => pkg.id}
              noun="package"
              label="Your packages"
              searchText={({ pkg }) => [pkg.id, pkg.display_name]}
              empty={<EmptyRow>No packages yet</EmptyRow>}
              renderItem={({ pkg, detail }) => {
                const status = packageStatus(pkg);
                return (
                  <Row
                    leading={<PackageTile iconUrl={pkg.icon_url} />}
                    label={
                      <Link
                        href={`/packages/${shortName(pkg.id)}`}
                        className={ROW_LINK}
                      >
                        {shortName(pkg.id)}
                        {pkg.verified ? <VerifiedCheck /> : null}
                      </Link>
                    }
                    hint={
                      pkg.live_release == null
                        ? releases.entries.some(row => row.kind === "package" && row.id === pkg.id) ? "Uploaded" : "—"
                        : counts(detail)
                    }
                  >
                    <Cell width={72}>
                      {detail?.live?.version ? (
                        <span className="text-aomi-muted">
                          <Mono>v{detail.live.version}</Mono>
                        </span>
                      ) : null}
                    </Cell>
                    <Cell width={132} end>
                      <StatusPill
                        tone={status.tone}
                        dot={status.tone === "success"}
                      >
                        {status.label}
                      </StatusPill>
                    </Cell>
                    <CaretRightIcon
                      className="text-aomi-muted size-3.5 max-sm:hidden"
                      aria-hidden
                    />
                  </Row>
                );
              }}
            />
          </Card>
          <Card
            title="Agents"
            count={data.agents.length}
            action={<ViewAll href="/agents" />}
          >
            <ListPanel
              items={data.agents.map((agent, index) => ({
                agent,
                detail: agents[index],
              }))}
              itemKey={({ agent }) => agent.id}
              noun="agent"
              label="Your agents"
              searchText={({ agent }) => [agent.id, agent.display_name]}
              empty={<EmptyRow>No agents yet</EmptyRow>}
              renderItem={({ agent, detail }) => {
                const status = agentStatus(agent);
                const used = detail?.live
                  ? agentPackageIds(detail.live.manifest).length
                  : undefined;
                return (
                  <Row
                    leading={<AgentMark />}
                    label={
                      <Link
                        href={`/agents/${shortName(agent.id)}`}
                        className={ROW_LINK}
                      >
                        {agent.display_name}
                      </Link>
                    }
                    hint={[
                      ...channelsOf(detail),
                      used === undefined
                        ? null
                        : `${used} package${used === 1 ? "" : "s"}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  >
                    <Cell width={132} end>
                      <StatusPill
                        tone={status.tone}
                        dot={status.tone === "success"}
                      >
                        {status.label}
                      </StatusPill>
                    </Cell>
                    <CaretRightIcon
                      className="text-aomi-muted size-3.5 max-sm:hidden"
                      aria-hidden
                    />
                  </Row>
                );
              }}
            />
          </Card>
        </div>
        <div className="flex min-w-0 flex-[1_1_320px] flex-col">
          <Card title="Recent releases" action={<ViewAll href="/releases" />}>
            {releases.entries.length === 0 ? (
              releases.pending ? (
                <MessageRow>Loading…</MessageRow>
              ) : (
                <EmptyRow>No releases yet</EmptyRow>
              )
            ) : (
              releases.entries.slice(0, 4).map((entry) => (
                <ListRow
                  key={`${entry.kind}:${entry.id}:${entry.release.number}`}
                  leading={
                    entry.kind === "agent" ? (
                      <RobotIcon className="size-4" />
                    ) : (
                      <PackageIcon className="size-4" />
                    )
                  }
                  title={`${entry.kind === "agent" ? entry.name : shortName(entry.id)} #${entry.release.number}`}
                  description={
                    <Mono>
                      {new Date(entry.release.created_at).toLocaleString("en-GB", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </Mono>
                  }
                  trailing={
                    <StatusPill
                      tone={entry.live && entry.kind === "package" ? "success" : "neutral"}
                      dot={entry.live && entry.kind === "package"}
                    >
                      {releaseState(entry.kind, entry.release.number, entry.liveNumber)}
                    </StatusPill>
                  }
                />
              ))
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
