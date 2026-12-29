import { guidedResult } from "../../../packages/widget/src/frame/guided-result";
import { replyFacts } from "../../../packages/client/src/references";
import { parseChart } from "../../../packages/client/src/trace/chart";
import { plainReplyLabels } from "../../../packages/client/src/trace/labels";

export type Evidence = {
  tool: string;
  at: string;
  input: unknown;
  result: unknown;
  /** Its updates share one call. The last is the one the page keeps. */
  call?: string;
  /** A child read is scoped to one invocation in this guest session. */
  task?: { call: string; agent: string; truncated: boolean };
  /** What the host lets the reply name from this result. */
  display?: unknown;
};

/** Public activity pages may split a tool read from its task completion.
 * Never use child prose, arguments, or model-authored display titles. */
export function taskEvidence(
  events: readonly Record<string, unknown>[],
): Evidence[] {
  const reads: Evidence[] = [];
  for (const event of events) {
    const {
      call_id: call,
      agent_id: agent,
      tool_name: tool,
      result_preview: preview,
    } = event;
    if (
      event.type !== "task_activity" ||
      event.kind !== "tool_call" ||
      typeof call !== "string" ||
      !call ||
      typeof agent !== "string" ||
      !agent ||
      typeof tool !== "string" ||
      typeof preview !== "string" ||
      !events.some(
        (end) =>
          end.type === "task_completed" &&
          end.call_id === call &&
          end.agent_id === agent &&
          end.status === "completed",
      )
    )
      continue;
    // The host cuts pretty JSON at 2 KiB. Discard the entire last field
    // including any partial number. Only accept a parseable object prefix.
    const truncated = preview.endsWith("…");
    const boundary = preview.lastIndexOf(',\n  "');
    if (truncated && boundary < 0) continue;
    let result: unknown;
    try {
      result = JSON.parse(
        truncated ? preview.slice(0, boundary) + "}" : preview,
      );
    } catch {
      continue;
    }
    if (
      !result ||
      typeof result !== "object" ||
      ("error" in result && result.error) ||
      ("success" in result && result.success === false) ||
      ("status" in result && result.status === "failed")
    )
      continue;
    reads.push({
      tool,
      task: { call, agent, truncated },
      at: new Date(Number(event.occurred_at ?? 0) * 1000).toISOString(),
      input: undefined,
      result,
      call:
        typeof event.tool_call_id === "string" ? event.tool_call_id : undefined,
    });
  }
  return reads;
}

/**
 * The chart fences the page would show as "Chart unavailable". One that names a
 * saved value is left out: only the page can resolve it.
 */
export const brokenCharts = (reply: string): string[] =>
  [...reply.matchAll(/^(~~~|```)(chart\b.*)\n([\s\S]*?)^\1/gm)]
    .filter(
      ([, , language, body]) =>
        !/\bout:/.test(language! + body!) &&
        !parseChart(language!, body!, () => undefined),
    )
    .map(([, , language]) => language!);

/** Keep source lines intact. A number match alone cannot establish the asset,
 * sign, venue, time or unit. Review these alongside the actual answers and
 * tool results, including the original display for unresolved references. */
export function reviewReply(reply: string, evidence: readonly Evidence[]) {
  const calls = new Map<unknown, unknown>();
  for (const row of evidence)
    if (row.display) calls.set(row.call ?? row, row.display);
  const facts = replyFacts(
    [...calls.values()].map((display) => ({ type: "tool-call", display })),
  );
  const text = plainReplyLabels(reply, facts);
  const offer =
    /(?:^|\n\s*\n)(?:\{\{prompt:[^{}]*\}\}\s*\n\s*)*\{\{offer_sign_in(?::[^{}|<>\n]{1,40})?\}\}\s*$/.exec(
      text,
    );
  // Preserve the actual copy, even when it fails to name a benefit.
  const body = offer ? text.slice(0, offer.index) : text;
  return {
    guidedStatus: guidedResult(reply)?.status,
    hasAnswer: !!body.trim(),
    offeredSignIn: !!offer,
    invitationContext: offer
      ? body
          .trim()
          .split(/\n\s*\n/)
          .at(-1)
      : undefined,
    figures: body.split("\n").filter((line) => /\d|\bout:/.test(line)),
  };
}

export const verdict = (run: { failed: readonly string[]; cut: boolean }) =>
  run.failed.length ? "fail" : run.cut ? "not run" : "unjudged";
