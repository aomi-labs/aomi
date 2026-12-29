import {
  aomiButton,
  ListRow,
  StatusPill,
  UnverifiedAgentMark,
} from "@aomi-labs/widget/host-composition";
import { ChatCircleIcon, PencilSimpleIcon } from "@aomi-labs/widget/icons";
import {
  EmptyState,
  formatCount,
  formatDate,
  formatMs,
  formatPercent,
  Notice,
  PageBar,
  plural,
  SectionTabs,
} from "@aomi-labs/widget/controls";
import { useState } from "react";

import { ListPanel } from "@/components/control-plane/list-panel";
import {
  LoadingPage,
  PageHeader,
  pageFrame,
} from "@/components/control-plane/page";
import { total, useAgentDay } from "@/features/operate/activity";
import { useChannelDetails } from "@/features/operate/channel-names";
import { agentPageUrl, TryAgent } from "@/features/try/try-chat";

import { HourlyChart } from "./activity-chart";
import { ArchiveButton, ArchivedNotice } from "./archive";
import { AgentPackages, agentPackageRows } from "./agent-packages";
import { Chains } from "./chains";
import { agentPackageIds, releaseLabel, shortName, type Agent } from "./client";
import { publishCommand } from "./commands";
import { useAgent, usePackageCatalog, usePublisher } from "./hooks";
import {
  agentStatus,
  ChannelMark,
  ChannelState,
  channelText,
} from "./inventory-view";
import { ReleaseHistory } from "./release-history";
import { SitesField } from "./sites";
import {
  AgentMark,
  Card,
  Columns,
  Dim,
  Field,
  manifestUrl,
  Mono,
  More,
  Source,
  Stats,
} from "./ui";

type Config = NonNullable<Agent["live"]>["manifest"];

function StatusNotice({
  agent,
  name,
  missing,
  dependencyNote,
}: {
  agent: Agent;
  name: string;
  missing: string[];
  dependencyNote?: string;
}) {
  const { status } = agent.agent;
  if (status === "needs_rebuild")
    return (
      <Notice tone="neutral">
        Needs a rebuild: this agent was carried over from an earlier deployment
        and cannot answer yet. Check package releases first. Promote existing
        uploads or publish missing packages from their repositories.
        {dependencyNote && <p role="status">{dependencyNote}</p>}
        <ol className="mt-1.5 list-decimal pl-5">
          {missing.map((pkg) => (
            <li key={pkg}>
              <code className="font-mono break-all">
                {publishCommand("package", pkg, true)}
              </code>
            </li>
          ))}
          <li>
            Once dependencies are live, publish and promote the agent from its
            repository.
            <code className="block font-mono break-all">
              {publishCommand("agent", name, true)}
            </code>
          </li>
        </ol>
      </Notice>
    );
  if (status === "retired")
    return (
      <Notice tone="neutral">
        Retired: this agent no longer answers. Its history is kept.
      </Notice>
    );
  if (status === "inactive") return <ArchivedNotice kind="agent" name={name} />;
  if (!agent.live)
    return (
      <Notice tone="neutral">
        Check Releases for an existing configuration to promote. If none exists,
        publish with{" "}
        <code className="font-mono break-all">
          {publishCommand("agent", name)}
        </code>
        , then promote it below.
      </Notice>
    );
  return null;
}

/** The agent this one extends moved on: republishing takes its packages (D12). */
function BaseNotice({ agent, name }: { agent: Agent; name: string }) {
  const { base } = agent;
  if (!base || base.live === null || base.live === base.pinned) return null;
  return (
    <Notice tone="neutral">
      Built on <Mono>{base.agent}</Mono> release {base.pinned}; release{" "}
      {base.live} is live now. Republish to take its packages:{" "}
      <code className="font-mono break-all">
        {publishCommand("agent", name, true)}
      </code>
    </Notice>
  );
}

