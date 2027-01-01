"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AomiRuleCatalog, AomiRuleChange } from "@aomi-labs/client";
import { useShellAomi } from "@/account/transport";
import { CaretRightIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { ago, formatDateTime } from "@/lib/format";
import { LoadState } from "@/scheduled/load-state";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { Notice } from "@/ui/aomi/notice";
import { NeedsSigning } from "@/account/protection/protection-marks";
import { changeOutcome } from "./rule-change-card";
import { ChangeMark, ChangeValue } from "./rule-marks";
import { rowColumns, RowTile, wideCell } from "./rule-row";

/** What changed, who did it, and what still waits for an answer. */
export function RuleChanges({
  walletId,
  revision,
  catalog,
  unsigned = [],
  onOpen,
}: {
  walletId: string;
  /** New rules are a new change to read. */
  revision: string;
  catalog: AomiRuleCatalog | null;
  /** Chains that don't have the newest rules yet. */
  unsigned?: readonly string[];
  onOpen: (id: string) => void;
}) {
  const aomi = useShellAomi();
  const [changes, setChanges] = useState<AomiRuleChange[]>();
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<"reading" | "failed">();
  const turn = useRef(0);
  const read = useCallback(
    async (before?: string) => {
      const mine = ++turn.current;
      setState("reading");
      try {
        const page = await aomi.account.rules.changes(walletId, { before });
        if (mine !== turn.current) return;
        setChanges((held) =>
          before ? [...(held ?? []), ...page.changes] : page.changes,
        );
        setNext(page.next);
        setState(undefined);
      } catch {
        if (mine === turn.current) setState("failed");
      }
    },
    [aomi, walletId],
  );
  useEffect(() => {
    void read();
    return () => {
      turn.current++;
    };
  }, [read, revision]);

  if (!changes)
    return (
      <LoadState
        list
        what="the changes"
        failed={state === "failed"}
        retry={() => void read()}
      />
    );
  if (!changes.length) return <EmptyState compact title="No changes yet" />;
  const newest = changes.find(({ state }) => state === "applied")?.id;
  return (
    <div>
      <div className={cn(rowColumns, ledgerTable.head)}>
        <span>Rule</span>
        <span>Change</span>
        <span>By</span>
        <span className="pr-[22px] text-right">When</span>
      </div>
      {changes.map((change) => {
        const [line, ...more] = change.lines;
        const said =
          change.state === "waiting"
            ? "Waiting for you"
            : change.state === "applied"
              ? null
              : changeOutcome(change.state);
        const behind =
          change.id === newest
            ? unsigned.filter((chain) =>
                change.sign.some((sign) => sign.chain === chain),
              )
            : [];
        const outcome = behind.length ? (
          <NeedsSigning chains={behind} />
        ) : said ? (
          <span
            className={cn(
              "truncate",
              change.state === "waiting" && "text-aomi-warning-ink",
            )}
          >
            {said}
          </span>
        ) : null;
        return (
          <button
            key={change.id}
            type="button"
            onClick={() => onOpen(change.id)}
            className={cn(rowColumns, ledgerTable.row)}
          >
            <span className="flex min-w-0 items-center gap-3">
              <RowTile>
                <ChangeMark
                  mark={line?.mark ?? {}}
                  catalog={catalog}
                  className="size-5"
                />
              </RowTile>
              <span className="min-w-0">
                <span className="type-row text-aomi-fg block truncate font-medium">
                  {line?.title ?? "Rule change"}
                </span>
                <span className="mt-0.5 block truncate">
                  {line?.place}
                  {more.length ? ` · +${more.length} more` : null}
                </span>
                <span className="mt-1.5 flex flex-col gap-1 @[36rem]:hidden">
                  {line ? (
                    <span>
                      <ChangeValue line={line} />
                    </span>
                  ) : null}
                  <span className="flex gap-2">
                    <span>{change.by.name}</span>
                    {outcome}
                  </span>
                </span>
              </span>
            </span>
            <span className={wideCell}>
              <span className="truncate" title={line?.text}>
                {line ? <ChangeValue line={line} /> : "–"}
              </span>
              {outcome}
            </span>
            <span className={wideCell}>
              <span className="truncate">{change.by.name}</span>
            </span>
            <span
              className="flex items-center justify-end gap-2 whitespace-nowrap"
              title={formatDateTime(change.made_at)}
            >
              {ago(change.made_at)}
              <CaretRightIcon size={14} className="shrink-0" />
            </span>
          </button>
        );
      })}
      {state === "failed" ? (
        <Notice className="mt-3" onRetry={() => void read(next ?? undefined)}>
          Couldn’t load more changes.
        </Notice>
      ) : next ? (
        <div className="flex justify-center pt-2">
          <AomiButton
            variant="ghost"
            size="sm"
            busy={state === "reading"}
            onClick={() => void read(next)}
          >
            Show older
          </AomiButton>
        </div>
      ) : null}
    </div>
  );
}
