"use client";

import { useCallback, useEffect, useState } from "react";
import type { AomiRuleChange } from "@aomi-labs/client";
import { useShellAomi } from "@/account/transport";
import { RuleChangeCard } from "@/account/rules/rule-change-card";

/** The changes in `ids` still waiting for the owner; replaced, decided or unreadable ones drop out. */
export function useRuleChanges(ids: readonly string[]) {
  const aomi = useShellAomi();
  const [changes, setChanges] = useState<AomiRuleChange[]>([]);
  const [reloads, setReloads] = useState(0);
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    if (!key) {
      setChanges([]);
      return;
    }
    Promise.all(
      key
        .split(",")
        .map((id) => aomi.account.rules.getChange(id).catch(() => null)),
    ).then((read) => {
      if (live)
        setChanges(
          read.filter(
            (change): change is AomiRuleChange =>
              change?.state === "awaiting_admin",
          ),
        );
    });
    return () => {
      live = false;
    };
  }, [aomi, key, reloads]);
  return {
    changes,
    reload: useCallback(() => setReloads((count) => count + 1), []),
    drop: useCallback(
      (id: string) =>
        setChanges((held) => held.filter((change) => change.id !== id)),
      [],
    ),
  };
}

/** One waiting rule change in the To sign group: the same card as Settings › Rules. */
export function WaitingRuleChange({
  change,
  onDecided,
  onStale,
}: {
  change: AomiRuleChange;
  onDecided: (id: string) => void;
  onStale: () => void;
}) {
  const aomi = useShellAomi();
  return (
    <RuleChangeCard
      change={change}
      client={aomi}
      inChat
      className="mt-3 first:mt-0"
      onDecided={() => onDecided(change.id)}
      onStale={onStale}
    />
  );
}
