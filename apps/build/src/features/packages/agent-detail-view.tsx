import { publishCommand } from "./commands";
import {
  DetailRow,
  ListRow,
  StatusPill,
  UnverifiedAgentMark,
} from "@aomi-labs/widget/host-composition";
import { ListPanel } from "@/components/control-plane/list-panel";
import { useChannelUsernames } from "@/features/operate/channel-names";
import { PageHeader, pageFrame } from "@/components/control-plane/page";

import { AgentPackages, agentPackageRows } from "./agent-packages";
import { Chains } from "./chains";
import { agentPackageIds, releaseLabel, shortName, type Agent } from "./client";
import { useAgent, usePackageCatalog, usePublisher } from "./hooks";
import { ReleaseHistory } from "./release-history";
import { agentStatus, ChannelMark } from "./inventory-view";
import {
  AgentMark,
  Card,
  Columns,
  DETAIL_INSET,
  Field,
  Mono,
  SourceStrip,
} from "./ui";
import {
  formatDateTime,
  plural,
  EmptyState,
  LoadingPane,
  Notice,
} from "@aomi-labs/widget/controls";

type Config = NonNullable<Agent["live"]>["manifest"];

const CHANNEL_KIND: Record<string, string> = {
  telegram: "Telegram bot",
  widget: "Widget",
  page: "Page",
  api: "API",
};

