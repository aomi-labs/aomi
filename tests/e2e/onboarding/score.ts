import { agentSchemas } from "../../../packages/client/src/generated/agent-v1/schemas";
import { validatePipelineArguments } from "../../../packages/client/src/pipeline/schema";
import {
  guidedFacts,
  guidedVisual,
  type GuidedBlock,
} from "../../../packages/widget/src/frame/guided-evidence";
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
    const offer: boolean =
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

/** A valid block still needs a reviewer to check the original goal, source
 * and next step. A missing optional visual is fine. A broken supplied
 * relationship must not earn credit for the widget's fallback. */
export function blockProblem(
  block: GuidedBlock,
  owner: "question" | "reply",
  evidence: readonly Evidence[] = [],
) {
  try {
    validatePipelineArguments(block, agentSchemas.Onboarding);
  } catch (error) {
    return String(error);
  }
  const { result, visual } = block;
  if (!guidedFacts(block)) return "invalid facts or unresolved reference";
  if (visual) {
    const drawn = guidedVisual(block);
    if (!drawn || drawn.relation !== visual.relation)
      return "unresolved visual";
    if (visual.event === "odds") {
      const [yes, no] = drawn.rows.map(({ value }) => value);
      if (
        !yes ||
        !no ||
        yes.subject !== no.subject ||
        yes.source !== no.source ||
        yes.asOf !== no.asOf ||
        yes.unit !== no.unit ||
        yes.metric !== "yes_price" ||
        no.metric !== "no_price"
      )
        return "mismatched market readings";
    }
  }
  if (owner === "question")
    return result ? "decision in a question" : undefined;
  if (!result || !result.headline.trim() || [...result.headline].length > 100)
    return "missing or invalid decision";
  const { kind, label, target, gate, amountRef, triggerRef } = result.action;
  if (
    !label.trim() ||
    !target.trim() ||
    (gate === "sign_in" && !["inspect", "swap", "lend"].includes(kind))
  )
    return "invalid primary action";
  if (
    kind !== "explore" &&
    (result.status === "blocked" ||
      result.status === "failed" ||
      visual?.event === "odds")
  )
    return "unsupported next step";
  if (
    kind === "inspect" &&
    (gate !== "sign_in" || !["balances", "positions", "loans"].includes(target))
  )
    return "unsupported account read";
  if (
    kind === "repay" ||
    (amountRef && block.evidence?.[amountRef]?.basis !== "user")
  )
    return "unsupported repayment or inferred amount";
  if (
    kind === "watch" &&
    (!triggerRef || block.evidence?.[triggerRef]?.subject !== target)
  )
    return "unverified threshold";
  if (
    kind === "lend" &&
    !Object.values(block.evidence ?? {}).some(
      (e) =>
        e?.subject === target && e.metric === "net_apy" && e.basis === "read",
    )
  )
    return "missing lending target";
  if (
    kind === "swap" &&
    !evidence.some(
      (e) =>
        e.tool === "swap_quote" &&
        !e.task &&
        e.result &&
        typeof e.result === "object" &&
        !("error" in e.result) &&
        "estimate" in e.result,
    )
  )
    return "missing swap quote";
}

/** Keep source lines intact. A number match alone cannot establish the asset,
 * sign, venue, time or unit. Review these alongside the actual answers and
 * tool results, including the original display for unresolved references. */
export function reviewReply(
  reply: string,
  evidence: readonly Evidence[],
  block?: GuidedBlock,
) {
  const calls = new Map<unknown, unknown>();
  for (const row of evidence)
    if (row.display) calls.set(row.call ?? row, row.display);
  const facts = replyFacts(
    [...calls.values()].map((display) => ({ type: "tool-call", display })),
  );
  const actions = closingActions(reply);
  const body = plainReplyLabels(actions.body, facts);
  const action = block?.result?.action;
  const offeredSignIn = block
    ? action?.gate === "sign_in"
    : actions.offeredSignIn;
  // Preserve the actual copy, even when it fails to name a benefit.
  return {
    guidedStatus: block ? block.result?.status : guidedResult(reply)?.status,
    action,
    hasAnswer: !!body.trim(),
    prompts: actions.prompts,
    offeredSignIn,
    invitationContext: offeredSignIn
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
      action: review.action,
      prompts: review.prompts,
      click: "not run",
      verdict: !complete
        ? "not run"
        : review.action || review.prompts.length
          ? "unjudged"
          : "fail",
    },
  };
}

export const verdict = (run: { failed: readonly string[]; cut: boolean }) =>
  run.failed.length ? "fail" : run.cut ? "not run" : "unjudged";