/** How the agent did in the last 24 hours. */
function Day({ id }: { id: string }) {
  const { agentId, day, loading } = useAgentDay(id);
  const href = agentId ? `/operate/observability/${agentId}` : undefined;
  const funnel = day?.detail.funnel;
  const hourly = day?.detail.hourly;
  const people = day?.detail.activeUsers24h;
  const calls = total(day?.detail.tools.map((tool) => tool.calls) ?? []);
  const errors = total(day?.detail.tools.map((tool) => tool.errors) ?? []);
  const latency = day?.health?.metrics?.p95LatencyMs;
  const none = loading ? "Loading…" : "Unavailable";
  return (
    <Stats
      label="Last 24 hours"
      items={[
        {
          label: "Chats",
          href,
          value: formatCount(funnel?.chats24h),
          note:
            funnel?.chats24h == null
              ? none
              : people == null
                ? "24 hours"
                : plural(people, "person", "people"),
          chart: <HourlyChart values={hourly?.chats} noun="chat" height={30} />,
        },
        {
          label: "Tool calls",
          href,
          value: formatCount(funnel?.toolCalls24h),
          note:
            funnel?.toolCalls24h == null
              ? none
              : calls && errors != null
                ? `${formatPercent(errors / calls)} failed`
                : "24 hours",
          chart: (
            <HourlyChart
              values={hourly?.toolCalls}
              noun="tool call"
              height={30}
            />
          ),
        },
        {
          label: "Transactions",
          href,
          value: formatCount(day?.health?.metrics?.transactions24h),
          note:
            day?.health?.metrics?.transactions24h == null ? none : "24 hours",
          chart: (
            <HourlyChart
              values={hourly?.transactions}
              noun="transaction"
              height={30}
            />
          ),
        },
        {
          label: "Reply time",
          href,
          value: formatMs(latency),
          note:
            latency == null
              ? day
                ? "No replies yet"
                : none
              : "95% are faster",
          chart: (
            <HourlyChart
              values={hourly?.p95LatencyMs}
              noun="reply time"
              format={formatMs}
              height={30}
            />
          ),
        },
      ]}
    />
  );
}

function Voice({ id, config }: { id: string; config: Config }) {
  return (
    <Card title="Voice" className="flex gap-4 divide-y-0 p-5">
      <AgentMark id={id} />
      <p className="type-row min-w-0 leading-6 font-normal whitespace-pre-wrap">
        {config.voice || "No voice written. It speaks as Aomi."}
      </p>
    </Card>
  );
}

function Money({ config }: { config: Config }) {
  const rules = config.wallet_rules;
  return (
    <Card title="Money">
      <Field label="Networks">
        {config.chains.length ? <Chains chains={config.chains} /> : "None"}
      </Field>
      <Field label="Wallet">
        {rules.agent ? "Made for this agent" : "Each person’s own"}
      </Field>
      <Field label="Approval">
        {rules.ask_only || rules.default === "ask"
          ? "Ask every time"
          : "Instant"}
      </Field>
    </Card>
  );
}

function Shortcuts({ config }: { config: Config }) {
  if (config.shortcuts.length === 0) return null;
  return (
    <Card title="Shortcuts" count={config.shortcuts.length}>
      <ListPanel
        items={config.shortcuts}
        itemKey={(shortcut) => shortcut.command}
        noun="shortcut"
        label="Shortcuts"
        searchText={(shortcut) => [shortcut.command, shortcut.tool]}
        empty={null}
        renderItem={(shortcut) => (
          <Field label={<Mono>/{shortcut.command}</Mono>}>
            <Mono>{shortcut.tool}</Mono>
          </Field>
        )}
      />
    </Card>
  );
}

function Reach({
  agent,
  name,
  config,
}: {
  agent: Agent;
  name: string;
  config: Config;
}) {
  const { group } = config.telegram;
  return (
    <Card title="Reach and cost">
      <Field label="Who can use it">
        {config.audience === "public"
          ? "Anyone"
          : config.audience === "partner"
            ? "Its partner’s app"
            : "Signed-in people"}
      </Field>
      <SitesField agent={agent} name={name} />
      <Field label="Model cost">
        {config.model_cost === "builder" ? "You pay" : "Each person pays"}
      </Field>
      <Field label="Telegram groups">
        {group.enabled ? `On · ${group.tools.join(", ") || "no tools"}` : "Off"}
      </Field>
    </Card>
  );
}

/** The agent's channels, each named by its username when Telegram gave one. */
function AgentChannels({ channels }: { channels: Agent["channels"] }) {
  const details = useChannelDetails();
  return (
    <Card
      title="Channels"
      count={channels.length}
      action={<More href="/channels">Manage</More>}
    >
      <ListPanel
        items={channels}
        itemKey={(channel) => channel.id}
        noun="channel"
        label="Agent channels"
        searchText={(channel) => [
          channel.external_bot_id,
          details.get(channel.external_bot_id)?.username,
          channel.kind,
        ]}
        empty={<EmptyState compact title="No channels yet" />}
        renderItem={(channel) => {
          const { title, description, botId } = channelText(channel, details);
          return (
            <ListRow
              leading={<ChannelMark kind={channel.kind} />}
              title={title}
              description={
                <>
                  {description}
                  {botId ? (
                    <>
                      {" · "}
                      <Mono>{botId}</Mono>
                    </>
                  ) : null}
                </>
              }
              trailing={<ChannelState live={channel.live} />}
            />
          );
        }}
      />
    </Card>
  );
}

