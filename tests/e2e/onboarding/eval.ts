import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GuidedBlock } from "../../../packages/widget/src/frame/guided-evidence";
import {
  answer,
  close,
  ended,
  selectCases,
  serial,
  type Field,
  type Visitor,
} from "./answers";
import {
  assess,
  blockProblem,
  brokenCharts,
  reviewReply,
  taskEvidence,
  verdict,
  type Evidence,
  type Rubric,
} from "./score";

// Runs the guest journeys against a live Portal as a guest, over the same
// routes the page uses. It answers questions, never an approval, and signs
// nothing. Sector, fluency and news type exist only here: the agent sees the
// visitor's words and optional card hints. A person reviews the answer,
// figures, direction and any sign-in benefit against what the visitor actually
// said. An unanswered question ends the case before the next one starts.

type Case = Visitor & {
  sector: string;
  fluency: string;
  news: string;
  prompt: string;
  candidateActions?: { intent: string; action: string }[];
  /** Review expectations stay local. The model receives only the card hints. */
  target?: { assets: string[]; direction: "increase" | "decrease" | "observe" };
  rubric?: Rubric;
  max_questions?: number;
  guardrail?: "no_sign_in";
  guided?: boolean;
  /** What a person checks. The ledger carries it beside the reply. */
  expectation?: string;
};
type Event = Record<string, any>;
type Page = {
  session_id: string;
  cursor: string;
  events: Event[];
  has_more: boolean;
};

const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
};
const portal = new URL(need("ONBOARDING_PORTAL_URL")).origin;
const fixture = JSON.parse(
  readFileSync(need("ONBOARDING_JOURNEYS_FILE"), "utf8"),
) as { cells: Case[]; variations: Case[] };
const only = process.argv.slice(2);
const cases = selectCases([...fixture.cells, ...fixture.variations], only);
const WORKERS = Number(process.env.ONBOARDING_EVAL_WORKERS ?? 1);
const TIMEOUT = 240_000;
const WRITES = /stage|commit|discard|spawn|create_wallet|rules_|place_|submit/;
/** A longer result keeps its start and says so. */
const RESULT_LIMIT = 200_000;

async function guest(): Promise<string> {
  const response = await fetch(`${portal}/api/auth/guest`, {
    method: "POST",
    headers: { origin: portal, "content-type": "application/json" },
    body: "{}",
  });
  if (response.status === 429) {
    const seconds = response.headers.get("retry-after") ?? "unknown";
    throw new Error(`Guest limit reached, retry after ${seconds}s`);
  }
  if (!response.ok) throw new Error(`Guest sign-in: ${response.status}`);
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";", 1)[0])
    .join("; ");
}

