import {
  aomiButton,
  ListGroup,
  PackageTile,
  StatusPill,
  UnverifiedAgentMark,
  VerificationMark,
  type StatusTone,
} from "@aomi-labs/widget/host-composition";
import { useState, type ReactNode } from "react";
import {
  CaretRightIcon,
  CodeIcon,
  GlobeIcon,
  PaperPlaneTiltIcon,
  PlusIcon,
  TerminalIcon,
  ArrowSquareOutIcon,
} from "@aomi-labs/widget/icons";

import { UrlLink as Link } from "@/components/url-link";
import { LoadingPage, PageHeader, pageFrame } from "@/components/control-plane/page";

import { filterItems, ListPanel } from "@/components/control-plane/list-panel";
import { useChannelUsernames } from "@/features/operate/channel-names";

import { agentPackageRows, PackageItem } from "./agent-packages";
import { Chains } from "./chains";
import { agentPackageIds, agentsUsingPackage, shortName, type Agent, type AgentName, type Publisher } from "./client";
import { useAgents, usePackageCatalog, usePackages, usePublisher } from "./hooks";
import {
  AgentMark,
  Card,
  Cell,
  ListHeader,
  Mono,
  Row,
  packageKind,
} from "./ui";
import {
  plural,
  EmptyState,
  Menu,
  Notice,
  Chip,
  PageBar,
  PageTools,
} from "@aomi-labs/widget/controls";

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

/** A package's state in its publisher's list. */
export function packageStatus(pkg: Publisher["packages"][number]): {
  label: string;
  tone: StatusTone;
} {
  if (!pkg.active) return { label: "Off", tone: "warning" };
  if (pkg.live_release == null) return { label: "No release live", tone: "neutral" };
  return { label: "Live", tone: "success" };
}

const CHANNELS: Record<string, string> = {
  telegram: "Telegram",
  widget: "Widget",
  page: "Page",
  sdk: "SDK and API",
  api: "SDK and API",
  discord: "Discord",
};

/** A channel kind as the UI names it. */
export const channelLabel = (kind: string) => CHANNELS[kind] ?? kind;

/** The row title's link covers the whole row. */
const ROW_LINK =
  "after:absolute after:inset-0 after:content-[''] hover:underline";

const CHANNEL_ICON: Record<string, ReactNode> = {
  telegram: <PaperPlaneTiltIcon aria-hidden />,
  widget: <CodeIcon aria-hidden />,
  page: <GlobeIcon aria-hidden />,
  sdk: <TerminalIcon aria-hidden />,
  api: <TerminalIcon aria-hidden />,
};

/** A channel's mark: its kind's glyph on a grey tile, as a row's leading mark. */
export function ChannelMark({ kind }: { kind: string }) {
  return (
    <span
      aria-hidden
      className="bg-aomi-surface-2 text-aomi-muted rounded-control flex size-8 shrink-0 items-center justify-center [&_svg]:size-4"
    >
      {CHANNEL_ICON[kind] ?? <GlobeIcon aria-hidden />}
    </span>
  );
}

const RowChevron = () => (
  <CaretRightIcon className="text-aomi-muted size-4 shrink-0" aria-hidden />
);

/** A muted cell text, for empty states inside a column. */
const Quiet = ({ children }: { children: ReactNode }) => (
  <span className="text-aomi-muted truncate type-meta">{children}</span>
);

/** The kinds of an agent's channels, each with its icon. */
function ChannelKinds({ channels }: { channels: Agent["channels"] }) {
  const kinds = [...new Set(channels.map((channel) => channel.kind))];
  return (
    <span className="text-aomi-fg flex min-w-0 items-center gap-1.5 type-meta [&_svg]:text-aomi-muted [&_svg]:size-3.5 [&_svg]:shrink-0">
      {kinds.map((kind, index) => (
        <span key={kind} className="flex min-w-0 items-center gap-1.5">
          {index > 0 ? <span className="text-aomi-muted">+</span> : null}
          {CHANNEL_ICON[kind] ?? <GlobeIcon aria-hidden />}
          <span className="truncate">{channelLabel(kind)}</span>
        </span>
      ))}
    </span>
  );
}

