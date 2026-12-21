import { usePublisher } from "@/features/packages/hooks";
import { agentRowStatus } from "@/features/packages/inventory-view";
import type {
  Channel,
  ChannelAgent,
  UserChannelsResult,
} from "@aomi-labs/deploy";
// Telegram bot channels for the Integrations page: provider rail, the
// how-it-works explainer, an inline add flow, and one card per registered
// channel with in-place agent editing.

import { cn } from "@aomi-labs/widget";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChatCircleIcon, PlusIcon, TrashIcon } from "@aomi-labs/widget/icons";
import { useCallback, useId, useMemo, useState } from "react";
import type React from "react";
import { useGitHubSession } from "@/components/control-plane/github-session-context";
import {
  LoadingPanel,
} from "@/components/control-plane/state-panels";
import {
  buildQueryKeys,
  buildQueryStaleTime,
  githubAccountKey,
} from "@/lib/query-keys";
import { ListPanel } from "@/components/control-plane/list-panel";
import { TelegramHowItWorks } from "@/features/integrations/how-it-works";
import { ThreadModeControl } from "@/features/integrations/thread-mode-control";
import { API_PATHS } from "@/lib/api-paths";
import { operateFetch } from "./client";
import { readJsonResponse } from "@/lib/request-retry";
import {
  DetailRow,
  detailValueClass,
  ListGroup,
  SectionHeader,
} from "@aomi-labs/widget/host-composition";
import { DETAIL_INSET } from "@/features/packages/ui";
import {
  aomiButton,
  dataTable,
  EmptyState,
  StatusPill,
  statusTone,
  Tag,
} from "@aomi-labs/widget/controls";

type ChannelsPayload = Partial<UserChannelsResult>;

/** The BFF's `/operate/channels/:id/webhook` result: Telegram's registered
 *  webhook compared with Aomi's, plus Telegram's own delivery stats. */
type WebhookCheck = {
  urlMatches: boolean;
  pendingUpdateCount: number;
  lastErrorMessage: string | null;
  reasserted: boolean;
  warning?: string | null;
};

type AgentOption = {
  needsPublisher: boolean;
  blocked: string | null;
  agentId: number;
  name: string;
  slug: string;
};

/** Channel-level command config as typed. Only fields that differ from the
 *  seed are sent, so an untouched card never rewrites what the manager has. */
type CommandDraft = {
  miniAppUrl: string;
  miniAppLabel: string;
  commandEndpoint: string;
  commands: string;
};

/** The PATCH/POST fragment for a command draft: URL fields send `null` when
 *  cleared, `commands` is the normalised list. Fields whose seed matches are
 *  omitted (= unchanged). */
function commandPatch(
  draft: CommandDraft,
  seed: CommandDraft,
): {
  miniAppUrl?: string | null;
  miniAppLabel?: string | null;
  commandEndpoint?: string | null;
  commands?: string[];
} {
  const url = (value: string) => value.trim() || null;
  return {
    ...(url(draft.miniAppUrl) !== url(seed.miniAppUrl)
      ? { miniAppUrl: url(draft.miniAppUrl) }
      : {}),
    ...(url(draft.miniAppLabel) !== url(seed.miniAppLabel)
      ? { miniAppLabel: url(draft.miniAppLabel) }
      : {}),
    ...(url(draft.commandEndpoint) !== url(seed.commandEndpoint)
      ? { commandEndpoint: url(draft.commandEndpoint) }
      : {}),
    ...(commandList(draft.commands).join(" ") !==
    commandList(seed.commands).join(" ")
      ? { commands: commandList(draft.commands) }
      : {}),
  };
}

function commandSeed(channel?: Channel): CommandDraft {
  return {
    miniAppUrl: channel?.miniAppUrl ?? "",
    miniAppLabel: channel?.miniAppLabel ?? "",
    commandEndpoint: channel?.commandEndpoint ?? "",
    commands: (channel?.commands ?? []).join(", "),
  };
}

function commandList(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((command) => command.trim().replace(/^\/+/, "").toLowerCase())
    .filter(Boolean);
}


function displayChannelName(channel: Channel): string {
  if (channel.label?.trim()) return channel.label;
  if (channel.platformUsername?.trim()) return `@${channel.platformUsername}`;
  return channel.externalBotId ?? channel.id;
}