function StatusNotice({ agent, name, missing, dependencyNote }: { agent: Agent; name: string; missing: string[]; dependencyNote?: string }) {
  const { status } = agent.agent;
  if (status === "needs_rebuild")
    return (
      <Notice tone="neutral">
        Needs a rebuild: this agent was carried over from an earlier deployment
        and cannot answer yet. Check package releases first. Promote existing uploads or publish missing packages from their repositories.
        {dependencyNote && <p role="status">{dependencyNote}</p>}
        <ol className="mt-1.5 list-decimal pl-5">
          {missing.map(pkg => <li key={pkg}><code className="font-mono break-all">{publishCommand("package", pkg, true)}</code></li>)}
          <li>Once dependencies are live, publish and promote the agent from its repository.
            <code className="block font-mono break-all">{publishCommand("agent", name, true)}</code>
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
  if (status === "inactive")
    return (
      <Notice tone="neutral">
        Inactive: no one can chat with this agent until it is turned on.
      </Notice>
    );
  if (!agent.live)
    return (
      <Notice tone="neutral">
        Check Releases for an existing configuration to promote. If none exists, publish with{" "}
        <code className="font-mono break-all">{publishCommand("agent", name)}</code>,
        then promote it below.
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

function Voice({ config }: { config: Config }) {
  return (
    <Card title="Voice" origin="repo">
      <Field label="Name" hint={<Mono>{config.name}</Mono>}>
        {config.display_name}
      </Field>
      <DetailRow
        className={DETAIL_INSET}
        label="Text"
        hint={
          config.voice ? (
            <span className="text-aomi-fg whitespace-pre-wrap">
              {config.voice}
            </span>
          ) : (
            "No voice written: it speaks as Aomi."
          )
        }
      />
    </Card>
  );
}

function Rules({ config }: { config: Config }) {
  const rules = config.wallet_rules;
  return (
    <>
      <Card title="Chains" origin="repo">
        <Field label="Allowed chains" hint="Where the agent may trade">
          {config.chains.length ? <Chains chains={config.chains} /> : "None"}
        </Field>
      </Card>
      <Card title="Wallet rules" origin="repo">
        <Field label="Wallet" hint="Where people trade from">
          {rules.agent
            ? "A wallet made for this agent"
            : "The person's own wallets"}
        </Field>
        <Field label="Approval" hint="When the agent must ask">
          {rules.ask_only || rules.default === "ask"
            ? "Ask every time"
            : "Instant by default"}
        </Field>
      </Card>
      {config.shortcuts.length ? (
        <Card title="Shortcuts" count={config.shortcuts.length} origin="repo">
          <ListPanel
            items={config.shortcuts}
            itemKey={(shortcut) => shortcut.command}
            noun="shortcut"
            label="Shortcuts"
            searchText={(shortcut) => [shortcut.command, shortcut.tool]}
            searchFrom={9}
            empty={null}
            renderItem={(shortcut) => (
              <DetailRow
                className={DETAIL_INSET}
                label={<Mono>/{shortcut.command}</Mono>}
              >
                <span className="text-aomi-muted">
                  <Mono>{shortcut.tool}</Mono>
                </span>
              </DetailRow>
            )}
          />
        </Card>
      ) : null}
    </>
  );
}

function Reach({ config }: { config: Config }) {
  return (
    <Card title="Reach and cost" origin="repo">
      <Field label="Audience">
        {config.audience === "public"
          ? "Anyone"
          : config.audience === "partner"
            ? "Through its partner's app"
            : "Signed-in people"}
      </Field>
      <Field label="Allowed origins">
        {config.allowed_origins.length
          ? config.allowed_origins.join(", ")
          : "Any site"}
      </Field>
      <Field label="Model cost" hint="Chats are counted per agent">
        {config.model_cost === "builder"
          ? "You pay"
          : "Each person, from their own Aomi balance"}
      </Field>
      <Field label="Telegram groups">
        {config.telegram.group.enabled
          ? `On · ${config.telegram.group.tools.join(", ") || "no tools"}`
          : "Off"}
      </Field>
    </Card>
  );
}

/** The agent's channels, each named by its username when Telegram gave one. */
function AgentChannels({ channels }: { channels: Agent["channels"] }) {
  const usernames = useChannelUsernames();
  return (
    <Card
      title="Channels"
      count={channels.length}
      origin="build"
      help="Each channel talks to this one agent. Tokens are set in Build; everything else comes from the file."
    >
      <ListPanel
        items={channels}
        itemKey={(channel) => channel.id}
        noun="channel"
        label="Agent channels"
        searchText={(channel) => [
          channel.external_bot_id,
          usernames.get(channel.external_bot_id),
          CHANNEL_KIND[channel.kind] ?? channel.kind,
        ]}
        searchFrom={9}
        empty={<EmptyState compact title="No channels yet" />}
        renderItem={(channel) => {
          const username = usernames.get(channel.external_bot_id);
          return (
            <ListRow
              leading={<ChannelMark kind={channel.kind} />}
              title={username ? `@${username}` : channel.external_bot_id}
              description={
                <>
                  {CHANNEL_KIND[channel.kind] ?? channel.kind}
                  {username ? (
                    <>
                      {" · "}
                      <Mono>{channel.external_bot_id}</Mono>
                    </>
                  ) : null}
                </>
              }
              trailing={
                <StatusPill
                  tone={channel.live ? "success" : "neutral"}
                  dot={channel.live}
                >
                  {channel.live ? "Connected" : "Off"}
                </StatusPill>
              }
            />
          );
        }}
      />
    </Card>
  );
}

export function AgentDetailView({ name }: { name: string }) {
  const { data, error, isPending, refetch } = useAgent(name);
  const publisher = usePublisher();
  const catalog = usePackageCatalog();
  if (isPending) return <LoadingPane label="Loading agent" className="h-full" />;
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
  return (
    <div className={pageFrame}>
      <PageHeader
        leading={<AgentMark id={data.agent.id} size={48} />}
        title={data.agent.display_name}
        badges={
          <>
            {data.agent.includes_unverified && (
              <UnverifiedAgentMark />
            )}
            <StatusPill tone={status.tone} dot={status.tone === "success"}>
              {status.label}
            </StatusPill>
          </>
        }
        description={
          live ? (
            <>
              <p>
                {manifest && (
                  <>
                    {plural(ids.length, "package")} · {manifest.packages.length}{" "}
                    always on ·{" "}
                  </>
                )}
                {plural(data.channels.length, "channel")} · release{" "}
                <Mono>{releaseLabel(live)}</Mono> selected · recorded{" "}
                {formatDateTime(live.created_at)}
              </p>
              <SourceStrip repo={live.source_repo} commit={live.commit} />
            </>
          ) : null
        }
      />
      <StatusNotice agent={data} name={name} dependencyNote={!manifest || publisher.isError ? "Dependency details unavailable. Check aomi.yaml before publishing." : publisher.isPending ? "Loading package releases…" : undefined} missing={(publisher.data?.packages ?? [])
        .filter(pkg => ids.includes(pkg.id) && pkg.live_release == null)
        .map(pkg => shortName(pkg.id))} />
      <BaseNotice agent={data} name={name} />
      <Columns
        main={
          <>
            {manifest ? (
              <>
                <Voice config={manifest} />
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
                <Rules config={manifest} />
              </>
            ) : null}
            <AgentChannels channels={data.channels} />
            <ReleaseHistory kind="agent" name={name} />
          </>
        }
        side={manifest ? <Reach config={manifest} /> : null}
      />
    </div>
  );
}
