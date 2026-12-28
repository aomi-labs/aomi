"use client";

import { useState } from "react";
import type { AomiRule, AomiRuleChangeLine } from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { ruleCatalogQuery } from "@/account/account-queries";
import { useShellAomi } from "@/account/transport";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { useFrameNavigation } from "@/frame/navigation";
import { ScrollIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { approveOwnChange } from "./rule-change-card";
import { rulesFailure } from "./rules-format";
import { ruleTitle } from "./rules-model";
import { useRules } from "./use-rules";

type RuleEdit = { before?: AomiRule | null; after?: AomiRule | null };

const same = (a: AomiRule, b: AomiRule) =>
  a.limit?.amount === b.limit?.amount &&
  a.until === b.until &&
  a.name === b.name;

/** `rules` with what `edits` did taken back; null once they moved since. */
export function undoRules(
  rules: readonly AomiRule[],
  edits: readonly RuleEdit[],
): AomiRule[] | null {
  const next = new Map(rules.map((rule) => [rule.id, rule]));
  for (const { before, after } of edits) {
    const now = next.get((after ?? before)?.id);
    if (after ? !now || !same(now, after) : now) return null;
    if (before) next.set(before.id, before);
    else next.delete(after?.id);
  }
  return [...next.values()];
}

/** The rules a tool call changed at once, one edit a rule; none while a change waits. */
function appliedEdits(result: Record<string, unknown> | null): RuleEdit[] {
  if (result?.applied !== true && result?.status !== "applied") return [];
  const lines = Array.isArray(result.changes)
    ? (result.changes as AomiRuleChangeLine[])
    : [];
  return [
    ...new Map(
      lines.flatMap(({ before, after }) => {
        const id = (after ?? before)?.id;
        return id ? [[id, { before, after }] as const] : [];
      }),
    ).values(),
  ];
}

/** Under an answer: the rule the agent just set, to take back or open. */
export function RuleNote({
  result,
}: {
  result: Record<string, unknown> | null;
}) {
  const wallet = result?.agent_wallet_id;
  const edits = appliedEdits(result);
  if (typeof wallet !== "string" || !edits.length) return null;
  return <Note wallet={wallet} name={String(result?.wallet)} edits={edits} />;
}

function Note({
  wallet,
  name,
  edits,
}: {
  wallet: string;
  name: string;
  edits: RuleEdit[];
}) {
  const aomi = useShellAomi();
  const { navigate } = useFrameNavigation();
  // Only the owner's own session changes rules: an embed can't undo one.
  const authority = useApprovalAuthority();
  const catalog = useDisplayQuery(ruleCatalogQuery(aomi)).data ?? null;
  const [ids] = useState([wallet]);
  const { held, read, set } = useRules(aomi, ids);
  const [state, setState] = useState<"undoing" | "undone">();
  const [error, setError] = useState<string>();

  const now = held.get(wallet);
  const back =
    authority && now && now !== "failed"
      ? undoRules(
          now.rules.map(({ rule }) => rule),
          edits,
        )
      : null;
  const undo = async () => {
    if (!now || now === "failed" || !back) return;
    setState("undoing");
    setError(undefined);
    try {
      const { status, rules } = await aomi.account.rules.change(wallet, {
        revision: now.revision,
        rules: back,
      });
      // The owner asked for it here, so undoing it is approving it.
      const pending = status === "waiting" ? rules.pending : null;
      set(pending ? await approveOwnChange(aomi, pending) : rules);
      setState("undone");
    } catch (caught) {
      setState(undefined);
      setError(rulesFailure(caught, "Couldn’t undo that. Try again."));
      read(wallet);
    }
  };

  const [{ before, after }] = edits as [RuleEdit];
  const said = !after
    ? `Rule removed from ${name}`
    : before
      ? `Rule changed on ${name}`
      : `Rule added to ${name}`;
  return (
    <div className="border-aomi-border rounded-card mt-3 flex w-full max-w-[440px] items-center gap-3 border px-3.5 py-2.5">
      <span className="flex size-6 shrink-0 items-center justify-center">
        <ScrollIcon className="text-aomi-muted size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="type-control block truncate font-medium">
          {edits.length > 1
            ? `${edits.length} rules`
            : ruleTitle((after ?? before)!, catalog)}
        </span>
        <span className="type-meta text-aomi-muted block" role="status">
          {error ??
            (state === "undone"
              ? "Undone"
              : edits.length > 1
                ? `Changed on ${name}`
                : said)}
        </span>
      </span>
      {back && state !== "undone" ? (
        <AomiButton
          variant="ghost"
          size="sm"
          disabled={state === "undoing"}
          onClick={() => void undo()}
        >
          Undo
        </AomiButton>
      ) : null}
      <AomiButton size="sm" onClick={() => navigate({ name: "rules", wallet })}>
        Open
      </AomiButton>
    </div>
  );
}
