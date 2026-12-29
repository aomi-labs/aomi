import { guidedResult } from "../../../packages/widget/src/frame/guided-result";
import { replyFacts } from "../../../packages/client/src/references";
import { parseChart } from "../../../packages/client/src/trace/chart";
import { plainReplyLabels } from "../../../packages/client/src/trace/labels";
import { replyPrompts } from "../../../packages/client/src/trace/prompts";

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

/** Collect candidate follow-ups from trailing paragraphs only. HTTP cannot
 * prove the widget displayed them or that clicking one fulfilled its promise. */
function closingActions(text: string) {
  const paragraphs = text.trimEnd().split(/\r?\n[ \t]*\r?\n/);
  const lines: string[] = [];
  let offeredSignIn = false;
  while (paragraphs.length) {
    const group = paragraphs
      .at(-1)!
      .split(/\r?\n/)
      .map((s) => s.trim());
    const offer =
      !lines.length &&
      !offeredSignIn &&
      /^\{\{offer_sign_in(?::[^{}|<>]{1,40})?\}\}$/.test(group.at(-1)!);
    if (offer) group.pop();
    if (!group.every((line) => /^\{\{prompt:[^{}]*\}\}$/.test(line))) break;
    paragraphs.pop();
    offeredSignIn ||= offer;
    lines.unshift(...group);
  }
  const prompts = replyPrompts(lines)
    .slice(0, offeredSignIn ? 2 : 3)
    .map((line) => {
      const [label, message = label] = line.split("|");
      return { label, message };
    });
  return { body: paragraphs.join("\n\n"), offeredSignIn, prompts };
}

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
  const actions = closingActions(reply);
  const body = plainReplyLabels(actions.body, facts);
  // Preserve the actual copy, even when it fails to name a benefit.
  return {
    guidedStatus: guidedResult(reply)?.status,
    hasAnswer: !!body.trim(),
    prompts: actions.prompts,
    offeredSignIn: actions.offeredSignIn,
    invitationContext: actions.offeredSignIn
      ? body
          .trim()
          .split(/\n\s*\n/)
          .at(-1)
      : undefined,
    figures: body.split("\n").filter((line) => /\d|\bout:/.test(line)),
  };
}

export type Rubric = { evidence: string; answer: string; nextStep: string };

/** Keep the three judgments independent. In particular a helpful answer can
 * explain a failed lookup, and a valid prompt can still suggest a write. */
export function assess(
  rubric: Rubric,
  evidence: readonly Evidence[],
  review: ReturnType<typeof reviewReply>,
  complete: boolean,
) {
  return {
    evidence: {
      criterion: rubric.evidence,
      records: evidence.length,
      truncatedPreviews: evidence.filter((e) => e.task?.truncated).length,
      verdict: "unjudged",
    },
    answer: {
      criterion: rubric.answer,
      reportedOutcome: review.guidedStatus,
      verdict: !complete
        ? "not run"
        : review.hasAnswer && review.guidedStatus
          ? "unjudged"
          : "fail",
    },
    nextStep: {
      criterion: rubric.nextStep,
      prompts: review.prompts,
      click: "not run",
      verdict: !complete
        ? "not run"
        : review.prompts.length
          ? "unjudged"
          : "fail",
    },
  };
}

export const verdict = (run: { failed: readonly string[]; cut: boolean }) =>
  run.failed.length ? "fail" : run.cut ? "not run" : "unjudged";
