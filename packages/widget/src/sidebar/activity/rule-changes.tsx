"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AomiRuleChange } from "@aomi-labs/client";
import { useShellAomi } from "@/account/transport";
import { RuleChangeCard } from "@/account/rules/rule-change-card";

/** The owner can also answer in the CLI, in Telegram or in another tab. */
const REFRESH = 10_000;

/** The changes in `ids` still waiting for the owner; replaced, decided or
 * unreadable ones drop out. One that is shown stays when a later read fails. */
export function useRuleChanges(ids: readonly string[]) {
  const aomi = useShellAomi();
  const [changes, setChanges] = useState<AomiRuleChange[]>([]);
  const [reloads, setReloads] = useState(0);
  const shown = useRef(changes);
  shown.current = changes;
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
        .map((id) =>
          aomi.account.rules
            .getChange(id)
            .catch(() => shown.current.find((change) => change.id === id)),
        ),
    ).then((read) => {
      if (live)
        setChanges(
          read.filter(
            (change): change is AomiRuleChange => change?.state === "waiting",
          ),
        );
    });
    return () => {
      live = false;
    };
  }, [aomi, key, reloads]);
  const reload = useCallback(() => setReloads((count) => count + 1), []);
  const waiting = changes.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) reload();
    }, REFRESH);
    return () => window.clearInterval(timer);
  }, [waiting, reload]);
  return {
    changes,
    reload,
    drop: useCallback(
      (id: string) =>
        setChanges((held) => held.filter((change) => change.id !== id)),
      [],
    ),
  };
}

/** One waiting rule change in the To sign group. */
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
      className="mt-3 first:mt-0"
      onDecided={() => onDecided(change.id)}
      onStale={onStale}
    />
  );
}
