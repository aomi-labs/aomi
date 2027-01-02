"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AomiRuleChange } from "@aomi-labs/client";
import { useShellAomi } from "@/account/transport";
import {
  changeOutcome,
  RuleChangeCard,
} from "@/account/rules/rule-change-card";
import { useFrameNavigation } from "@/frame/navigation";
import { ScrollIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { toneText } from "@/ui/aomi/status-pill";
import type { SettledRules } from "./model";
import { focusRing } from "./presentation";

/** The owner can also answer in the CLI, in Telegram or in another tab. */
const REFRESH = 10_000;

const isSettled = (
  state: AomiRuleChange["state"],
): state is SettledRules["state"] =>
  state === "applied" || state === "declined" || state === "expired";

/** The changes in `ids`: those still waiting for the owner, and how the others
 * ended. Replaced and unreadable ones drop out; one that is shown stays when
 * a later read fails. */
export function useRuleChanges(ids: readonly string[]) {
  const aomi = useShellAomi();
  const [all, setAll] = useState<AomiRuleChange[]>([]);
  const [reloads, setReloads] = useState(0);
  const shown = useRef(all);
  shown.current = all;
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    if (!key) {
      setAll([]);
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
        setAll(read.filter((change): change is AomiRuleChange => !!change));
    });
    return () => {
      live = false;
    };
  }, [aomi, key, reloads]);
  const reload = useCallback(() => setReloads((count) => count + 1), []);
  const changes = all.filter(({ state }) => state === "waiting");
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
    settled: all.flatMap(({ id, state, wallet }) =>
      isSettled(state) ? [{ id, state, wallet }] : [],
    ),
    reload,
    settle: useCallback(
      (id: string, state: "applied" | "declined") =>
        setAll((held) =>
          held.map((change) =>
            change.id === id ? { ...change, state } : change,
          ),
        ),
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
  onDecided: (id: string, state: "applied" | "declined") => void;
  onStale: () => void;
}) {
  const aomi = useShellAomi();
  return (
    <RuleChangeCard
      change={change}
      client={aomi}
      className="mt-3 first:mt-0"
      onDecided={(_, outcome) =>
        onDecided(change.id, outcome === "approved" ? "applied" : "declined")
      }
      onStale={onStale}
    />
  );
}

/** A rule change that is over, as a History line; it opens the wallet's rules. */
export function RuleHistoryRow({
  wallet,
  state,
}: Pick<SettledRules, "wallet" | "state">) {
  const { navigate } = useFrameNavigation();
  const outcome = changeOutcome(state);
  return (
    <button
      type="button"
      data-testid="activity-rules-row"
      aria-label={`Rules of ${wallet.name}, ${outcome}. Open the rules`}
      onClick={() => navigate({ name: "rules", wallet: wallet.id })}
      className={cn(
        focusRing,
        "rounded-control flex min-h-9 w-full items-center gap-2 text-left",
      )}
    >
      <ScrollIcon aria-hidden className="text-aomi-muted size-4 shrink-0" />
      <span className="type-control min-w-0 flex-1 truncate font-medium">
        Rules of {wallet.name}
      </span>
      <span
        className={cn(
          "type-meta whitespace-nowrap",
          toneText[state === "applied" ? "success" : "neutral"],
        )}
      >
        {outcome}
      </span>
    </button>
  );
}
