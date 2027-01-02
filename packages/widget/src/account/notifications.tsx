"use client";

import { useContext, useState, type ReactNode } from "react";
import {
  AomiApiError,
  type AomiNotificationChannel,
  type AomiSubscription,
  type Workflow,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { BellIcon, FlowArrowIcon } from "@/icons/ui-icons";
import { plural } from "@/lib/format";
import { ActionRow } from "@/ui/aomi/action-row";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup } from "@/ui/aomi/list-group";
import { LoadingRows } from "@/ui/aomi/loading-pane";
import { Notice } from "@/ui/aomi/notice";
import { Segmented } from "@/ui/aomi/segmented";
import { StatusPill } from "@/ui/aomi/status-pill";
import { ExpandableRow } from "./account-management/expandable-row";
import { connectionsQuery } from "./account-queries";
import { ConnectionMark } from "./connections/connection-mark";
import { SettingsNavContext } from "./settings-events";
import { useShellTransport } from "./transport";

const views = [
  { value: "workflow", label: "By workflow" },
  { value: "channel", label: "By channel" },
] as const;
const levels = [
  { value: "all", label: "All" },
  { value: "approvals", label: "Action needed" },
  { value: "off", label: "Off" },
] as const;

function useNotifications() {
  const { aomi, embedded } = useShellTransport();
  const enabled = useApprovalAuthority() && !embedded;
  const query = useDisplayQuery({
    resource: "connections",
    parameters: ["notifications"],
    enabled,
    staleTime: 0,
    fetcher: (signal) => aomi.account.notifications.get({ signal }),
  });
  const workflows = useDisplayQuery({
    resource: "scheduled",
    parameters: ["notification-workflows"],
    enabled,
    staleTime: 0,
    fetcher: async (signal) =>
      (await aomi.workflows.list({ signal })).workflows.map(({ id, name }) => ({
        id,
        name,
      })),
  });
  const overrides = new Map(
    query.data?.subscriptions.map((s) => [
      s.connection_key + "/" + s.workflow_id,
      s.level,
    ]),
  );
  const level = (channel: AomiNotificationChannel, w: Pick<Workflow, "id">) =>
    overrides.get(channel.connection_key + "/" + w.id) ??
    (channel.official ? channel.default_level : "off");
  return { enabled, query, workflows, level, aomi };
}

export function NotificationLink({
  channel,
  onOpen,
  legacy,
}: {
  channel: string;
  onOpen: () => void;
  legacy: ReactNode;
}) {
  const { enabled, query, workflows, level } = useNotifications();
  if (!enabled) return null;
  if (query.error instanceof AomiApiError && query.error.status === 404)
    return legacy;
  const data = query.data;
  const match = data?.channels.find((c) => c.connection_key === channel);
  if (data && !match) return legacy;
  const count =
    match && workflows.data?.filter((w) => level(match, w) !== "off").length;
  return (
    <ListGroup>
      <ActionRow
        icon={BellIcon}
        label="Notifications"
        value={count !== undefined && plural(count, "workflow")}
        step
        onClick={onOpen}
      />
    </ListGroup>
  );
}

