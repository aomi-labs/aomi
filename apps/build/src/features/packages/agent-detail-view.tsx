import {
  DetailRow,
  ListRow,
  StatusPill,
} from "@aomi-labs/widget/host-composition";
import { ListPanel } from "@/components/control-plane/list-panel";
import { useChannelUsernames } from "@/features/operate/channel-names";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import {
  ErrorPanel,
  LoadingPanel,
} from "@/components/control-plane/state-panels";

import { AgentPackages, agentPackageRows } from "./agent-packages";
import { Chains } from "./chains";
import { agentPackageIds, releaseLabel, type Agent } from "./client";
import { useAgent, usePackageCatalog, usePublisher } from "./hooks";
import { ReleaseHistory } from "./release-history";
import { agentStatus, ChannelMark } from "./inventory-view";
import {
  AgentMark,
  Card,
  Columns,
  DETAIL_INSET,
  EmptyRow,
  Field,
  Mono,
  Notice,
  SourceStrip,
  formatTime,
  plural,
} from "./ui";

type Config = NonNullable<Agent["live"]>["manifest"];

const CHANNEL_KIND: Record<string, string> = {
  telegram: "Telegram bot",
  widget: "Widget",
  page: "Page",
  api: "API",
};

function StatusNotice({ agent, name }: { agent: Agent; name: string }) {
  const { status } = agent.agent;
  if (status === "needs_rebuild")
    return (
      <Notice>
        Needs a rebuild: this agent was carried over from an earlier deployment
        and its packages have no live release yet. From your repo, publish and
        promote the packages first, then the agent:
        <ol className="mt-1.5 list-decimal pl-5">
          <li>
            <code className="font-mono">
              aomi build publish --promote --package &lt;package&gt;
            </code>{" "}
            for each package it lists
          </li>
          <li>
            <code className="font-mono">
              aomi build publish --promote --agent {name}
            </code>
          </li>
        </ol>
        Promoting the agent turns it back on.
      </Notice>
    );
  if (status === "retired")
    return (
      <Notice>
        Retired: this agent no longer answers. Its history is kept.
      </Notice>
    );
  if (status === "inactive")
    return (
      <Notice>
        Inactive: no one can chat with this agent until it is turned on.
      </Notice>
    );
  if (!agent.live)
    return (
      <Notice>
        No release is live yet. Publish it with{" "}
        <code className="font-mono">aomi build publish --agent {name}</code>,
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
    <Notice>
      Built on <Mono>{base.agent}</Mono> release {base.pinned}; release{" "}
      {base.live} is live now. Republish to take its packages:{" "}
      <code className="font-mono">
        aomi build publish --promote --agent {name}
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
        <Field label="Families">
          {rules.families.join(", ").toUpperCase()}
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
        empty={<EmptyRow>No channels yet</EmptyRow>}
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
                  {channel.live ? "Active" : "Off"}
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
  const { data, error, isPending } = useAgent(name);
  const publisher = usePublisher();
  const catalog = usePackageCatalog();
  if (isPending) return <LoadingPanel label="Loading agent…" />;
  if (error) return <ErrorPanel message={error.message} />;
  const status = agentStatus(data.agent.status);
  const { live } = data;
  const manifest = live?.manifest;
  const ids = agentPackageIds(manifest);
  return (
    <div className={pageFrame}>
      <PageHeader
        leading={<AgentMark size={48} />}
        title={data.agent.display_name}
        badges={
          <>
            {data.agent.includes_unverified && (
              <StatusPill tone="warning">
                Includes unverified packages
              </StatusPill>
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
                <Mono>{releaseLabel(live)}</Mono> live since{" "}
                {formatTime(live.created_at)}
              </p>
              <SourceStrip repo={live.source_repo} commit={live.commit} />
            </>
          ) : null
        }
      />
      <StatusNotice agent={data} name={name} />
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
