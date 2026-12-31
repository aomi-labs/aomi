"use client";

import type { AomiAlertLevel } from "@aomi-labs/client";
import { AomiButton } from "@/ui/aomi/button";
import { Fact } from "@/ui/aomi/fact";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { Menu } from "@/ui/aomi/menu";
import { Notice } from "@/ui/aomi/notice";
import { alertsOn, approvesWhere, useAlerts } from "./use-alerts";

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
  connect,
}: ReturnType<typeof useAlerts>) {
  if (!alerts) return null;
  const approves = approvesWhere(alerts);
  const lost = alerts.connected && !alerts.reachable && alerts.level !== "off";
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
              <AomiButton size="sm" busy={busy} onClick={() => void connect()}>
                Connect
              </AomiButton>
            )
          }
        />
        {lost && (
          <ListRow
            title="Can’t reach you"
            description="Press Start in the Aomi bot"
            trailing={
              <AomiButton size="sm" busy={busy} onClick={() => void connect()}>
                Open Telegram
              </AomiButton>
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
  const { alerts, busy, error, connect } = useAlerts();
  if (!alerts) return null;
  const approves = approvesWhere(alerts);
  return (
    <Fact label="Tells you">
      {alertsOn(alerts) ? (
        "Telegram"
      ) : (
        <span>
          In Aomi
          {/* Off is a choice made in Settings. */}
          {!(alerts.connected && alerts.level === "off") && (
            <>
              {" · "}
              <button
                type="button"
                disabled={busy}
                onClick={() => void connect()}
                className="focus-visible:ring-aomi-ring rounded-control font-medium underline underline-offset-4 outline-none focus-visible:ring-2"
              >
                {error ? "Couldn’t open it. Try again" : "Add Telegram"}
              </button>
              {approves && (
                <span className="type-meta text-aomi-muted block">
                  {approves}
                </span>
              )}
            </>
          )}
        </span>
      )}
    </Fact>
  );
}
