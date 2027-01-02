"use client";

import { useEffect, useState } from "react";
import {
  AomiApiError,
  type AomiNotificationChannel,
  type AomiAlertLevel,
  type AomiAlerts,
} from "@aomi-labs/client";
import { useAomiDisplayCache, useDisplayQuery } from "@aomi-labs/react";
import { alertsQuery } from "@/account/account-queries";
import { useShellTransport } from "@/account/transport";
import { useApprovalAuthority } from "@/commit/approval-authority";

const parameters = ["notifications"] as const;

/** Schedule review needs destinations, not the entire workflow list. */
export function useNotificationChannels() {
  const { aomi, embedded } = useShellTransport();
  const enabled = useApprovalAuthority() && !embedded;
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
export function useAlerts() {
  const { aomi, embedded } = useShellTransport();
  const cache = useAomiDisplayCache();
  const own = useApprovalAuthority() && !embedded;
  // Telegram is in another tab, so what happened there has to be asked for.
  const [away, setAway] = useState(false);
  const { data, refetch } = useDisplayQuery({
    ...alertsQuery(aomi),
    enabled: own,
  });
  const waiting = own && away && !(data?.connected && data.reachable);
  useEffect(() => {
    if (!waiting) {
      if (own && away && cache)
        void cache.client.invalidateQueries({
          queryKey: cache.key("connections", parameters),
        });
      return;
    }
    const timer = setInterval(() => {
      if (!document.hidden) void refetch();
    }, 3_000);
    return () => clearInterval(timer);
  }, [waiting, refetch, own, away, cache]);
  const [save, setSave] = useState<"idle" | "saving" | "failed">("idle");
  const username = data?.bot_username;
  const alerts = own && data?.available ? data : undefined;
  // Navigation only. Telegram Start and account confirmation establish access.
  const enabled = alerts?.connected && alerts.level !== "off";
  const lost = enabled && !alerts.reachable;
  const link =
    alerts &&
    (!alerts.connected || lost) &&
    username &&
    /^[a-z][a-z0-9_]{4,31}$/i.test(username)
      ? {
          href: `https://t.me/${username}?start=alerts`,
          target: "_blank",
          rel: "noopener noreferrer",
          onClick: () => setAway(true),
        }
      : undefined;
  return {
    alerts,
    link,
    preview:
      alerts && link && !alerts.connected ? approvesWhere(alerts) : undefined,
    lost,
    active: enabled && alerts.reachable,
    busy: save === "saving",
    error: save === "failed" && "Couldn’t save that. Try again.",
    async setLevel(level: AomiAlertLevel) {
      if (save === "saving") return;
      setSave("saving");
      try {
        await aomi.account.alerts.setLevel(level);
        await Promise.all([
          refetch(),
          cache?.client.invalidateQueries({
            queryKey: cache.key("connections", parameters),
          }),
        ]);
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
