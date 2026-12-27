import type { ReactNode } from "react";
import {
  aomiButton,
  ListGroup,
  PackageTile,
  StatusPill,
  TelegramMark,
  VerificationMark,
  type StatusTone,
} from "@aomi-labs/widget/host-composition";
import {
  ArrowSquareOutIcon,
  CodeIcon,
  GlobeIcon,
  PlusIcon,
  TerminalIcon,
} from "@aomi-labs/widget/icons";
import {
  Chip,
  EmptyState,
  formatCount,
  Notice,
  RowCaret,
} from "@aomi-labs/widget/controls";

import { UrlLink as Link } from "@/components/url-link";
import { ListPanel } from "@/components/control-plane/list-panel";
import { LoadingPage, pageFrame } from "@/components/control-plane/page";
import { useActivity } from "@/features/operate/activity";
import { useChannelDetails } from "@/features/operate/channel-names";

import { HourlyChart } from "./activity-chart";
import {
  agentPackageRows,
  usedPackages,
  type AgentPackageRow,
} from "./agent-packages";
import { Chains } from "./chains";
import {
  agentPackageIds,
  agentsUsingPackage,
  shortName,
  type Agent,
  type AgentName,
  type Publisher,
} from "./client";
import {
  useAgents,
  useCodes,
  usePackageCatalog,
  usePackages,
  usePublisher,
} from "./hooks";
import { OwnedPackages } from "./owned-packages";
import {
  AgentMark,
  AgentMarks,
  Card,
  Cell,
  Dim,
  ListHeader,
  Mono,
  More,
  PackageMarks,
  Row,
  ROW_LINK,
  Tile,
} from "./ui";

const AGENT_STATUS: Record<
  Publisher["agents"][number]["status"],
  { label: string; tone: StatusTone }
> = {
  active: { label: "Live", tone: "success" },
  inactive: { label: "Inactive", tone: "neutral" },
  needs_rebuild: { label: "Needs a rebuild", tone: "warning" },
  retired: { label: "Retired", tone: "neutral" },
};

export function agentStatus({ status, ready }: Agent["agent"]) {
  if (status === "active" && !ready)
    return { label: "No release live", tone: "neutral" as const };
  return AGENT_STATUS[status];
}

const CHANNELS: Record<string, { label: string; icon: ReactNode }> = {
  telegram: { label: "Telegram", icon: <TelegramMark className="size-3.5" /> },
  widget: { label: "Widget", icon: <CodeIcon aria-hidden /> },
  page: { label: "Page", icon: <GlobeIcon aria-hidden /> },
  sdk: { label: "SDK and API", icon: <TerminalIcon aria-hidden /> },
  api: { label: "SDK and API", icon: <TerminalIcon aria-hidden /> },
  discord: { label: "Discord", icon: <GlobeIcon aria-hidden /> },
};

/** A channel kind as the UI names it. */
export const channelLabel = (kind: string) => CHANNELS[kind]?.label ?? kind;

/** A channel's mark, as a row's leading mark. */
export const ChannelMark = ({ kind }: { kind: string }) =>
  kind === "telegram" ? (
    <TelegramMark size={32} />
  ) : (
    <Tile>{CHANNELS[kind]?.icon ?? <GlobeIcon />}</Tile>
  );

/** The kinds of an agent's channels, each a tag with its mark. */
export function ChannelTags({ channels }: { channels: Agent["channels"] }) {
  const labels = [
    ...new Map(
      channels.map(({ kind }) => [channelLabel(kind), kind]),
    ).entries(),
  ];
  if (labels.length === 0) return <Dim>No channels yet</Dim>;
  return (
    <span className="flex min-w-0 flex-wrap gap-1.5">
      {labels.map(([label, kind]) => (
        <Chip key={kind} round icon={CHANNELS[kind]?.icon ?? <GlobeIcon />}>
          {label}
        </Chip>
      ))}
    </span>
  );
}

/** What names an agent's channel, the line under it, and its bot id when that
 * is not already the name. */
export function channelText(
  channel: Agent["channels"][number],
  details: ReturnType<typeof useChannelDetails>,
) {
  const known = details.get(channel.external_bot_id);
  return {
    title: known?.username ? `@${known.username}` : channel.external_bot_id,
    description: [channelLabel(channel.kind), known?.chats]
      .filter(Boolean)
      .join(" · "),
    botId: known?.username ? channel.external_bot_id : null,
  };
}

/** Whether people can reach an agent through a channel. */
export const ChannelState = ({ live }: { live: boolean }) => (
  <StatusPill tone={live ? "success" : "neutral"} dot={live}>
    {live ? "Connected" : "Off"}
  </StatusPill>
);