export function Notifications({ focus }: { focus?: string }) {
  const { enabled, query, aomi, workflows: list, level } = useNotifications();
  const go = useContext(SettingsNavContext);
  const connections = useDisplayQuery({ ...connectionsQuery(aomi), enabled });
  const [view, setView] = useState<"workflow" | "channel">(
    focus ? "channel" : "workflow",
  );
  const [saving, setSaving] = useState<string[]>([]);
  const [error, setError] = useState("");
  const data = query.data;
  if (!enabled) return <Notice>Open Aomi to manage notifications.</Notice>;
  if (query.error instanceof AomiApiError && query.error.status === 404)
    return (
      <Notice>
        Workflow notifications aren’t available here.{" "}
        {go && (
          <button onClick={() => go("connections")}>Open Connections</button>
        )}
      </Notice>
    );
  if (query.error || list.error || !data || !list.data)
    return query.isPending || list.isPending ? (
      <LoadingRows rows={3} label="Loading notifications" />
    ) : (
      <Notice>
        Couldn’t load notifications.{" "}
        <button
          onClick={() => {
            void query.refetch();
            void list.refetch();
          }}
        >
          Try again
        </button>
      </Notice>
    );
  const workflows = list.data;
  const channels = [...data.channels].sort(
    (a, b) => Number(b.official) - Number(a.official),
  );
  const user = connections.data?.connections.find(
    (c) => c.kind === "telegram" && c.telegram?.user,
  )?.telegram?.user;
  const group = ["Telegram", user].filter(Boolean).join(" · ");
  const byChannel = view === "channel";
  const name = (c: AomiNotificationChannel) =>
    c.label || (c.official ? "Aomi" : c.bot_username);
  const title = (c: AomiNotificationChannel) => (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate">{name(c)}</span>
      {c.official && <StatusPill tone="accent">Official</StatusPill>}
    </span>
  );
  const detail = (c: AomiNotificationChannel) =>
    `@${c.bot_username}${c.reachable ? "" : " · Unreachable"}`;
  const reconnect = (c: AomiNotificationChannel) =>
    !c.reachable &&
    /^[a-z][a-z0-9_]{4,31}$/i.test(c.bot_username) && (
      <a
        href={`https://t.me/${c.bot_username}`}
        target="_blank"
        rel="noopener noreferrer"
        className="type-meta text-aomi-muted underline"
      >
        Open Telegram and send /start
      </a>
    );
  async function save(id: string, cell: AomiSubscription) {
    setSaving((s) => [...s, id]);
    setError("");
    try {
      await aomi.account.notifications.setLevel(cell);
    } catch (e) {
      const stale = e instanceof AomiApiError && e.status === 409;
      if (stale) void list.refetch();
      setError(
        stale
          ? "That workflow or channel changed. Review the refreshed list."
          : "Couldn’t save that setting. Check the current level and try again.",
      );
    } finally {
      // Concurrent PATCH responses are snapshots. Re-read after each completion
      // so an older response cannot replace another cell's newer choice.
      await query.refetch();
      setSaving((s) => s.filter((k) => k !== id));
    }
  }
  function cell(w: Pick<Workflow, "id" | "name">, c: AomiNotificationChannel) {
    const id = c.connection_key + "/" + w.id;
    return (
      <div
        key={id}
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
      >
        <div className="min-w-0 flex-auto basis-36">
          <div className="type-row break-words">
            {byChannel ? w.name : title(c)}
          </div>
          {!byChannel && (
            <div className="type-meta text-aomi-muted break-words">
              {detail(c)} {reconnect(c)}
            </div>
          )}
        </div>
        <Segmented
          size="sm"
          className="max-w-full [&_button]:px-2"
          label={w.name + " · @" + c.bot_username}
          value={level(c, w)}
          options={levels.map((option) => ({
            ...option,
            disabled:
              !c.reachable &&
              option.value !== "off" &&
              option.value !== level(c, w),
          }))}
          disabled={saving.includes(id)}
          onChange={(value) =>
            void save(id, {
              workflow_id: w.id,
              connection_key: c.connection_key,
              level: value,
            })
          }
        />
      </div>
    );
  }
  return (
    <section className="aomi-section-body">
      <Segmented
        label="Notification view"
        value={view}
        options={views}
        onChange={setView}
        fullWidth
      />
      <p className="type-meta text-aomi-muted">
        Action needed covers approval requests and interrupted monitoring. All
        adds results and recovery. Off keeps in-app messages and wallet
        approvals unchanged.
      </p>
      {channels.some((c) => !c.official) && (
        <p className="type-meta text-aomi-muted">
          Third-party bots only send a reminder to open Aomi. They get no
          workflow details or new approval rights.
        </p>
      )}
      {error && <Notice>{error}</Notice>}
      {!channels.length ? (
        <div>
          No Telegram channels connected.{" "}
          {go && (
            <AomiButton size="sm" onClick={() => go("connections")}>
              Connections
            </AomiButton>
          )}
        </div>
      ) : !workflows.length ? (
        <p>Save a workflow to choose where its notifications go.</p>
      ) : byChannel ? (
        <>
          <h3 className="type-meta text-aomi-muted">{group}</h3>
          {channels.map((c) => (
            <ListGroup key={c.connection_key}>
              <ExpandableRow
                label={name(c)}
                title={title(c)}
                leading={<ConnectionMark kind="telegram" name={name(c)} />}
                description={
                  detail(c) +
                  " · " +
                  plural(
                    workflows.filter((w) => level(c, w) !== "off").length,
                    "workflow",
                  )
                }
                defaultOpen={c.connection_key === focus}
              >
                {!c.reachable && (
                  <div className="px-4 py-2">{reconnect(c)}</div>
                )}
                {workflows.map((w) => cell(w, c))}
              </ExpandableRow>
            </ListGroup>
          ))}
        </>
      ) : (
        workflows.map((w) => {
          const selected = channels.filter((c) => level(c, w) !== "off");
          return (
            <ListGroup key={w.id}>
              <ExpandableRow
                label={w.name}
                title={w.name}
                leading={<FlowArrowIcon className="size-5" />}
                description={
                  selected.length
                    ? selected.map(name).join(", ")
                    : "In Aomi only"
                }
                defaultOpen={false}
              >
                <h3 className="type-meta text-aomi-muted px-4 py-2">{group}</h3>
                {channels.map((c) => cell(w, c))}
              </ExpandableRow>
            </ListGroup>
          );
        })
      )}
    </section>
  );
}
