"use client";

import { useContext, useEffect, useState } from "react";
import type { AomiWalletRules } from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { connectionsQuery } from "@/account/account-queries";
import {
  requestSettingsOpen,
  SettingsNavContext,
  type SettingsTab,
} from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { ArrowRightIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup } from "@/ui/aomi/list-group";
import { tabRules } from "./rules-model";

/**
 * An agent wallet's Manage sheet: connection and rule counts linking to
 * their Settings tabs, and any rule change waiting for approval.
 */
export function WalletRulesSummary({
  wallet,
  filed,
  onClose,
}: {
  wallet: { id: string };
  /** Rules another control just changed (an ask mode made Instant). */
  filed?: AomiWalletRules | null;
  onClose: () => void;
}) {
  const aomi = useShellAomi();
  const goTo = useContext(SettingsNavContext);
  const connections = useDisplayQuery(connectionsQuery(aomi));
  const [read, setRead] = useState<AomiWalletRules | null>(null);
  useEffect(() => {
    let live = true;
    aomi.account.rules.get(wallet.id).then(
      (next) => live && setRead(next),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [aomi, wallet.id]);
  const rules = filed ?? read;
  const open = (tab: SettingsTab) => {
    onClose();
    if (goTo) goTo(tab);
    else requestSettingsOpen(tab);
  };
  const row = (
    title: string,
    count: number | null,
    detail: string,
    tab: SettingsTab,
  ) => (
    <div className="flex flex-col gap-1 px-3.5 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="type-control flex items-baseline gap-2">
          {title}
          <span className="type-meta text-aomi-muted tabular-nums">
            {count}
          </span>
        </p>
        <button
          type="button"
          onClick={() => open(tab)}
          className="type-meta text-aomi-fg inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
        >
          Manage in {title}
          <ArrowRightIcon className="size-3" />
        </button>
      </div>
      <p className="type-meta text-aomi-muted">{detail}</p>
    </div>
  );
  return (
    <section aria-label="Connections and rules" className="flex flex-col gap-2">
      {rules?.pending ? (
        <div
          role="status"
          data-pending-change={rules.pending.id}
          className="rounded-card border-aomi-border bg-aomi-raised flex flex-wrap items-center justify-between gap-2 border p-3"
        >
          <p className="type-control min-w-0 flex-1">
            A rule change is waiting for approval.
          </p>
          <AomiButton variant="primary" size="sm" onClick={() => open("rules")}>
            Review in Rules
          </AomiButton>
        </div>
      ) : null}
      <ListGroup>
        {row(
          "Connections",
          // The portal is this website: it is not a connection to manage.
          (connections.data?.connections ?? []).filter(
            (connection) => connection.kind !== "portal",
          ).length,
          "Agent connections with access to this wallet: MCP, CLI, Telegram and web. It is always reachable from aomi.chat.",
          "connections",
        )}
        {row(
          "Rules",
          rules ? tabRules(rules.rules, "Active", null).length : null,
          "What the agent may spend, take out, borrow and send without asking you.",
          "rules",
        )}
      </ListGroup>
    </section>
  );
}
