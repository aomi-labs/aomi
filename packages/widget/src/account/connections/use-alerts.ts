"use client";

import { useEffect, useState } from "react";
import type { AomiAlertLevel, AomiAlerts } from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { alertsQuery } from "@/account/account-queries";
import { useShellTransport } from "@/account/transport";
import { useApprovalAuthority } from "@/commit/approval-authority";

/**
 * The account's Telegram alerts, sent by Aomi's own bot. `alerts` is undefined
 * where there is nothing to offer: no official bot, a server without alerts,
 * or a widget on someone else's site.
 */
export function useAlerts() {
  const { aomi, embedded } = useShellTransport();
  const own = useApprovalAuthority() && !embedded;
  // Telegram is in another tab, so what happened there has to be asked for.
  const [away, setAway] = useState(false);
  const { data, refetch } = useDisplayQuery({
    ...alertsQuery(aomi),
    enabled: own,
  });
  const waiting = own && away && !(data?.connected && data.reachable);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refetch();
    }, 3_000);
    return () => clearInterval(timer);
  }, [waiting, refetch]);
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
        await refetch();
        setSave("idle");
      } catch {
        setSave("failed");
      }
    },
  };
}

/** What connecting lets the person approve in Telegram, said before they do:
 * with Telegram already linked, Start turns it on with no further page. */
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
