"use client";

import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AomiApiError,
  type ScheduledThreadView,
  type WorkflowRun,
} from "@aomi-labs/client";
import { useAomi } from "@/account/transport";
import { Fact, Facts } from "@/ui/aomi/fact";
import { OpenCard, Statement } from "./dialog";
import { ScheduledContext } from "./frame";
import {
  clockTime,
  needsYou,
  plain,
  reading,
  sentence,
  unreadableFor,
} from "./model";
import type { ReviewExpiry } from "./run-review";
import { When } from "./when";

/** The card, receipt and actions share the same evidence. The schedule keeps
 * polling after a run becomes final. Never apply another run's reading to it. */
export function requestOf(
  run: WorkflowRun | undefined,
  tasks: ScheduledThreadView[] | undefined,
  expiry: ReviewExpiry,
) {
  if (!run?.request) return;
  const { request } = run;
  const task = tasks?.find((t) => t.id === run.job_id);
  const last = task?.last_run;
  const same = last?.thread_id === run.thread_id ? last.request : undefined;
  const after = request.after ?? same?.after ?? null;
  const pending = needsYou(run);
  const newer =
    !after &&
    !pending &&
    run.status !== "confirmed" &&
    last?.request &&
    last.thread_id !== run.thread_id &&
    last.started_at > run.started_at
      ? last
      : undefined;
  const check = request.check_wallet || !!same?.check_wallet;
  const lapsed = expiry === "expired" && !check;
  const status = lapsed ? "expired" : run.status;
  const canRenew =
    !check && !newer && after?.matched !== false && request.can_renew;
  return {
    ...request,
    trade: plain(run.summary),
    task,
    newer,
    after,
    status,
    lapsed,
    // Local recovery changes the description, never the server’s actions.
    serverCheck: check,
    check_wallet: check || expiry === "check_wallet",
    recovery: check && !task?.retired && !newer ? task : undefined,
    waiting: pending && !lapsed,
    unsent: !check && (status === "expired" || status === "rejected"),
    can_renew: canRenew,
    // While the server closes a locally expired price, only Reject is enabled.
    actions: !!run.job_id && !!run.thread_id && (lapsed || canRenew),
    dismiss: lapsed || (status === "expired" && !!request.next_request_at),
  };
}

type ReceiptRequest = NonNullable<ReturnType<typeof requestOf>>;

const REFUSALS: Record<string, string> = {
  request_live: "This request is still closing. Try again in a few seconds.",
  outcome_unknown: "Check your wallet activity before you try again.",
  nothing_to_renew: "This request can’t be renewed.",
  schedule_paused: "This schedule is paused. Resume it first.",
  check_in_progress: "Aomi is checking now. Try again in a few seconds.",
  condition_unreadable: "Couldn’t read this right now. Try again.",
};

/** "Get a new price" and Reject, on a request that already ended. */
export function useRenewal(
  run: WorkflowRun | undefined,
  renewed: (id: string) => void,
  reload: () => void,
) {
  const { schedules } = useAomi().workflows;
  const { refresh } = useContext(ScheduledContext)!;
  const [busy, setBusy] = useState<"renew" | "dismiss">();
  const [error, setError] = useState<string>();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const act = async (action: "renew" | "dismiss") => {
    if (!run || busy) return;
    setBusy(action);
    setError(undefined);
    try {
      const { id } = await schedules[action](run.job_id, run.thread_id);
      if (!mounted.current) return;
      if (id !== run.thread_id) renewed(id);
      else reload();
    } catch (e) {
      if (!mounted.current) return;
      reload();
      setError(
        (e instanceof AomiApiError && REFUSALS[e.code]) ||
          "Couldn’t complete the request. Try again.",
      );
    } finally {
      setBusy(undefined);
      refresh();
    }
  };
  return { busy, error, act };
}

const now = (observed: string) =>
  reading(observed) ? `Now ${observed.trim()}.` : sentence(observed.trim());

/** What the condition read last, with that reading's own time. */
function LastReading({ task }: { task: ScheduledThreadView }) {
  const at = task.last_reading_at;
  const failing = task.unreadable_since;
  if (!at) return null;
  return (
    <div className="border-aomi-border mt-3.5 border-t pt-3.5">
      <div className="type-meta text-aomi-muted">
        {failing ? "Last reading" : "Last check"}, <When at={at} inline />
      </div>
      {task.last_observed && (
        <div className="type-body mt-0.5 font-medium [overflow-wrap:anywhere] tabular-nums">
          {task.last_observed}
        </div>
      )}
      {failing && (
        <p className="text-aomi-muted mt-1.5">{unreadableFor(task)}</p>
      )}
    </div>
  );
}