/** Every channel of every agent, each a way to where it is managed. */
function Channels({ agents }: { agents: (Agent | undefined)[] }) {
  const details = useChannelDetails();
  const channels = agents.flatMap((agent) =>
    (agent?.channels ?? []).map((channel) => ({
      channel,
      agent: agent!.agent,
    })),
  );
  return (
    <Card
      title="Where people reach them"
      count={channels.length || undefined}
      action={<More href="/channels">Channels</More>}
      className={
        channels.length
          ? "grid gap-3 divide-y-0 rounded-none border-0 bg-transparent @xl:grid-cols-2"
          : undefined
      }
    >
      {channels.length === 0 ? (
        <EmptyState compact title="No channels yet" />
      ) : (
        channels.map(({ channel, agent }) => {
          const { title, description } = channelText(channel, details);
          return (
            <article
              key={channel.id}
              className="border-aomi-border bg-aomi-raised rounded-card hover:border-aomi-muted-soft relative flex min-h-[66px] min-w-0 items-center gap-3 border px-4 py-2.5 transition-colors"
            >
              <ChannelMark kind={channel.kind} />
              <div className="min-w-0 flex-1">
                <h3 className="type-row truncate">
                  <Link href="/channels" className={ROW_LINK}>
                    {title}
                  </Link>
                </h3>
                <p className="type-meta text-aomi-muted flex min-w-0 items-start gap-1.5">
                  <AgentMark id={agent.id} size={16} />
                  <span className="min-w-0">
                    {agent.display_name} · {description}
                  </span>
                </p>
              </div>
              <ChannelState live={channel.live} />
            </article>
          );
        })
      )}
    </Card>
  );
}

const New = ({ kind }: { kind: "agent" | "package" }) => (
  <Link
    href={`/new?start=${kind}`}
    className={aomiButton({ variant: "primary" })}
  >
    <PlusIcon />
    New {kind}
  </Link>
);

function AgentList({ publisher }: { publisher: Publisher }) {
  const details = useAgents(publisher.agents.map((agent) => agent.id));
  const catalog = usePackageCatalog();
  const activity = useActivity();
  return (
    <>
      <ListGroup>
        <ListPanel
          items={publisher.agents.map((agent, index) => ({
            agent,
            detail: details[index],
          }))}
          itemKey={({ agent }) => agent.id}
          noun="agent"
          label="Agents"
          searchFrom={2}
          searchText={({ agent }) => [agent.id, agent.display_name]}
          filters={[
            { value: "all", label: "All", match: () => true },
            { value: "live", label: "Live", match: ({ agent }) => agent.ready },
            {
              value: "not-live",
              label: "Not live",
              match: ({ agent }) => !agent.ready,
            },
          ]}
          header={
            <ListHeader
              title="Agent"
              columns={[
                { label: "Channels", width: 184 },
                { label: "Packages", width: 84 },
                { label: "Networks", width: 80 },
                { label: "Chats, 24 hours", width: 124 },
                { label: "Status", width: 118 },
              ]}
              chevron
            />
          }
          action={<New kind="agent" />}
          empty={
            <EmptyState
              compact
              title="No agents yet"
              action={<New kind="agent" />}
            />
          }
          renderItem={({ agent, detail }) => {
            const config = detail?.live?.manifest;
            const packages = usedPackages(
              detail,
              publisher.packages,
              catalog.data,
            );
            const day = activity.agents.get(agent.id)?.metrics;
            const status = agentStatus(agent);
            return (
              <Row
                leading={<AgentMark id={agent.id} />}
                label={
                  <Link
                    href={`/agents/${shortName(agent.id)}`}
                    className={ROW_LINK}
                  >
                    {agent.display_name}
                  </Link>
                }
                hint={<Mono>{agent.id}</Mono>}
              >
                <Cell width={184}>
                  {detail ? <ChannelTags channels={detail.channels} /> : null}
                </Cell>
                <Cell width={84}>
                  {config ? (
                    <span className="flex items-center gap-2">
                      <PackageMarks packages={packages} />
                      <Dim>{packages.length}</Dim>
                    </span>
                  ) : detail ? (
                    <Dim>–</Dim>
                  ) : null}
                </Cell>
                <Cell width={80}>
                  {config?.chains.length ? (
                    <Chains chains={config.chains} compact />
                  ) : detail ? (
                    <Dim>–</Dim>
                  ) : null}
                </Cell>
                <Cell width={124}>
                  <span className="flex items-end gap-2.5">
                    <HourlyChart
                      values={day?.chatsHourly}
                      noun="chat"
                      height={22}
                      // Above the row's link, so its bars can be pointed at.
                      className="z-10 w-20"
                    />
                    <span className="type-control tabular-nums">
                      {formatCount(day?.chats24h)}
                    </span>
                  </span>
                </Cell>
                <Cell width={118}>
                  <StatusPill
                    tone={status.tone}
                    dot={status.tone === "success"}
                  >
                    {status.label}
                  </StatusPill>
                </Cell>
                <RowCaret />
              </Row>
            );
          }}
        />
      </ListGroup>
      <Channels agents={details} />
      <a
        href="https://aomi.dev/docs"
        target="_blank"
        rel="noreferrer"
        className="type-control text-aomi-muted hover:text-aomi-fg flex items-center gap-1 self-start"
      >
        How agents are configured
        <ArrowSquareOutIcon className="size-3" aria-hidden />
      </a>
    </>
  );
}

