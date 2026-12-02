import {
  aomiButton,
  ListGroup,
  PackageTile,
  StatusPill,
  type StatusTone,
} from "@aomi-labs/widget/host-composition";
import type { ReactNode } from "react";
import {
  CaretRightIcon,
  CodeIcon,
  GlobeIcon,
  PaperPlaneTiltIcon,
  PlusIcon,
  TerminalIcon,
} from "@aomi-labs/widget/icons";

import { UrlLink as Link } from "@/components/url-link";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import {
  ErrorPanel,
  LoadingPanel,
} from "@/components/control-plane/state-panels";

import { ListPanel } from "@/components/control-plane/list-panel";
import { useChannelUsernames } from "@/features/operate/channel-names";

import { agentPackageRows, PackageItem } from "./agent-packages";
import { Chains } from "./chains";
import { agentPackageIds, agentsUsingPackage, shortName, type Agent, type Publisher } from "./client";
import { useAgents, usePackageCatalog, usePackages, usePublisher } from "./hooks";
import {
  AgentMark,
  NameChip,
  Card,
  Cell,
  EmptyRow,
  ListHeader,
  Mono,
  Row,
  VerifiedCheck,
  packageKind,
  plural,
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

export const agentStatus = (status: Publisher["agents"][number]["status"]) =>
  AGENT_STATUS[status] ?? AGENT_STATUS.inactive;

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

/** An agent's status, or "No release live" for an active agent without one. */
function agentRowStatus(
  agent: Publisher["agents"][number],
  detail: Agent | undefined,
) {
  if (agent.status === "active" && detail && !detail.live)
    return { label: "No release live", tone: "neutral" as const };
  return agentStatus(agent.status);
}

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
  { label: "Chains", width: 96 },
  { label: "Status", width: 120 },
];

function AgentList({ publisher }: { publisher: Publisher }) {
  const details = useAgents(publisher.agents.map((agent) => agent.id));
  const usernames = useChannelUsernames();
  const rows = publisher.agents.map((agent, index) => ({
    agent,
    detail: details[index],
  }));
  const channels = details.flatMap((agent) =>
    (agent?.channels ?? []).map((channel) => ({
      channel,
      agent: agent!.agent.display_name,
    })),
  );
  return (
    <>
      <section className="flex flex-col gap-2">
        <ListGroup>
          <ListPanel
            items={rows}
            itemKey={({ agent }) => agent.id}
            noun="agent"
            label="Agents"
            header={<ListHeader title="Agent" columns={AGENT_COLUMNS} chevron />}
            searchText={({ agent }) => [agent.id, agent.display_name]}
            searchFrom={9}
            empty={<EmptyRow>No agents yet</EmptyRow>}
            renderItem={({ agent, detail }) => {
              const config = detail?.live?.manifest;
              const status = agentRowStatus(agent, detail);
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
                  hint={
                    <>
                      <Mono>{agent.id}</Mono>{" "}
                      {agent.includes_unverified && (
                        <StatusPill tone="warning">
                          Includes unverified packages
                        </StatusPill>
                      )}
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
          An agent is added by an <Mono>[[agents]]</Mono> table in{" "}
          <Mono>aomi.toml</Mono>. Commit it and release; the agent shows up
          here. Build only holds channel tokens and which release is live.{" "}
          <a
            href="https://aomi.dev/docs"
            target="_blank"
            rel="noreferrer"
            className="text-aomi-fg font-medium hover:underline"
          >
            How agents are configured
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
            agent,
          ]}
          searchFrom={9}
          empty={<EmptyRow>No channels yet</EmptyRow>}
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
                  <AgentChip name={agent} />
                </Cell>
                <Cell width={132}>
                  <StatusPill
                    tone={channel.live ? "success" : "neutral"}
                    dot={channel.live}
                  >
                    {channel.live ? "Active" : "Off"}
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
function AgentChip({ name }: { name: string }) {
  return (
    <NameChip leading={<AgentMark size={16} />}>{name}</NameChip>
  );
}

/** The agents that use a package: one as a chip, more as a count. */
function UsedBy({ names }: { names: string[] }) {
  if (names.length === 0) return <Quiet>No agent yet</Quiet>;
  if (names.length === 1) return <AgentChip name={names[0]} />;
  return <span className="type-meta">{plural(names.length, "agent")}</span>;
}

const PACKAGE_COLUMNS = [
  { label: "Runs as", width: 112 },
  { label: "Contents", width: 120 },
  { label: "Used by", width: 140 },
  { label: "Status", width: 120 },
];

/** A package id with its publisher muted, and the verified check. */
function PackageName({ id, verified }: { id: string; verified?: boolean }) {
  return (
    <>
      <span className="text-aomi-muted font-normal">
        {id.slice(0, id.indexOf("/") + 1)}
      </span>
      {shortName(id)}
      {verified ? (
        <VerifiedCheck />
      ) : (
        <StatusPill tone="warning">Unverified</StatusPill>
      )}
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
  usedBy: string[];
}) {
  const status = packageStatus(pkg);
  const live = detail?.live;
  return (
    <Row
      leading={<PackageTile iconUrl={pkg.icon_url} />}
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
        <UsedBy names={usedBy} />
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
function sameUsers(lists: string[][]): string[] | null {
  const first = lists[0];
  if (!first) return null;
  const key = (names: string[]) => [...names].sort().join("\n");
  return lists.every((names) => key(names) === key(first)) ? first : null;
}

function PackageList({ publisher }: { publisher: Publisher }) {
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
  const foreign = agentPackageRows(foreignIds, [], [], catalog.data);
  const shared = sameUsers(foreignIds.map(usedBy));

  return (
    <>
      <Card title="Your packages" count={packages.length}>
        <ListPanel
          items={owned}
          itemKey={({ pkg }) => pkg.id}
          noun="package"
          label="Your packages"
          header={
            <ListHeader title="Package" columns={PACKAGE_COLUMNS} chevron />
          }
          searchText={({ pkg, detail }) => [
            pkg.id,
            pkg.display_name,
            detail?.package.description,
          ]}
          filters={[
            { value: "all", label: "All", match: () => true },
            { value: "live", label: "Live", match: ({ pkg }) => isLive(pkg) },
            {
              value: "not-live",
              label: "Not live",
              match: ({ pkg }) => !isLive(pkg),
            },
          ]}
          empty={
            <EmptyRow description="Packages you list appear in the Library in Aomi Chat once they are live.">
              No packages yet
            </EmptyRow>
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
                Used by <UsedBy names={shared} />
              </span>
            ) : null
          }
          // A phone has no room beside the title: the line moves under the list.
          footer={
            shared?.length ? (
              <span className="flex items-center gap-1.5 sm:hidden">
                Used by <UsedBy names={shared} />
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
            searchText={(row) => [
              row.display_name,
              row.id,
              row.id.split("/")[0],
              row.description,
              ...row.tags,
            ]}
            empty={null}
            renderItem={(row) => (
              <PackageItem
                row={row}
                trailing={shared ? null : <UsedBy names={usedBy(row.id)} />}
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
  const { data, error, isPending } = usePublisher();
  if (isPending)
    return <LoadingPanel label="Loading your agents and packages…" />;
  if (error) return <ErrorPanel message={error.message} />;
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