const TABS = ["Overview", "Try it"] as const;
type Tab = (typeof TABS)[number];

export function AgentDetailView({ name }: { name: string }) {
  const { data, error, isPending, refetch } = useAgent(name);
  const publisher = usePublisher();
  const catalog = usePackageCatalog();
  const [tab, setTab] = useState<Tab>("Overview");
  if (isPending) return <LoadingPage label="Loading agent" />;
  if (error)
    return (
      <div className={pageFrame}>
        <Notice onRetry={() => void refetch()}>{error.message}</Notice>
      </div>
    );
  const status = agentStatus(data.agent);
  const { live } = data;
  const manifest = live?.manifest;
  const ids = agentPackageIds(manifest);
  // A partner's agent takes only the people its partner sends.
  const open = data.agent.ready && manifest?.audience !== "partner";
  return (
    <div className={pageFrame}>
      <PageHeader
        leading={<AgentMark id={data.agent.id} size={48} />}
        title={data.agent.display_name}
        badges={
          <>
            <StatusPill tone={status.tone} dot={status.tone === "success"}>
              {status.label}
            </StatusPill>
            {data.agent.includes_unverified ? <UnverifiedAgentMark /> : null}
          </>
        }
        description={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Dim>
              <Mono>{data.agent.id}</Mono>
            </Dim>
            {live ? (
              <>
                <Source repo={live.source_repo} commit={live.commit} />
                <Dim>
                  Release <Mono>{releaseLabel(live)}</Mono> ·{" "}
                  {formatDate(live.created_at)}
                </Dim>
              </>
            ) : null}
          </div>
        }
        actions={
          <>
            {live?.source_repo ? (
              <a
                href={manifestUrl(live.source_repo, live.commit)}
                target="_blank"
                rel="noreferrer"
                className={aomiButton()}
              >
                <PencilSimpleIcon />
                Edit in GitHub
              </a>
            ) : null}
            {open ? (
              <a
                href={agentPageUrl(data.agent.id)}
                target="_blank"
                rel="noreferrer"
                className={aomiButton({ variant: "primary" })}
              >
                <ChatCircleIcon />
                Open chat
              </a>
            ) : null}
          </>
        }
      />
      <StatusNotice
        agent={data}
        name={name}
        dependencyNote={
          !manifest || publisher.isError
            ? "Dependency details unavailable. Check aomi.yaml before publishing."
            : publisher.isPending
              ? "Loading package releases…"
              : undefined
        }
        missing={(publisher.data?.packages ?? [])
          .filter((pkg) => ids.includes(pkg.id) && pkg.live_release == null)
          .map((pkg) => shortName(pkg.id))}
      />
      <BaseNotice agent={data} name={name} />
      {open ? (
        <PageBar
          tabs={
            <SectionTabs
              label="Agent sections"
              items={TABS}
              value={tab}
              onChange={setTab}
            />
          }
        />
      ) : null}
      {tab === "Try it" && open ? (
        <TryAgent
          id={data.agent.id}
          name={data.agent.display_name}
          modelCost={manifest?.model_cost}
        />
      ) : (
        <>
          {live ? <Day id={data.agent.id} /> : null}
          <Columns
            main={
              <>
                {manifest ? (
                  <>
                    <Voice id={data.agent.id} config={manifest} />
                    <AgentPackages
                      key={data.agent.id}
                      rows={agentPackageRows(
                        ids,
                        manifest.packages,
                        publisher.data?.packages ?? [],
                        catalog.data,
                        live?.packages,
                      )}
                      base={data.base?.agent}
                    />
                  </>
                ) : null}
                <AgentChannels channels={data.channels} />
                {manifest ? <Shortcuts config={manifest} /> : null}
                <ReleaseHistory kind="agent" name={name} />
              </>
            }
            side={
              manifest || data.agent.status === "active" ? (
                <>
                  {manifest ? (
                    <>
                      <Reach agent={data} name={name} config={manifest} />
                      <Money config={manifest} />
                    </>
                  ) : null}
                  {data.agent.status === "active" ? (
                    <ArchiveButton
                      kind="agent"
                      name={name}
                      title={data.agent.display_name}
                    />
                  ) : null}
                </>
              ) : null
            }
          />
        </>
      )}
    </div>
  );
}