const AGENT_COLUMNS = [
  { label: "Channels", width: 150 },
  { label: "Packages", width: 100 },
  { label: "Networks", width: 96 },
  { label: "Status", width: 120 },
];

function AgentList({ publisher }: { publisher: Publisher }) {
  const details = useAgents(publisher.agents.map((agent) => agent.id));
  const usernames = useChannelUsernames();
  const [query, setQuery] = useState("");
  const rows = publisher.agents.map((agent, index) => ({
    agent,
    detail: details[index],
  }));
  const channels = details.flatMap((agent) =>
    (agent?.channels ?? []).map((channel) => ({
      channel,
      agent: agent!.agent,
    })),
  );
  return (
    <>
      {rows.length ? (
        <PageBar>
          <PageTools
            search={{ label: "Search agents", query, onChange: setQuery }}
          />
        </PageBar>
      ) : null}
      <section className="flex flex-col gap-2">
        <ListGroup>
          <ListPanel
            items={filterItems(rows, query, ({ agent }) => [
              agent.id,
              agent.display_name,
            ])}
            itemKey={({ agent }) => agent.id}
            noun="agent"
            label="Agents"
            header={<ListHeader title="Agent" columns={AGENT_COLUMNS} chevron />}
            empty={
              <EmptyState
                compact
                title={rows.length ? "No agents match" : "No agents yet"}
              />
            }
            renderItem={({ agent, detail }) => {
              const config = detail?.live?.manifest;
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
                  hint={
                    <>
                      <Mono>{agent.id}</Mono>{" "}
                      {agent.includes_unverified && <UnverifiedAgentMark />}
                    </>
                  }
                >
                  <Cell width={150}>
                    {!detail ? null : detail.channels.length ? (
                      <ChannelKinds channels={detail.channels} />
                    ) : (
                      <Quiet>No channels yet</Quiet>
                    )}
                  </Cell>
                  <Cell width={100}>
                    {config ? (
                      <span className="type-meta">
                        {agentPackageIds(config).length}
                      </span>
                    ) : null}
                  </Cell>
                  <Cell width={96}>
                    {config ? <Chains chains={config.chains} compact /> : null}
                  </Cell>
                  <Cell width={120}>
                    <StatusPill
                      tone={status.tone}
                      dot={status.tone === "success"}
                    >
                      {status.label}
                    </StatusPill>
                  </Cell>
                  <RowChevron />
                </Row>
              );
            }}
          />
        </ListGroup>
        <p className="type-meta text-aomi-muted px-0.5">
          Choose Agent in <Link href="/new" className="underline">New</Link> or publish an entry from <Mono>aomi.yaml</Mono> with the CLI. Build holds
          channel tokens and tracks the live release.{" "}
          <a
            href="https://aomi.dev/docs"
            target="_blank"
            rel="noreferrer"
            className="text-aomi-fg font-medium hover:underline"
          >
            How agents are configured{" "}
            <ArrowSquareOutIcon className="inline size-3" aria-hidden />
          </a>
        </p>
      </section>
      <Card
        title="Channels"
        count={channels.length || undefined}
        action={
          <Link
            href="/channels"
            className="type-meta text-aomi-muted hover:text-aomi-fg"
          >
            Manage channels
          </Link>
        }
      >
        <ListPanel
          items={channels}
          itemKey={({ channel }) => channel.id}
          noun="channel"
          label="Channels"
          searchText={({ channel, agent }) => [
            channel.external_bot_id,
            usernames.get(channel.external_bot_id),
            channelLabel(channel.kind),
            agent.display_name,
          ]}
          searchFrom={9}
          empty={<EmptyState compact title="No channels yet" />}
          renderItem={({ channel, agent }) => {
            const username = usernames.get(channel.external_bot_id);
            return (
              <Row
                leading={<ChannelMark kind={channel.kind} />}
                label={username ? `@${username}` : channel.external_bot_id}
                hint={
                  <>
                    {channelLabel(channel.kind)}
                    {username ? (
                      <>
                        {" · "}
                        <Mono>{channel.external_bot_id}</Mono>
                      </>
                    ) : null}
                  </>
                }
              >
                <Cell width={144}>
                  <AgentChip agent={agent} />
                </Cell>
                <Cell width={132}>
                  <StatusPill
                    tone={channel.live ? "success" : "neutral"}
                    dot={channel.live}
                  >
                    {channel.live ? "Connected" : "Off"}
                  </StatusPill>
                </Cell>
                <Cell width={96} end>
                  <Link
                    href="/channels"
                    className={aomiButton({ size: "sm" })}
                  >
                    Manage
                  </Link>
                </Cell>
              </Row>
            );
          }}
        />
      </Card>
    </>
  );
}