function maskedToken(channel: Channel): string {
  return `${channel.externalBotId ?? channel.id}:••••••••••••`;
}

function monogram(channel: Channel): string {
  const name =
    channel.label ??
    channel.platformUsername ??
    channel.externalBotId ??
    "channel";
  const parts = name
    .replace(/^@/, "")
    .split(/[_\s-]+/)
    .filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "B";
}

function threadModeLabel(threadMode: string): string {
  return threadMode === "multi" ? "Multiple threads" : "Single thread";
}

function channelsUrl(extra: Record<string, string> = {}): string {
  const params = new URLSearchParams(extra);
  const query = params.toString();
  return query
    ? `${API_PATHS.build.operate.channels}?${query}`
    : API_PATHS.build.operate.channels;
}

// ── shared glyphs (recipes shared with providers-view.tsx) ──────────────────

function RadioGlyph({
  checked,
  disabled,
}: {
  checked: boolean;
  disabled?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
        checked ? "border-aomi-accent" : "border-aomi-muted-soft",
        disabled && "opacity-40",
      )}
    >
      {checked ? (
        <span className="bg-aomi-accent size-2 rounded-full" />
      ) : null}
    </span>
  );
}

// ── agent mapping table ───────────────────────────────────────────────────────

function AgentTable({
  options,
  agentId,
  onChange,
  ghost,
  disabled,
}: {
  options: AgentOption[];
  agentId: number | null;
  onChange: (agentId: number) => void;
  ghost?: ChannelAgent | null;
  disabled?: boolean;
}) {
  const publisher = usePublisher();
  return (
    <div className={dataTable.frame}>
      {options.every(option => option.blocked) && (!options.some(option => option.needsPublisher) || !publisher.isPending) && (
        <p className="type-meta p-3">
          {options.some(option => option.needsPublisher) && publisher.isError ? <button type="button" className="underline" onClick={() => void publisher.refetch()}>Retry readiness check</button> :
            <a className="underline" href="/agents" target="_blank" rel="noreferrer">Review agent readiness (new tab)</a>}
        </p>
      )}
      <table className={cn(dataTable.table, "table-fixed")}>
        <thead className={dataTable.head}>
          <tr>
            <th className={cn(dataTable.th, "w-11")} aria-label="Selected" />
            <th className={dataTable.th}>Agent</th>
            <th className={dataTable.th}>ID</th>
          </tr>
        </thead>
        <tbody className={dataTable.body}>
          {options.map((agent) => (
            <tr
              key={agent.agentId}
              className={cn(
                "transition-colors",
                agentId === agent.agentId
                  ? "bg-aomi-accent-subtle"
                  : "hover:bg-aomi-hover",
              )}
            >
              <td className={dataTable.td}>
                <label className="flex cursor-pointer items-center">
                  <input
                    type="radio"
                    className="sr-only"
                    name="channel-agent"
                    checked={agentId === agent.agentId}
                    disabled={disabled || !!agent.blocked}
                    onChange={() => onChange(agent.agentId)}
                    aria-label={`Select ${agent.name} (${agent.slug})`}
                  />
                  <RadioGlyph checked={agentId === agent.agentId} disabled={!!agent.blocked} />
                </label>
              </td>
              <td className={cn(dataTable.td, "text-aomi-fg truncate")}>
                {agent.name}
                {agent.blocked && <span className="block whitespace-normal text-aomi-muted type-meta">{agent.blocked}</span>}
              </td>
              <td
                className={cn(
                  dataTable.td,
                  "text-aomi-muted truncate type-address",
                )}
              >
                {agent.slug}
              </td>
            </tr>
          ))}
          {ghost ? (
            <tr className="text-aomi-muted">
              <td />
              <td className={dataTable.td}>{ghost.displayName}</td>
              <td className={dataTable.td}>no longer available</td>
            </tr>
          ) : null}
          {!options.length && !ghost ? (
            <tr>
              <td colSpan={3}>
                <EmptyState
                  compact
                  title="No agents yet"
                  description="No deployed agents are available for this account."
                />
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

// ── provider rail ───────────────────────────────────────────────────────────

function ProviderRail({
  channelCount,
  onAdd,
  addOpen,
}: {
  channelCount: number;
  onAdd: () => void;
  addOpen: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="border-aomi-accent-outline bg-aomi-raised flex items-center gap-2 rounded-full border px-4 py-2">
        <svg
          viewBox="0 0 24 24"
          className="size-4 text-[#2AABEE]"
          fill="currentColor"
          aria-hidden
        >
          <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
        </svg>
        <span className="text-aomi-fg type-meta font-medium">
          Telegram
        </span>
        <StatusPill tone={channelCount ? "success" : "neutral"}>
          {channelCount} {channelCount === 1 ? "channel" : "channels"}
        </StatusPill>
      </div>
      <div className="border-aomi-border bg-aomi-raised flex items-center gap-2 rounded-full border px-4 py-2 opacity-55">
        <svg
          viewBox="0 0 24 24"
          className="size-4 text-[#5865F2]"
          fill="currentColor"
          aria-hidden
        >
          <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03Z" />
        </svg>
        <span className="type-meta">Discord</span>
        <Tag>Soon</Tag>
      </div>
      <div className="border-aomi-border bg-aomi-raised flex items-center gap-2 rounded-full border px-4 py-2 opacity-55">
        <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
          <path
            fill="#E01E5A"
            d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313z"
          />
          <path
            fill="#36C5F0"
            d="M8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312z"
          />
          <path
            fill="#2EB67D"
            d="M18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312z"
          />
          <path
            fill="#ECB22E"
            d="M15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z"
          />
        </svg>
        <span className="type-meta">Slack</span>
        <Tag>Soon</Tag>
      </div>
      {!addOpen ? (
        <button
          type="button"
          onClick={onAdd}
          className={`${aomiButton({ variant: "primary" })} ml-auto`}
        >
          <PlusIcon className="size-4" aria-hidden />
          Add channel
        </button>
      ) : null}
    </div>
  );
}

// ── channel card ────────────────────────────────────────────────────────────────

function ChannelCommandFields({
  draft,
  onChange,
  disabled,
  children,
}: {
  draft: CommandDraft;
  onChange: (next: CommandDraft) => void;
  disabled?: boolean;
  /** Extra control rendered under the fields (the reveal-secret row). */
  children?: React.ReactNode;
}) {
  const id = useId();
  const field = (
    key: keyof CommandDraft,
    label: string,
    input: { type: "url" | "text"; placeholder: string },
    help: string,
  ) => (
    <div className="space-y-2 type-meta">
      <label htmlFor={`${id}-${key}`} className="text-aomi-muted block type-meta">
        {label}
      </label>
      <input
        id={`${id}-${key}`}
        type={input.type}
        placeholder={input.placeholder}
        value={draft[key]}
        disabled={disabled}
        onChange={(event) => onChange({ ...draft, [key]: event.target.value })}
        className="border-aomi-border bg-aomi-raised text-aomi-fg h-9 w-full rounded-control border px-3 type-meta"
      />
      <p className="text-aomi-muted type-label">{help}</p>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        {field(
          "miniAppUrl",
          "Mini App URL",
          { type: "url", placeholder: "https://agent.example.com/telegram" },
          "Opened from the bot's menu button. Leave blank for none.",
        )}
        {field(
          "miniAppLabel",
          "Menu button label",
          { type: "text", placeholder: "Open" },
          "Shown on the menu button, up to 32 characters.",
        )}
        {field(
          "commandEndpoint",
          "Command endpoint",
          { type: "url", placeholder: "https://api.example.com/commands" },
          "Custom commands post to this URL as /{command}.",
        )}
        {field(
          "commands",
          "Custom commands",
          { type: "text", placeholder: "b, p, r, chart" },
          "Custom commands are handled by the bot's command service, without an agent turn.",
        )}
      </div>
      {commandList(draft.commands).length > 0 &&
      !draft.commandEndpoint.trim() ? (
        <p className="text-aomi-warning type-meta">
          Custom commands need a command endpoint.
        </p>
      ) : null}
      {children}
    </div>
  );
}

function ChannelStatus({ status }: { status: string }) {
  const active = status === "active";
  return (
    <StatusPill tone={statusTone(status)} dot={active}>
      {active ? "Connected" : status}
    </StatusPill>
  );
}

function ChannelCard({
  channel,
  options,
  editing,
  onBeginEdit,
  onCancel,
  onSave,
  onRemove,
  removing,
  warning,
  onWebhookChecked,
}: {
  channel: Channel;
  options: AgentOption[];
  editing: boolean;
  onBeginEdit: () => void;
  onCancel: () => void;
  onSave: (
    agentId: number,
    threadMode: string,
    commandConfig: ReturnType<typeof commandPatch>,
  ) => Promise<void>;
  onRemove: () => void;
  removing: boolean;
  /** The manager saved the last edit but could not re-point the Telegram
   *  webhook; shown until a check reports fresh state. */
  warning: string | null;
  /** A check returned fresh state: the parent drops the saved warning so a
   *  later remount cannot bring it back. */
  onWebhookChecked: () => void;
}) {
  const [agentId, setAgentId] = useState(channel.agentId);
  const [draftThreadMode, setDraftThreadMode] = useState(channel.threadMode);
  // Seeded from the channel, never from an agent: the config is channel-level.
  const seed = commandSeed(channel);
  const [commandDraft, setCommandDraft] = useState<CommandDraft>(seed);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Shown once per edit session; never logged, never cached in react-query.
  const [secret, setSecret] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  // Last "Check webhook" result for this mount; the row is keyed on the
  // configuration version, so a save clears it along with the drafts.
  const [webhook, setWebhook] = useState<WebhookCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  // The channel's agent when it is no longer one of the builder's agents. It
  // renders as a row without a radio: the manager would refuse saving it, so
  // save stays blocked until another agent is picked.
  const ghost = options.some((option) => option.agentId === channel.agent.id)
    ? null
    : channel.agent;
  const assigned = options.find(option => option.agentId === channel.agentId);
  const canSave =
    options.some(option => option.agentId === agentId && !option.blocked) &&
    agentId !== ghost?.id &&
    (commandList(commandDraft.commands).length === 0 ||
      commandDraft.commandEndpoint.trim().length > 0) &&
    !saving;

  const displayName = displayChannelName(channel);

  return (
    <div className={cn(editing && "bg-aomi-surface")}>
      <div className="flex min-h-14 flex-wrap items-center gap-3 [padding:var(--aomi-row-padding)]">
        <div className="bg-aomi-accent-subtle text-aomi-accent flex size-8 shrink-0 items-center justify-center rounded-full type-label font-semibold">
          {monogram(channel)}
        </div>
        <div className="flex min-w-0 flex-col gap-[var(--aomi-caption-gap)]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-aomi-fg type-row">
              {displayName}
            </span>
            {channel.label && channel.platformUsername ? (
              <span className="text-aomi-muted type-meta">
                @{channel.platformUsername}
              </span>
            ) : null}
          </div>
          <div className="text-aomi-muted type-address">
            {maskedToken(channel)}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2.5">
          <span className="text-aomi-muted type-meta">
            {threadModeLabel(channel.threadMode)}
          </span>
          <ChannelStatus status={channel.status} />
          {!assigned && <span className="type-meta">Agent unavailable · choose another agent</span>}
          {assigned?.blocked && <span className="type-meta">Agent · {assigned.blocked}</span>}
          {editing ? (
            <span className="text-aomi-accent type-meta font-medium">
              Editing
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={onBeginEdit}
                disabled={removing}
                className={aomiButton({ size: "sm" })}
              >
                Change agent
              </button>
              <button
                type="button"
                onClick={onRemove}
                disabled={removing}
                aria-label={`Remove ${displayName}`}
                className={aomiButton({ variant: "ghost", size: "icon-sm" })}
              >
                <TrashIcon className="size-3.5" aria-hidden />
              </button>
            </>
          )}
        </div>
      </div>

      {editing ? (
        <div className="border-aomi-border border-t p-4">
          <div className="mb-3 flex justify-end">
            <ThreadModeControl
              value={draftThreadMode}
              onChange={setDraftThreadMode}
              disabled={saving}
            />
          </div>
          <AgentTable
            options={options}
            agentId={agentId}
            onChange={setAgentId}
            ghost={ghost}
            disabled={saving}
          />
          <div className="mt-5">
            <ChannelCommandFields
              draft={commandDraft}
              onChange={setCommandDraft}
              disabled={saving}
            >
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={saving || revealing}
                  onClick={() => {
                    setRevealing(true);
                    setError(null);
                    fetch(
                      API_PATHS.build.operate.channelCommandSecret(channel.id),
                    )
                      .then(async (res) => {
                        const json = await readJsonResponse<{
                          commandSecret?: string;
                        }>(res, "Failed to reveal secret");
                        if (!json.commandSecret) {
                          throw new Error("Failed to reveal secret");
                        }
                        setSecret(json.commandSecret);
                      })
                      .catch((err: unknown) => {
                        setError(
                          err instanceof Error
                            ? err.message
                            : "Failed to reveal secret",
                        );
                      })
                      .finally(() => setRevealing(false));
                  }}
                  className={aomiButton({ size: "sm" })}
                >
                  {revealing ? "Revealing..." : "Reveal command secret"}
                </button>
                {secret ? (
                  <input
                    type="text"
                    readOnly
                    value={secret}
                    aria-label="Command secret"
                    onFocus={(event) => event.currentTarget.select()}
                    className="border-aomi-border bg-aomi-raised text-aomi-fg h-8 min-w-0 flex-1 rounded-control border px-3 type-address"
                  />
                ) : (
                  <span className="text-aomi-muted type-label">
                    Signs every command request as x-aomi-signature.
                  </span>
                )}
              </div>
            </ChannelCommandFields>
          </div>
          <div className="mt-6 flex items-center justify-between gap-4">
            <span className="text-aomi-muted type-meta">One agent per channel</span>
            <div className="flex items-center gap-3">
              {error ? (
                <span className="text-aomi-danger type-meta">{error}</span>
              ) : null}
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setAgentId(channel.agentId);
                  setDraftThreadMode(channel.threadMode);
                  setCommandDraft(seed);
                  setSecret(null);
                  setError(null);
                  onCancel();
                }}
                className={aomiButton({ size: "sm" })}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canSave}
                onClick={() => {
                  setSaving(true);
                  setError(null);
                  onSave(
                    agentId,
                    draftThreadMode,
                    commandPatch(commandDraft, seed),
                  )
                    .then(() => setSecret(null))
                    .catch((err: unknown) => {
                      setError(
                        err instanceof Error
                          ? err.message
                          : "Failed to save agent",
                      );
                    })
                    .finally(() => setSaving(false));
                }}
                className={aomiButton({ variant: "primary" })}
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="divide-aomi-border border-aomi-border divide-y border-t">
          <DetailRow label="Agent" className={DETAIL_INSET}>
            <span className={detailValueClass}>
              {channel.agent.displayName}
              {channel.agent.projectLabel ? (
                <span className="text-aomi-muted font-normal">
                  {" "}
                  · {channel.agent.projectLabel}
                </span>
              ) : null}
            </span>
          </DetailRow>
          <DetailRow
            label="Mini App and commands"
            className={DETAIL_INSET}
            hint={
              <span
                className="type-address"
                data-testid="channel-command-summary"
              >
                Mini App:{" "}
                {channel.miniAppUrl
                  ? `${channel.miniAppLabel ?? "Open"} → ${channel.miniAppUrl}`
                  : "none"}
                {channel.commandEndpoint
                  ? ` · endpoint: ${channel.commandEndpoint}`
                  : ""}
                {(channel.commands ?? []).length
                  ? ` · ${(channel.commands ?? []).map((command) => `/${command}`).join(" ")}`
                  : ""}
              </span>
            }
          />
          {channel.kind === "telegram" ? (
            <DetailRow
              label="Webhook"
              className={DETAIL_INSET}
              hint={
                webhook || warning || checkError ? (
                  <span className="flex flex-col gap-0.5">
                    {webhook ? (
                      <span
                        className={cn(
                          "type-meta",
                          webhook.urlMatches || webhook.reasserted
                            ? "text-aomi-muted"
                            : "text-aomi-danger",
                        )}
                        data-testid="channel-webhook-status"
                      >
                        {webhook.urlMatches
                          ? "Webhook OK"
                          : webhook.reasserted
                            ? "Webhook was not pointed at Aomi; re-pointed now"
                            : `Webhook is not pointed at Aomi and could not be re-pointed: ${webhook.warning ?? "unknown error"}`}
                        {` · ${webhook.pendingUpdateCount} pending update${webhook.pendingUpdateCount === 1 ? "" : "s"}`}
                        {webhook.lastErrorMessage
                          ? ` · last Telegram error: ${webhook.lastErrorMessage}`
                          : ""}
                      </span>
                    ) : warning ? (
                      <span className="text-aomi-warning type-meta">
                        Saved, but the webhook was not re-asserted: {warning}
                      </span>
                    ) : null}
                    {checkError ? (
                      <span className="text-aomi-danger type-meta">{checkError}</span>
                    ) : null}
                  </span>
                ) : (
                  "Where Telegram sends this bot's messages"
                )
              }
            >
              <button
                type="button"
                disabled={checking || removing}
                onClick={() => {
                  setChecking(true);
                  setCheckError(null);
                  fetch(API_PATHS.build.operate.channelWebhook(channel.id), {
                    method: "POST",
                  })
                    .then(async (res) => {
                      const json = await readJsonResponse<{
                        webhook?: WebhookCheck;
                      }>(res, "Failed to check webhook");
                      if (!json.webhook) {
                        throw new Error("Failed to check webhook");
                      }
                      setWebhook(json.webhook);
                      onWebhookChecked();
                    })
                    .catch((err: unknown) => {
                      setCheckError(
                        err instanceof Error
                          ? err.message
                          : "Failed to check webhook",
                      );
                    })
                    .finally(() => setChecking(false));
                }}
                className={aomiButton({ size: "sm" })}
              >
                {checking ? "Checking..." : "Check webhook"}
              </button>
            </DetailRow>
          ) : null}
        </div>
      )}
    </div>
  );
}

// ── add flow ────────────────────────────────────────────────────────────────

function AddChannelCard({
  options,
  onCancel,
  onRegister,
}: {
  options: AgentOption[];
  onCancel: () => void;
  onRegister: (input: {
    label: string;
    token: string;
    threadMode: string;
    agentId: number;
    commandConfig: ReturnType<typeof commandPatch>;
  }) => Promise<void>;
}) {
  const [label, setLabel] = useState("");
  const [token, setToken] = useState("");
  const [threadMode, setThreadMode] = useState("single");
  const [agentId, setAgentId] = useState<number | null>(null);
  const [commandDraft, setCommandDraft] = useState<CommandDraft>(commandSeed());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canRegister =
    !busy &&
    token.trim().length > 0 &&
    options.some(option => option.agentId === agentId && !option.blocked) &&
    (commandList(commandDraft.commands).length === 0 ||
      commandDraft.commandEndpoint.trim().length > 0);

  return (
    <div className="border-aomi-muted-soft bg-aomi-raised rounded-card border">
      <div className="border-aomi-border border-b p-5">
        <h2 className="text-aomi-fg type-section">
          Add a Telegram bot
        </h2>
        <p className="text-aomi-muted mt-1 type-meta">
          Paste the token from BotFather and pick the agent this bot serves.
        </p>
      </div>
      <div className="space-y-5 p-5">
        <div className="grid gap-5 md:grid-cols-2">
          <label className="block space-y-2 type-meta">
            <span className="text-aomi-muted block type-meta">Bot token</span>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste BotFather token"
              disabled={busy}
              className="border-aomi-border bg-aomi-raised text-aomi-fg h-9 w-full rounded-control border px-3 type-meta"
            />
          </label>
          <label className="block space-y-2 type-meta">
            <span className="text-aomi-muted block type-meta">Label (optional)</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Trading assistant"
              disabled={busy}
              className="border-aomi-border bg-aomi-raised text-aomi-fg h-9 w-full rounded-control border px-3 type-meta"
            />
          </label>
        </div>
        <ChannelCommandFields
          draft={commandDraft}
          onChange={setCommandDraft}
          disabled={busy}
        />
        <div className="space-y-3">
          <div className="flex justify-end">
            <ThreadModeControl
              value={threadMode}
              onChange={setThreadMode}
              disabled={busy}
            />
          </div>
          <AgentTable
            options={options}
            agentId={agentId}
            onChange={setAgentId}
            disabled={busy}
          />
        </div>

        <div className="flex items-center justify-end gap-3">
          {error ? <span className="text-aomi-danger type-meta">{error}</span> : null}
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={aomiButton({ size: "sm" })}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canRegister}
            onClick={() => {
              if (agentId === null) return;
              setBusy(true);
              setError(null);
              onRegister({
                label: label.trim(),
                token,
                threadMode,
                agentId,
                // Against an empty seed: only filled fields are sent.
                commandConfig: commandPatch(commandDraft, commandSeed()),
              })
                .catch((err: unknown) => {
                  setError(
                    err instanceof Error
                      ? err.message
                      : "Failed to register channel",
                  );
                })
                .finally(() => setBusy(false));
            }}
            className={aomiButton({ variant: "primary" })}
          >
            {busy ? "Registering..." : "Register channel"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── view ────────────────────────────────────────────────────────────────────

export function ChannelsView() {
  const { account } = useGitHubSession();
  const queryClient = useQueryClient();
  const accountKey = githubAccountKey(account.githubLogin);
  const queryKey = buildQueryKeys.channels(accountKey ?? "unavailable");
  const channelsQuery = useQuery({
    queryKey,
    queryFn: () => operateFetch<ChannelsPayload>("channels"),
    enabled: account.signedIn && accountKey !== null,
    staleTime: buildQueryStaleTime.operate,
  });
  const payload = channelsQuery.data ?? null;
  const loading = channelsQuery.isPending;
  const queryError =
    channelsQuery.error && !channelsQuery.data
      ? channelsQuery.error instanceof Error
        ? channelsQuery.error.message
        : String(channelsQuery.error)
      : null;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  // Webhook warnings from the last save, per channel: the card that saved is
  // remounted on its new configuration version, so the note lives here.
  const [webhookWarnings, setWebhookWarnings] = useState<
    Record<string, string>
  >({});

  const agents = useMemo(() => payload?.agents ?? [], [payload?.agents]);
  const channels = useMemo(() => payload?.channels ?? [], [payload?.channels]);

  const publisher = usePublisher();
  const options = useMemo<AgentOption[]>(() => agents.map(agent => {
    const row = publisher.data?.agents.find(item => item.id === agent.slug);
    const state = row && agentRowStatus(row, undefined);
    return {
      agentId: agent.id,
      name: agent.label,
      slug: agent.slug,
      needsPublisher: agent.ready === undefined,
      blocked: agent.ready !== undefined ? (agent.ready ? null :
        agent.status === "needs_rebuild" ? "Needs a rebuild" : agent.status === "active" ? "Promote a release" : "Agent unavailable") :
        publisher.isPending ? "Checking readiness…" :
        !state || publisher.isError ? "Readiness unavailable" :
        state.tone === "success" ? null : state.label,
    };
  }), [agents, publisher.data, publisher.isPending, publisher.isError]);

  const handleRegister = useCallback(
    async (input: {
      label: string;
      token: string;
      threadMode: string;
      agentId: number;
      commandConfig: ReturnType<typeof commandPatch>;
    }) => {
      const res = await fetch(channelsUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credential: input.token.trim(),
          label: input.label || undefined,
          threadMode: input.threadMode,
          agentId: input.agentId,
          ...input.commandConfig,
        }),
      });
      const json = await readJsonResponse<{ channel?: Channel }>(
        res,
        "Failed to register channel",
      );
      if (!json.channel) throw new Error("Failed to register channel");
      const created = json.channel;
      queryClient.setQueryData<ChannelsPayload>(queryKey, (current) => ({
        agents: current?.agents ?? agents,
        channels: [created, ...(current?.channels ?? [])],
      }));
      setAdding(false);
    },
    [queryClient, queryKey, agents],
  );

  const handleSaveAgent = useCallback(
    async (
      channel: Channel,
      agentId: number,
      threadMode: string,
      commandConfig: ReturnType<typeof commandPatch>,
    ) => {
      const res = await fetch(channelsUrl(), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channelId: channel.id,
          agentId,
          threadMode,
          ...commandConfig,
        }),
      });
      const json = await readJsonResponse<{
        channel?: Channel;
        webhookWarning?: string;
      }>(res, "Failed to save agent");
      if (!json.channel) throw new Error("Failed to save agent");
      const updated = json.channel;
      const webhookWarning = json.webhookWarning;
      setWebhookWarnings((current) => {
        const { [updated.id]: _cleared, ...rest } = current;
        return webhookWarning
          ? { ...rest, [updated.id]: webhookWarning }
          : rest;
      });
      queryClient.setQueryData<ChannelsPayload>(queryKey, (current) => ({
        agents: current?.agents ?? agents,
        channels: (current?.channels ?? []).map((b) =>
          b.id === updated.id ? updated : b,
        ),
      }));
      setEditingId(null);
    },
    [queryClient, queryKey, agents],
  );

  const handleRemove = useCallback(
    async (channel: Channel) => {
      setRemovingId(channel.id);
      setRemoveError(null);
      try {
        const res = await fetch(channelsUrl({ channelId: channel.id }), {
          method: "DELETE",
        });
        await readJsonResponse(res, "Failed to remove channel");
        queryClient.setQueryData<ChannelsPayload>(queryKey, (current) =>
          current
            ? {
                ...current,
                channels: (current.channels ?? []).filter(
                  (b) => b.id !== channel.id,
                ),
              }
            : current,
        );
        if (editingId === channel.id) setEditingId(null);
      } catch (err) {
        setRemoveError(
          err instanceof Error ? err.message : "Failed to remove channel",
        );
      } finally {
        setRemovingId(null);
      }
    },
    [editingId, queryClient, queryKey],
  );

  if (account.loading) {
    return <LoadingPanel label="Checking GitHub session..." />;
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <ProviderRail
        channelCount={channels.length}
        addOpen={adding}
        onAdd={() => setAdding(true)}
      />

      <TelegramHowItWorks />

      {removeError ? (
        <div className="border-aomi-danger-line bg-aomi-danger-tint text-aomi-danger rounded-card border px-3 py-2 type-row font-normal">
          {removeError}
        </div>
      ) : null}

      {adding ? (
        <AddChannelCard
          options={options}
          onCancel={() => setAdding(false)}
          onRegister={handleRegister}
        />
      ) : null}

      {loading ? (
        <div className="border-aomi-border bg-aomi-raised text-aomi-muted rounded-card border px-4 py-14 text-center type-row font-normal">
          Loading channels...
        </div>
      ) : queryError ? (
        <div className="border-aomi-danger-line bg-aomi-danger-tint text-aomi-danger rounded-card border px-4 py-3 type-row font-normal">
          {queryError}
        </div>
      ) : (
        <section className="flex flex-col gap-2">
          <SectionHeader
            as="h2"
            size="page"
            title="Your bots"
            count={channels.length || undefined}
          />
          <ListGroup>
            <ListPanel
              items={channels}
              itemKey={(channel) =>
                // Keyed on the configuration version so a channel refreshed
                // from the server (another admin's save, or our own) remounts
                // the card with fresh seeds. Drafts are only ever compared
                // against the seed they were taken from, so a stale draft can
                // never restore an older config during an unrelated save.
                `${channel.id}:${channel.configurationVersion ?? 0}`
              }
              noun="bot"
              label="Telegram bots"
              height="page"
              searchText={(channel) => [
                channel.label,
                channel.platformUsername,
                channel.externalBotId,
                channel.agent.displayName,
              ]}
              searchFrom={9}
              empty={
                adding ? (
                  <div className="type-control text-aomi-muted px-4 py-3">
                    No bots yet
                  </div>
                ) : (
                  <EmptyState
                    icon={<ChatCircleIcon />}
                    title="No Telegram bots yet"
                    description="Add one to start receiving messages."
                  />
                )
              }
              renderItem={(channel) => (
                <ChannelCard
                  channel={channel}
                  options={options}
                  editing={editingId === channel.id}
                  onBeginEdit={() => setEditingId(channel.id)}
                  onCancel={() => setEditingId(null)}
                  onSave={(agentId, threadMode, commandConfig) =>
                    handleSaveAgent(channel, agentId, threadMode, commandConfig)
                  }
                  onRemove={() => void handleRemove(channel)}
                  removing={removingId === channel.id}
                  warning={webhookWarnings[channel.id] ?? null}
                  onWebhookChecked={() =>
                    setWebhookWarnings(
                      ({ [channel.id]: _checked, ...rest }) => rest,
                    )
                  }
                />
              )}
            />
          </ListGroup>
        </section>
      )}
    </div>
  );
}
