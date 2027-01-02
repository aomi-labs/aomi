"use client";

import { useEffect, useState } from "react";
import {
  AomiApiError,
  type AomiNotificationChannel,
  type AomiAccountConnection,
  type AomiAlertLevel,
  type AomiAlerts,
} from "@aomi-labs/client";
import { useAomiDisplayCache, useDisplayQuery } from "@aomi-labs/react";
import { aomiButton } from "@/ui/aomi/button";
import { useShellTransport } from "@/account/transport";
import { useApprovalAuthority } from "@/commit/approval-authority";

const parameters = ["notifications"] as const;

function refreshChannels(cache: ReturnType<typeof useAomiDisplayCache>) {
  return cache?.client.invalidateQueries({
    queryKey: cache.key("connections", parameters),
  });
}

function useNotificationAccess() {
  const { aomi, embedded } = useShellTransport();
  return { aomi, enabled: useApprovalAuthority() && !embedded };
}

export function telegramUrl(username: string | null | undefined) {
  return username && /^[a-z][a-z0-9_]{4,31}$/i.test(username)
    ? `https://t.me/${username}`
    : undefined;
}

/** Schedule review needs destinations, not the entire workflow list. */
export function useNotificationChannels() {
  const { aomi, enabled } = useNotificationAccess();
  const query = useDisplayQuery({
    resource: "connections",
    parameters,
    enabled,
    staleTime: 0,
    fetcher: (signal) => aomi.account.notifications.get({ signal }),
  });
  const overrides = new Map(
    query.data?.subscriptions.map((s) => [
      s.connection_key + "/" + s.workflow_id,
      s.level,
    ]),
  );
  const level = (channel: AomiNotificationChannel, workflowId: string) =>
    overrides.get(channel.connection_key + "/" + workflowId) ??
    (channel.official ? channel.default_level : "off");
  const legacy =
    query.error instanceof AomiApiError && query.error.status === 404;
  return { aomi, enabled, query, level, legacy };
}

/**
 * The account's Telegram alerts, sent by Aomi's own bot. `alerts` is undefined
 * where there is nothing to offer: no official bot, a server without alerts,
 * or a widget on someone else's site.
 */
export function useAlerts(bots?: AomiAccountConnection[]) {
  const { aomi, enabled: own } = useNotificationAccess();
  const cache = useAomiDisplayCache();
  // Telegram is in another tab, so what happened there has to be asked for.
  const [away, setAway] = useState(false);
  const { data, refetch } = useDisplayQuery({
    resource: "connections",
    parameters: ["alerts"],
    fetcher: (signal) => aomi.account.alerts.get({ signal }),
    enabled: own,
  });
  const connected = data?.connected && data.reachable;
  useEffect(() => {
    if (!own || !away) return;
    if (connected) {
      void refreshChannels(cache);
      return;
    }
    const timer = setInterval(() => {
      if (!document.hidden) void refetch();
    }, 3_000);
    return () => clearInterval(timer);
  }, [connected, refetch, own, away, cache]);
  const [save, setSave] = useState<"idle" | "saving" | "failed">("idle");
  const url = telegramUrl(data?.bot_username);
  const alerts = own && data?.available ? data : undefined;
  // Navigation only. Telegram Start and account confirmation establish access.
  const enabled = alerts?.connected && alerts.level !== "off";
  const lost = enabled && !alerts.reachable;
  const link =
    alerts && (!alerts.connected || lost) && url
      ? {
          href: `${url}?start=alerts`,
          target: "_blank",
          rel: "noopener noreferrer",
          onClick: () => setAway(true),
        }
      : undefined;
  const start = alerts && !alerts.connected && link;
  const connect = bots && start && (
    <a {...start} className={aomiButton({ size: "sm" })}>
      Connect
    </a>
  );
  return {
    alerts,
    official: bots?.find((bot) => bot.key === alerts?.connection_key),
    link,
    connect,
    preview: start && alerts ? approvesWhere(alerts) : undefined,
    lost,
    active: enabled && alerts.reachable,
    busy: save === "saving",
    error: save === "failed" && "Couldn’t save that. Try again.",
    async setLevel(level: AomiAlertLevel) {
      if (save === "saving") return;
      setSave("saving");
      try {
        await aomi.account.alerts.setLevel(level);
        await Promise.all([refetch(), refreshChannels(cache)]);
        setSave("idle");
      } catch {
        setSave("failed");
      }
    },
  };
}

/** Show the defaults before the official bot opens the wallet review. */
function approvesWhere({ wallets }: AomiAlerts) {
  if (!wallets.length) return;
  const there = wallets.filter((w) => w.approve_in === "telegram");
  if (!there.length) return "You approve all wallets in Aomi.";
  const names =
    there.length > 2
      ? `${there.length} wallets`
      : there.map((w) => w.name).join(" and ");
  const rest =
    there.length < wallets.length ? " and other wallets in Aomi" : "";
  return `You approve ${names} in Telegram${rest}.`;
}