/** The agents that use a package: one by name, more as marks. */
function UsedBy({ agents }: { agents: AgentName[] }) {
  if (agents.length === 0) return <Dim>No agent yet</Dim>;
  if (agents.length === 1)
    return (
      <Chip round icon={<AgentMark id={agents[0].id} size={16} />}>
        <span className="truncate">{agents[0].display_name}</span>
      </Chip>
    );
  return <AgentMarks agents={agents} />;
}

/** Packages of other publishers that this publisher's agents use. */
function OthersPackages({
  rows,
  usedBy,
}: {
  rows: AgentPackageRow[];
  usedBy: (id: string) => ReactNode;
}) {
  if (rows.length === 0) return null;
  return (
    <Card title="From other publishers" count={rows.length}>
      <ListPanel
        items={rows}
        itemKey={(row) => row.id}
        noun="package"
        label="Packages from other publishers"
        searchText={(row) => [
          row.display_name,
          row.id,
          row.description,
          ...row.tags,
        ]}
        header={
          <ListHeader
            title="Package"
            columns={[
              { label: "Networks", width: 80 },
              { label: "Used by", width: 120 },
            ]}
          />
        }
        empty={null}
        renderItem={(row) => (
          <Row
            leading={<PackageTile id={row.id} iconUrl={row.icon_url} />}
            label={
              <>
                {row.display_name} <VerificationMark verified={row.verified} />
              </>
            }
            hint={
              row.description === row.id
                ? `by ${row.id.split("/")[0]}`
                : `by ${row.id.split("/")[0]} · ${row.description}`
            }
          >
            <Cell width={80}>
              {row.chains.length ? (
                <Chains chains={row.chains} compact />
              ) : null}
            </Cell>
            <Cell width={120}>{usedBy(row.id)}</Cell>
          </Row>
        )}
      />
    </Card>
  );
}

function PackageList({ publisher }: { publisher: Publisher }) {
  const { packages } = publisher;
  const catalog = usePackageCatalog();
  const details = usePackages(packages.map((pkg) => pkg.id));
  const agents = useAgents(publisher.agents.map((agent) => agent.id));
  const secret = packages.filter((pkg) => !pkg.listed);
  const codes = useCodes(secret.map((pkg) => pkg.id));
  const usedBy = (id: string) => (
    <UsedBy agents={agentsUsingPackage(agents, id)} />
  );
  // The agent configs say which of them are in use; their display metadata
  // comes from the same public catalog as the agent page.
  const others = [
    ...new Set(
      agents.flatMap((agent) => agentPackageIds(agent?.live?.manifest)),
    ),
  ].filter((id) => !packages.some((pkg) => pkg.id === id));
  return (
    <>
      <Card
        title="Yours"
        count={packages.length}
        action={<New kind="package" />}
      >
        <OwnedPackages
          items={packages.map((pkg, index) => ({
            pkg,
            detail: details[index],
            codes: codes[secret.indexOf(pkg)]?.filter(
              (code) => !code.revoked_at,
            ).length,
            chains:
              details[index]?.live?.chains ??
              catalog.data?.get(pkg.id)?.chains ??
              [],
          }))}
          usedBy={usedBy}
        />
      </Card>
      <OthersPackages
        rows={agentPackageRows(others, [], [], catalog.data)}
        usedBy={usedBy}
      />
    </>
  );
}

/** One of the publisher's two lists: its agents, or its packages. */
export function InventoryView({ only }: { only: "agents" | "packages" }) {
  const { data, error, isPending, refetch } = usePublisher();
  if (isPending)
    return <LoadingPage label="Loading your agents and packages" />;
  if (error)
    return (
      <div className={pageFrame}>
        <Notice onRetry={() => void refetch()}>{error.message}</Notice>
      </div>
    );
  return (
    <div className={pageFrame}>
      {only === "agents" ? (
        <AgentList publisher={data} />
      ) : (
        <PackageList publisher={data} />
      )}
    </div>
  );
}
