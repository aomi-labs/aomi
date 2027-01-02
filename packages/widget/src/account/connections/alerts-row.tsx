"use client";

import type { AomiAccountConnection, AomiAlertLevel } from "@aomi-labs/client";
import { aomiButton } from "@/ui/aomi/button";
import { Fact } from "@/ui/aomi/fact";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { Menu } from "@/ui/aomi/menu";
import { Notice } from "@/ui/aomi/notice";
import { useAlerts, useNotificationChannels } from "./use-alerts";

const LEVELS: { id: AomiAlertLevel; label: string; detail: string }[] = [
  { id: "all", label: "All", detail: "Warnings, approvals and results" },
  {
    id: "approvals",
    label: "Approvals only",
    detail: "Also when watching breaks",
  },
  { id: "off", label: "Off", detail: "Stop default bot alerts" },
];

export function useOfficialBot(bots: AomiAccountConnection[]) {
  const { alerts, link, preview, lost, busy, error, setLevel } = useAlerts();
  const official = bots.find((bot) => bot.key === alerts?.connection_key);
  const connect = !alerts?.connected && link && (
    <a {...link} className={aomiButton({ size: "sm" })}>
      Connect
    </a>
  );
  const defaults = alerts && (alerts.connected || connect) && (
    <div className="flex flex-col gap-2">
      {error && <Notice>{error}</Notice>}
      <ListGroup>
        <ListRow
          title="Official bot default"
          description={
            <span className="whitespace-normal">
              Applies unless a workflow has its own setting. Turning this on can
              move wallet approvals to Telegram. Off keeps explicit wallet
              choices.
            </span>
          }
          trailing={
            alerts.connected ? (
              <Menu
                label="Alerts"
                align="end"
                className="h-7"
                disabled={busy}
                value={alerts.level}
                options={LEVELS}
                onChange={(level) => void setLevel(level as AomiAlertLevel)}
              />
            ) : (
              connect
            )
          }
        />
        {lost && link && (
          <ListRow
            title="Can’t reach you"
            description="Press Start in the Aomi bot"
            trailing={
              <a {...link} className={aomiButton({ size: "sm" })}>
                Open Telegram
              </a>
            }
          />
        )}
      </ListGroup>
      {preview && <p className="type-meta text-aomi-muted">{preview}</p>}
    </div>
  );
  return { alerts, official, connect, lost, preview, defaults };
}

/** Review schedule's line for where its alerts go. */
export function TellsYou({ workflowId }: { workflowId: string }) {
  const { alerts, link, active, preview } = useAlerts();
  const { query, enabled, legacy, level } = useNotificationChannels();
  if (!enabled || (query.isPending && !link) || (legacy && !alerts))
    return null;
  const destinations = legacy
    ? active
      ? "Telegram"
      : "In Aomi"
    : query.isError
      ? "In Aomi · Telegram status unavailable"
      : query.data?.channels
          .filter((c) => c.reachable && level(c, workflowId) !== "off")
          .map((c) => "@" + c.bot_username)
          .join(", ") || "In Aomi";
  return (
    <Fact label="Tells you">
      {destinations}
      {link && alerts && (
        <span>
          {" · "}
          <a
            {...link}
            className="focus-visible:ring-aomi-ring rounded-control font-medium underline underline-offset-4 outline-none focus-visible:ring-2"
          >
            {alerts.connected ? "Reconnect Telegram" : "Add Telegram"}
          </a>
          {preview && (
            <span className="type-meta text-aomi-muted block">{preview}</span>
          )}
        </span>
      )}
    </Fact>
  );
}