/** The request this one replaced beside this one, each at its own time. */
function changeTable(
  previous: NonNullable<ReceiptRequest["previous"]>,
  { reading, trade }: ReceiptRequest,
) {
  const rows = [
    ["Reading", previous.observed, reading.observed],
    ["Trade", plain(previous.summary), trade],
  ].filter(([, was, is]) => was || is);
  if (!rows.length) return null;
  const cell = "py-2 pr-2 align-top [overflow-wrap:anywhere]";
  return (
    <table className="mt-3 w-full table-fixed text-left tabular-nums">
      <thead className="type-meta text-aomi-muted">
        <tr>
          <td className="w-16" />
          <th className="pb-2 font-normal">{clockTime(previous.at)}</th>
          <th className="pb-2 font-normal">{clockTime(reading.at)}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, was, is]) => (
          <tr key={label} className="border-aomi-border border-t">
            <th className="type-meta text-aomi-muted py-2 text-left align-top font-normal whitespace-nowrap">
              {label}
            </th>
            <td className={cell + " text-aomi-muted"}>{was || "–"}</td>
            <td className={cell + " pr-0 font-medium"}>{is || "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Why a condition's request is here, or how it ended and where that leaves
 * the person. A first request that still waits needs no words. */
export function RequestCard({
  request,
  fresh,
  open,
}: {
  request: ReceiptRequest;
  /** The person just asked for it. */
  fresh: boolean;
  open: (id: string) => void;
}) {
  const {
    task,
    trade,
    previous,
    after,
    newer,
    status,
    lapsed,
    recovery,
    next_request_at: next,
  } = request;
  const nextTime = next && next * 1000 > Date.now() ? clockTime(next) : null;
  const held = task?.condition_summary?.trim().replace(/\.$/, "");
  const still = held ? `Still true: ${held}.` : "This is still true.";
  const watching = task && !task.paused && !task.retired;
  const current =
    task?.last_reading_at && !task.unreadable_since ? still : undefined;
  const again = watching
    ? "Aomi won’t ask again until this clears and comes back."
    : undefined;
  let title: string;
  let detail: string | undefined;
  let body: ReactNode = task && <LastReading task={task} />;
  let facts: ReactNode;

  if (request.check_wallet) {
    title = "Outcome unconfirmed.";
    detail = "Verify the outcome in your wallet and the service.";
    if (recovery)
      detail += recovery.paused
        ? " Resume the schedule only if you want another request."
        : " Only if nothing went through, pause the schedule and then resume it.";
  } else if (request.waiting) {
    if (!previous) return null;
    title = fresh
      ? `New price at ${clockTime(request.reading.at)}.`
      : (current ?? "Updated request.");
    detail = fresh
      ? "Review changes before approving."
      : `Replaces the ${clockTime(previous.at)} request.`;
    body = changeTable(previous, request);
  } else if (newer) {
    return (
      <OpenCard select={() => open(newer.thread_id)}>
        <span className="block font-medium">A newer request replaced this</span>
        <span className="type-meta text-aomi-muted mt-0.5 block">
          <When at={newer.started_at} />
        </span>
      </OpenCard>
    );
  } else if (status === "confirmed") {
    // Only a later check says whether it helped. Never the simulation.
    if (!after) return null;
    const before = request.reading.observed;
    title = after.matched
      ? `Confirmed, but ${held ? "still true: " + held : "this is still true"}.`
      : after.observed
        ? now(after.observed)
        : "Confirmed. This has cleared.";
    detail = after.matched
      ? "Check the position before you try again."
      : [
          before && `Before: ${sentence(before)}`,
          watching && "Aomi is still watching.",
        ]
          .filter(Boolean)
          .join(" ");
    if (!after.matched) body = null;
  } else if (after && !after.matched) {
    title = ["No longer needed.", after.observed && now(after.observed)]
      .filter(Boolean)
      .join(" ");
    detail = watching ? "Aomi asks again if this becomes true." : undefined;
    body = null;
  } else if (status === "rejected") {
    title = current ?? "You rejected this.";
    detail = again;
  } else if (status === "expired") {
    title = current ? `The price expired. ${current}` : "The price expired.";
    facts = (
      <Facts>
        {trade && <Fact label="Trade">{trade}</Fact>}
        {!lapsed && (next || (request.can_renew && watching)) && (
          <Fact label="Next request">
            {next
              ? `${nextTime ?? "Soon"}, if still true`
              : "After this clears and comes back"}
          </Fact>
        )}
      </Facts>
    );
  } else if (status === "failed" || status === "interrupted") {
    title = current ?? "This may still be true.";
    detail = next
      ? `Aomi asks again ${nextTime ? "at " + nextTime : "soon"} if it’s still true.`
      : request.can_renew
        ? again
        : undefined;
  } else return null;

  return (
    <>
      <div className="bg-aomi-surface-2 rounded-card shrink-0 p-4">
        <Statement detail={detail}>{title}</Statement>
        {body}
      </div>
      {facts}
    </>
  );
}
