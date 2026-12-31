"use client";

import type { AomiAlertLevel } from "@aomi-labs/client";
import { aomiButton } from "@/ui/aomi/button";
import { Fact } from "@/ui/aomi/fact";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { Menu } from "@/ui/aomi/menu";
import { Notice } from "@/ui/aomi/notice";
import { approvesWhere, useAlerts } from "./use-alerts";

const LEVELS: { id: AomiAlertLevel; label: string; detail: string }[] = [
  { id: "all", label: "All", detail: "Warnings, approvals and results" },
  {
    id: "approvals",
    label: "Approvals only",
    detail: "Also when watching breaks",
  },
  { id: "off", label: "Off", detail: "Alerts stay in Aomi" },
];

/** Telegram › Alerts: what the Aomi bot sends, for every workflow. */
export function AlertsRow({
  alerts,
  busy,
  error,
  setLevel,
  link,
  lost,
}: ReturnType<typeof useAlerts>) {
  if (!alerts || (!alerts.connected && !link)) return null;
  const approves = approvesWhere(alerts);
  return (
    <div className="flex flex-col gap-2">
      {error && <Notice>{error}</Notice>}
      <ListGroup>
        <ListRow
          title="Alerts"
          description={
            <span className="whitespace-normal">
              From all your workflows, sent by the Aomi bot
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
              <a {...link} className={aomiButton({ size: "sm" })}>
                Connect
              </a>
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
      {approves && <p className="type-meta text-aomi-muted">{approves}</p>}
    </div>
  );
}

/** Review schedule's line for where its alerts go. */
export function TellsYou() {
  const { alerts, link, active } = useAlerts();
  if (!alerts) return null;
  const approves = approvesWhere(alerts);
  return (
    <Fact label="Tells you">
      {active ? (
        "Telegram"
      ) : link ? (
        <span>
          In Aomi ·{" "}
          <a
            {...link}
            className="focus-visible:ring-aomi-ring rounded-control font-medium underline underline-offset-4 outline-none focus-visible:ring-2"
          >
            {alerts.connected ? "Reconnect Telegram" : "Add Telegram"}
          </a>
          {approves && (
            <span className="type-meta text-aomi-muted block">{approves}</span>
          )}
        </span>
      ) : (
        "In Aomi"
      )}
    </Fact>
  );
}