/** An agent's name in a chip, after its 16px mark. */
function AgentChip({ agent }: { agent: AgentName }) {
  return (
    <Chip round icon={<AgentMark id={agent.id} size={16} />}>
      <span className="truncate">{agent.display_name}</span>
    </Chip>
  );
}

/** The agents that use a package: one as a chip, more as a count. */
function UsedBy({ agents }: { agents: AgentName[] }) {
  if (agents.length === 0) return <Quiet>No agent yet</Quiet>;
  if (agents.length === 1) return <AgentChip agent={agents[0]} />;
  return <span className="type-meta">{plural(agents.length, "agent")}</span>;
}

const PACKAGE_COLUMNS = [
  { label: "Runs as", width: 112 },
  { label: "Contents", width: 120 },
  { label: "Used by", width: 140 },
  { label: "Status", width: 120 },
];

/** A package id with its publisher muted, and Aomi's mark. */
function PackageName({ id, verified }: { id: string; verified: boolean }) {
  return (
    <>
      <span className="text-aomi-muted font-normal">
        {id.slice(0, id.indexOf("/") + 1)}
      </span>
      {shortName(id)} <VerificationMark verified={verified} />
    </>
  );
}

type OwnedPackage = {
  pkg: Publisher["packages"][number];
  chains: string[];
  detail: ReturnType<typeof usePackages>[number];
};

const isLive = (pkg: Publisher["packages"][number]) =>
  packageStatus(pkg).tone === "success";

function OwnedPackageRow({
  item: { pkg, detail, chains },
  usedBy,
}: {
  item: OwnedPackage;
  usedBy: AgentName[];
}) {
  const status = packageStatus(pkg);
  const live = detail?.live;
  return (
    <Row
      leading={<PackageTile id={pkg.id} iconUrl={pkg.icon_url} />}
      label={
        <Link href={`/packages/${shortName(pkg.id)}`} className={ROW_LINK}>
          <PackageName id={pkg.id} verified={pkg.verified} />
        </Link>
      }
      hint={
        <>
          {pkg.listing === "delisted" ? "Removed by Aomi" : detail?.package.description}
          {chains.length > 0 && <Chains chains={chains} compact />}
        </>
      }
    >
      <Cell width={112}>
        {live ? (
          <span className="type-meta">{packageKind(live.tools.length)}</span>
        ) : null}
      </Cell>
      <Cell width={120}>
        {live ? (
          <span className="type-meta truncate">
            {live.tools.length
              ? `${plural(live.skills.length, "skill")} · ${plural(live.tools.length, "tool")}`
              : plural(live.skills.length, "skill")}
          </span>
        ) : null}
      </Cell>
      <Cell width={140}>
        <UsedBy agents={usedBy} />
      </Cell>
      <Cell width={120}>
        <StatusPill tone={status.tone} dot={status.tone === "success"}>
          {status.label}
        </StatusPill>
      </Cell>
      <RowChevron />
    </Row>
  );
}

/** The same agents use every row: say it once in the header, not per row. */
function sameUsers(lists: AgentName[][]): AgentName[] | null {
  const first = lists[0];
  if (!first) return null;
  const key = (agents: AgentName[]) => agents.map((agent) => agent.id).sort().join("\n");
  return lists.every((agents) => key(agents) === key(first)) ? first : null;
}

/** Narrows the page's packages to those in one state. */
const PACKAGE_STATUS = [
  { id: "", label: "Any status" },
  { id: "live", label: "Live" },
  { id: "not-live", label: "Not live" },
];