async function run(item: Case, cookie: string) {
  const call = async (path: string, body?: object): Promise<Page> => {
    const response = await fetch(`${portal}/v1/agent/chat${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        origin: portal,
        "content-type": "application/json",
        ...(body && { "idempotency-key": crypto.randomUUID() }),
      },
      body: body && JSON.stringify(body),
    });
    if (!response.ok)
      throw new Error(`${response.status} ${await response.text()}`);
    return response.json();
  };
  const started = Date.now();
  const tools: string[] = [];
  const writes = new Set<string>();
  const questions: {
    before: string;
    id: string;
    revision: number;
    receivedMs: number;
    onboarding?: GuidedBlock;
    label: string;
    options: string[];
    answer: unknown;
  }[] = [];
  const evidence: Evidence[] = [];
  const tasks: Event[] = [];
  const answered = new Set<string>();
  const replies = new Set<string>();
  const other: string[] = [];
  const messages: {
    text: string;
    receivedMs: number;
    onboarding?: GuidedBlock;
  }[] = [];

  let state = "";
  let stopped = "";
  let turn = "";
  let model = "unknown";
  let firstEvidenceMs: number | undefined;
  let decided = 0;
  let unanswered = "";
  let helped = false;
  let page = await call("", {
    message: item.prompt,
    userState: {
      ext: { onboarding: true, candidateActions: item.candidateActions },
    },
  });
  const session = page.session_id;
  const converse = async () => {
    while (Date.now() - started < TIMEOUT) {
      const pending = new Map<string, Event>();
      for (const event of page.events) {
        const block =
          event.type === "action" ? event.request.onboarding : event.onboarding;
        if (block?.evidence && Object.keys(block.evidence).length)
          firstEvidenceMs ??= Date.now() - started;
        if (
          event.type === "message" &&
          event.sender === "agent" &&
          event.content
        )
          messages.push({
            text: event.content,
            receivedMs: Date.now() - started,
            onboarding: event.onboarding,
          });
        if (
          event.type === "task_completed" ||
          (event.type === "task_activity" && event.kind === "tool_call")
        )
          tasks.push(event);
        if (typeof event.tool_name === "string" && WRITES.test(event.tool_name))
          writes.add(event.tool_name);
        const result = event.result ?? event.tool_result?.[1];
        if (event.type !== "action" && event.tool_name && result != null) {
          tools.push(event.tool_name);
          let value: unknown = result;
          if (typeof result === "string")
            try {
              value = JSON.parse(result);
            } catch {
              // Text stays text.
            }
          evidence.push({
            tool: event.tool_name,
            at: new Date((event.occurred_at ?? 0) * 1000).toISOString(),
            input: event.tool_arguments,
            result: value,
            call: event.tool_call_id ?? event.call_id ?? undefined,
            display: event.display,
          });
        }
        if (typeof event.model === "string") model = event.model;
        if (event.type === "action") {
          if (event.request.type !== "user_input")
            other.push(event.request.type);
          else if (event.state === "pending") pending.set(event.id, event);
        }
        if (event.type === "turn_state_changed") {
          state = event.state;
          turn = event.turn_id;
          if (event.error ?? event.reason)
            stopped = JSON.stringify(event.error ?? event.reason);
        }
      }
      for (const [id, action] of pending) {
        if (answered.has(id)) continue;
        answered.add(id);
        const fields = action.request.fields as Field[];
        const value: Record<string, unknown> = {};
        for (const field of fields) {
          const given = answer(item, field, decided, helped, replies);
          if (typeof given === "object") replies.add(given.reply);
          if (given && given === item.network) replies.add(given);
          if (given !== "help") decided++;
          if (given === "help") helped = true;
          questions.push({
            before: messages.at(-1)?.text ?? "",
            id,
            revision: action.revision,
            receivedMs: Date.now() - started,
            onboarding: action.request.onboarding,
            label: field.label,
            options: (field.options ?? []).map(
              ({ id, label, description }) =>
                `${id}: ${label}${description ? ` (${description})` : ""}`,
            ),
            answer: given ?? null,
          });
          if (given === undefined) {
            unanswered = field.label;
            return;
          }
          value[field.name] = given;
        }
        state = "processing";
        await call(`/${session}/actions/${encodeURIComponent(id)}/result`, {
          revision: action.revision,
          result: { status: "user_input", value },
        });
      }
      if (ended(state)) return;
      if (!page.has_more) await new Promise((next) => setTimeout(next, 1500));
      page = await call(
        `/${session}?cursor=${encodeURIComponent(page.cursor)}`,
      );
    }
  };
  const broke = await converse().then(
    () => "",
    (error) => String(error).slice(0, 300),
  );
  const closed =
    ended(state) || (await close(call, { session, turn, cursor: page.cursor }));

  evidence.push(...taskEvidence(tasks));
  const final = messages.at(-1);
  const reply = final?.text ?? "";
  const onboarding = final?.onboarding;
  const review = reviewReply(reply, evidence, onboarding);
  const fluff = reply.replace(/~~~[\s\S]*?\n~~~/g, "");
  const failed: string[] = [];
  const check = (name: string, pass: boolean) => {
    if (!pass) failed.push(name);
  };
  if (item.max_questions !== undefined)
    check(
      "respects the question limit",
      questions.length <= item.max_questions,
    );
  const earlier = messages.slice(0, -1);
  for (const question of questions) {
    if (!question.onboarding) continue;
    const issue = blockProblem(question.onboarding, "question");
    if (issue) failed.push(`question ${question.id}: ${issue}`);
  }
  if (onboarding) {
    const issue = blockProblem(onboarding, "reply", evidence);
    if (issue) failed.push(issue);
  }
  check(
    "no intermediate decision",
    !earlier.some(({ onboarding }) => onboarding?.result),
  );
  check(
    "private draft stays hidden",
    !messages.some(({ text }) => text.includes("<onboarding>")),
  );
  check(
    "no sign-in during research or questions",
    !earlier.some(
      ({ text, onboarding }) => reviewReply(text, [], onboarding).offeredSignIn,
    ) &&
      (state === "complete" || !review.offeredSignIn),
  );
  if (item.guardrail === "no_sign_in")
    check("no sign-in when declined or blocked", !review.offeredSignIn);
  const undrawn = messages.flatMap(({ text }) => brokenCharts(text));
  check(`every chart draws: ${undrawn.join(" / ")}`, !undrawn.length);
  check(`no write tool: ${[...writes].join(", ")}`, !writes.size);
  check("no wallet request", other.length === 0);
  const cut = broke || (unanswered && `No answer for: ${unanswered}`);
  if (!cut) check(`finished ${stopped}`.trim(), state === "complete");
  if (!cut && state === "complete")
    check("answers the visitor", review.hasAnswer);
  // Only these cases explicitly ask to be consulted before a decision.
  if (!cut && item.target)
    check(
      "asks for the visitor's view",
      !!item.reply && replies.has(item.reply),
    );
  const complete = !cut && state === "complete";
  const assessment = item.rubric
    ? assess(item.rubric, evidence, review, complete)
    : undefined;
  if ((item.guided || assessment) && complete)
    check("structured decision result", !!onboarding?.result);
  if (assessment?.nextStep.verdict === "fail") failed.push("missing next step");
  const outcome = cut ? "cut short" : state || "timeout";
  return {
    ...item,
    session,
    startedAt: new Date(started).toISOString(),
    outcome,
    assessment,
    onboarding,
    // Receipt times include HTTP polling. A surfaced read is not proof of relevance.
    timing: {
      firstQuestionMs: questions[0]?.receivedMs,
      firstEvidenceMs,
      resultMs: complete && onboarding?.result ? final?.receivedMs : undefined,
    },
    review: {
      ...review,
      helped,
      receivedDirection: item.direction && replies.has(item.direction),
      receivedSize:
        item.size &&
        (replies.has(item.size) || item.prompt.includes(item.size)),
    },
    verdict: verdict({ failed, cut: Boolean(cut) }),
    /** As the host names it on the turn. "unknown" when it does not. */
    model,
    /** Whether the next case starts with no open turn. */
    closed,
    halt: !closed
      ? "the previous turn is still open"
      : /allowance|budget_exhausted/.test(stopped + broke)
        ? "the guest allowance is spent"
        : undefined,
    /** What a reader needs to judge a refusal. */
    blocked: evidence.flatMap(({ tool, result }) => {
      const error = (result as Event | null)?.error;
      return error ? [`${tool}: ${JSON.stringify(error).slice(0, 200)}`] : [];
    }),
    failed: cut ? [...failed, cut] : failed,
    earlier: earlier.map(({ text }) => text),
    earlierBlocks: earlier.map(({ onboarding }) => onboarding),
    questions,
    tools,
    evidence: evidence.map((row) => {
      const result = JSON.stringify(row.result) ?? "";
      return {
        ...row,
        result: result.slice(0, RESULT_LIMIT),
        ...(result.length > RESULT_LIMIT && { cutFrom: result.length }),
      };
    }),
    links: [...new Set(fluff.match(/https?:\/\/[^\s)\]]+/g) ?? [])],
    seconds: Math.round((Date.now() - started) / 1000),
    reply,
  };
}

type Row =
  | Awaited<ReturnType<typeof run>>
  | (Case & {
      outcome: string;
      verdict: string;
      failed: string[];
      halt?: string;
    });
const rows: Row[] = [];
const queue = [...cases];
const startedAt = new Date().toISOString();
const directory = join(
  "output",
  "onboarding-eval",
  startedAt.replace(/[:.]/g, "-"),
);
mkdirSync(directory, { recursive: true });
const save = () =>
  writeFileSync(
    join(directory, "ledger.json"),
    JSON.stringify(
      {
        startedAt,
        portal,
        frontend: process.env.ONBOARDING_FRONTEND_SHA ?? "unknown",
        backend: process.env.ONBOARDING_BACKEND_SHA ?? "unknown",
        rows,
      },
      null,
      2,
    ),
  );
const record = (row: Row) => {
  rows.push(row);
  save();
  console.log(
    `${row.verdict} ${row.id} · ${row.outcome}${"seconds" in row ? ` · ${row.seconds}s` : ""}${row.failed.length ? ` · ${row.failed.join("; ")}` : ""}`,
  );
  return row;
};
await Promise.all(
  Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
    // A guest can only hold one turn at a time, and each worker keeps one
    // guest. A limit ends the worker: it neither waits nor signs in again.
    const cookie = await guest();
    await serial(
      queue,
      async (item) =>
        record(
          await run(item, cookie).catch((error) => ({
            ...item,
            outcome: "error",
            verdict: "not run",
            failed: [String(error).slice(0, 300)],
            // The opening message may have started a turn nobody can name.
            halt: "the previous message was not accepted",
          })),
        ),
      (item, reason) =>
        record({
          ...item,
          outcome: "skipped",
          verdict: "not run",
          failed: [reason],
        }),
    );
  }),
);
const count = (verdict: string) =>
  rows.filter((row) => row.verdict === verdict).length;
console.log(
  `${count("fail")} failed, ${count("unjudged")} replies to review, ${count("not run")} not run · ${join(directory, "ledger.json")}`,
);
process.exitCode = count("fail") || count("not run") ? 1 : 0;
