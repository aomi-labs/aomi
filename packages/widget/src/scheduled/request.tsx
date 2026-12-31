"use client";

import { useContext, useState, type ReactNode } from "react";
import {
  AomiApiError,
  type RunRequest,
  type ScheduledRun,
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
  updates,
} from "./model";
import { When } from "./when";

export type OpenRequest = RunRequest & {
  /** The schedule that made it, with what its condition reads now. */
  task?: ScheduledThreadView;
  /** The run whose request took this one's place. */
  newer?: ScheduledRun;
};

/** A run's request with what its schedule knows since. The run itself is not
 * read again once it is final, and the schedules are. */
export function requestOf(
  run: WorkflowRun | undefined,
  tasks?: ScheduledThreadView[],
): OpenRequest | undefined {
  const request = run?.request;
  if (!request) return;
  const task = tasks?.find((t) => t.id === run.job_id);
  const last = task?.last_run;
  const after =
    request.after ??
    (last?.thread_id === run.thread_id ? last.request?.after : null) ??
    null;
  const replaced =
    !after &&
    !needsYou(run) &&
    run.status !== "confirmed" &&
    last?.request &&
    last.thread_id !== run.thread_id &&
    last.started_at > run.started_at;
  return {
    ...request,
    after,
    task,
    newer: replaced ? last : undefined,
    can_renew: request.can_renew && !replaced && after?.matched !== false,
  };
}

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
  { renewed, reload }: { renewed: (id: string) => void; reload: () => void },
) {
  const { schedules } = useAomi().workflows;
  const { refresh } = useContext(ScheduledContext)!;
  const [busy, setBusy] = useState<"renew" | "dismiss">();
  const [error, setError] = useState<string>();
  const act = async (action: "renew" | "dismiss") => {
    if (!run || busy) return;
    setBusy(action);
    setError(undefined);
    try {
      const { id } = await schedules[action](run.job_id, run.thread_id);
      if (id !== run.thread_id) renewed(id);
      else reload();
    } catch (e) {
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
function Change({
  request: { previous, reading },
  trade,
}: {
  request: RunRequest;
  trade: string;
}) {
  const rows = [
    ["Reading", previous!.observed, reading.observed],
    ["Trade", plain(previous!.summary), trade],
  ].filter(([, was, is]) => was || is);
  if (!rows.length) return null;
  const cell = "py-2 pr-2 align-top [overflow-wrap:anywhere]";
  return (
    <table className="mt-3 w-full table-fixed text-left tabular-nums">
      <thead className="type-meta text-aomi-muted">
        <tr>
          <td className="w-[18%]" />
          <th className="pb-2 font-normal">{clockTime(previous!.at)}</th>
          <th className="pb-2 font-normal">{clockTime(reading.at)}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, was, is]) => (
          <tr key={label} className="border-aomi-border border-t">
            <th className={cell + " type-meta text-aomi-muted font-normal"}>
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
  run,
  request,
  lapsed,
  fresh,
  open,
}: {
  run: WorkflowRun;
  request: OpenRequest;
  /** Its price expired on this page before the server closed it. */
  lapsed: boolean;
  /** The person just asked for it. */
  fresh: boolean;
  open: (id: string) => void;
}) {
  const { task, previous, after, newer, next_request_at: next } = request;
  const trade = plain(run.summary);
  const held = task?.condition_summary?.trim().replace(/\.$/, "");
  const still = held ? `Still true: ${held}.` : "This is still true.";
  const watching = task && !task.paused && !task.retired;
  const expired = lapsed || run.status === "expired";
  const again = "Aomi won’t ask again until this clears and comes back.";
  let title: string;
  let detail: string | undefined;
  let body: ReactNode = task && <LastReading task={task} />;
  let facts: ReactNode;

  if (request.check_wallet) {
    title = "Check your wallet.";
    detail = "Check the wallet and service activity to see what went through.";
    if (task && !task.retired && !newer)
      detail += task.paused
        ? " Resume the schedule only if you want another request."
        : " To allow another request, pause the schedule and then resume it.";
  } else if (needsYou(run) && !lapsed) {
    if (!previous) return null;
    title = fresh ? `New price at ${clockTime(request.reading.at)}.` : still;
    detail = `This one replaces the ${clockTime(previous.at)} request.`;
    body = <Change request={request} trade={trade} />;
  } else if (newer) {
    return (
      <OpenCard select={() => open(newer.thread_id)}>
        <span className="block font-medium">A newer request replaced this</span>
        <span className="type-meta text-aomi-muted mt-0.5 block">
          <When at={newer.started_at} />
        </span>
      </OpenCard>
    );
  } else if (run.status === "confirmed") {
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
  } else if (run.status === "rejected") {
    title = task?.unreadable_since ? "You rejected this." : still;
    detail = task?.retired ? undefined : again;
  } else if (expired) {
    // Only a good reading says that it still holds.
    title = [
      "The price expired.",
      task?.last_reading_at && !task.unreadable_since && still,
    ]
      .filter(Boolean)
      .join(" ");
    facts = (
      <Facts>
        {trade && <Fact label="Trade">{trade}</Fact>}
        {!lapsed && (next || (request.can_renew && !task?.retired)) && (
          <Fact label="Next request">
            {next
              ? next * 1000 > Date.now()
                ? `${clockTime(next)}, if still true`
                : "Soon, if still true"
              : "After this clears and comes back"}
          </Fact>
        )}
      </Facts>
    );
  } else if (run.status === "failed" || run.status === "interrupted") {
    title = task?.unreadable_since ? "This may still be true." : still;
    detail = next
      ? next * 1000 > Date.now()
        ? `Aomi asks again at ${clockTime(next)} if it’s still true.`
        : "Aomi asks again soon if it’s still true."
      : request.can_renew && !task?.retired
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

/** Beside a run's time: what the person needs to know of a closed request. */
export const requestNote = (run: WorkflowRun, request?: OpenRequest) =>
  request &&
  (run.status === "expired" || run.status === "rejected") &&
  !request.check_wallet
    ? "nothing was sent"
    : updates(run);