function PackageList({ publisher }: { publisher: Publisher }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const { packages } = publisher;
  const catalog = usePackageCatalog();
  const details = usePackages(packages.map((pkg) => pkg.id));
  const agents = useAgents(publisher.agents.map((agent) => agent.id));
  const usedBy = (id: string) => agentsUsingPackage(agents, id);
  const owned: OwnedPackage[] = packages.map((pkg, index) => ({
    pkg,
    detail: details[index],
    chains: details[index]?.live?.chains ?? catalog.data?.get(pkg.id)?.chains ?? [],
  }));
  // Packages of other publishers that this publisher's agents use. Their
  // display metadata comes from the same public catalog as the agent page.
  const foreignIds = [
    ...new Set(
      agents.flatMap((agent) => agentPackageIds(agent?.live?.manifest)),
    ),
  ].filter((id) => !packages.some((pkg) => pkg.id === id));
  // They are in use, so "Not live" leaves them out.
  const foreign =
    status === "not-live"
      ? []
      : filterItems(
          agentPackageRows(foreignIds, [], [], catalog.data),
          query,
          (row) => [
            row.display_name,
            row.id,
            row.id.split("/")[0],
            row.description,
            ...row.tags,
          ],
        );
  const shown = filterItems(
    owned.filter(({ pkg }) => !status || isLive(pkg) === (status === "live")),
    query,
    ({ pkg, detail }) => [
      pkg.id,
      pkg.display_name,
      detail?.package.description,
    ],
  );
  const shared = sameUsers(foreignIds.map(usedBy));

  return (
    <>
      {packages.length || foreignIds.length ? (
        <PageBar>
          <PageTools
            search={{ label: "Search packages", query, onChange: setQuery }}
            onClear={
              query || status
                ? () => {
                    setQuery("");
                    setStatus("");
                  }
                : undefined
            }
          >
            <Menu
              label="Status"
              value={status}
              onChange={setStatus}
              options={PACKAGE_STATUS}
            />
          </PageTools>
        </PageBar>
      ) : null}
      <Card title="Your packages" count={shown.length}>
        <ListPanel
          items={shown}
          itemKey={({ pkg }) => pkg.id}
          noun="package"
          label="Your packages"
          header={
            <ListHeader title="Package" columns={PACKAGE_COLUMNS} chevron />
          }
          empty={
            packages.length ? (
              <EmptyState compact title="No packages match" />
            ) : (
              <EmptyState compact title="No packages yet" description="Packages you list appear in the Library in Aomi Chat once they are live." />
            )
          }
          renderItem={(item) => (
            <OwnedPackageRow item={item} usedBy={usedBy(item.pkg.id)} />
          )}
        />
      </Card>
      {foreign.length ? (
        <Card
          title="From other publishers"
          count={foreign.length}
          help="Packages other publishers made that your agents use. Their pages are in the Library in Aomi Chat."
          action={
            shared?.length ? (
              <span className="type-meta text-aomi-muted flex items-center gap-1.5 max-sm:hidden">
                Used by <UsedBy agents={shared} />
              </span>
            ) : null
          }
          // A phone has no room beside the title: the line moves under the list.
          footer={
            shared?.length ? (
              <span className="flex items-center gap-1.5 sm:hidden">
                Used by <UsedBy agents={shared} />
              </span>
            ) : null
          }
        >
          <ListPanel
            items={foreign}
            itemKey={(row) => row.id}
            noun="package"
            label="Packages from other publishers"
            layout="rows"
            empty={null}
            renderItem={(row) => (
              <PackageItem
                row={row}
                trailing={shared ? null : <UsedBy agents={usedBy(row.id)} />}
              />
            )}
          />
        </Card>
      ) : null}
      {packages.length ? (
        <p className="type-meta text-aomi-muted text-center">
          Packages you list appear in the Library in Aomi Chat once they are
          live.
        </p>
      ) : null}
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
      <PageHeader
        title={only === "agents" ? "Agents" : "Packages"}
        description={
          <p>
            {only === "agents"
              ? "An agent is Aomi set up for your users: a voice, the packages it may use, wallet rules and the channels people reach it through. It holds no code."
              : "A package bundles skills, tools and guards. People turn it on in chat, and agents use it."}
          </p>
        }
        actions={
          only === "packages" ? (
            <Link href="/new" className={aomiButton({ variant: "primary" })}>
              <PlusIcon />
              New package
            </Link>
          ) : null
        }
      />
      {only === "agents" ? (
        <AgentList publisher={data} />
      ) : (
        <PackageList publisher={data} />
      )}
    </div>
  );
}
