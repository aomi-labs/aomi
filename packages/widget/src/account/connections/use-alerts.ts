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
  const waiting = away && !(data?.connected && data.reachable);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refetch();
    }, 3_000);
    return () => clearInterval(timer);
  }, [waiting, refetch]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async (step: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await step();
    } catch {
      setError("Couldn’t save that. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return {
    alerts: own && data?.available ? data : undefined,
    busy,
    error,
    setLevel: (level: AomiAlertLevel) =>
      run(async () => {
        await aomi.account.alerts.setLevel(level);
        await refetch();
      }),
    /** Opens the bot with Start. */
    connect: () => {
      // Opened by the click itself: a browser blocks a tab opened later.
      const tab = window.open("", "_blank");
      return run(async () => {
        try {
          const { url } = await aomi.account.alerts.connectTelegram();
          setAway(true);
          if (!tab) return window.location.assign(url);
          tab.opener = null;
          tab.location.href = url;
        } catch (error) {
          tab?.close();
          throw error;
        }
      });
    },
  };
}

/** Alerts reach the person on Telegram now. */
export const alertsOn = (
  alerts: ReturnType<typeof useAlerts>["alerts"],
): boolean => !!alerts?.connected && alerts.reachable && alerts.level !== "off";

/** What connecting lets the person approve in Telegram, said before they do:
 * with Telegram already linked, Start turns it on with no further page. */
export function approvesWhere({ connected, wallets }: AomiAlerts) {
  if (connected || !wallets.length) return;
  const there = wallets.filter((w) => w.approve_in === "telegram");
  if (!there.length) return "Your wallets ask in Aomi.";
  const names =
    there.length > 2
      ? `${there.length} wallets`
      : there.map((w) => w.name).join(" and ");
  const verb = there.length > 1 ? "ask" : "asks";
  const rest = there.length < wallets.length ? ", other wallets in Aomi" : "";
  return `${names} ${verb} in Telegram${rest}.`;
}
