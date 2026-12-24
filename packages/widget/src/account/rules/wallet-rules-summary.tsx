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
import { ListGroup } from "@/ui/aomi/list-group";
import { tabRules } from "./rules-model";

/**
 * An agent wallet's Manage sheet: connection and rule counts linking to
 * their Settings tabs.
 */
export function WalletRulesSummary({
  wallet,
  onClose,
}: {
  wallet: { id: string };
  onClose: () => void;
}) {
  const aomi = useShellAomi();
  const goTo = useContext(SettingsNavContext);
  const connections = useDisplayQuery(connectionsQuery(aomi));
  const [rules, setRules] = useState<AomiWalletRules | null>(null);
  useEffect(() => {
    let live = true;
    aomi.account.rules.get(wallet.id).then(
      (next) => live && setRules(next),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [aomi, wallet.id]);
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
