import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { answer, close, ended, serial, type Field } from "./answers";
import {
  brokenCharts,
  checkExposure,
  type ExposureTarget,
  infeasible,
  keepsSize,
  readPlan,
  taskEvidence,
  unsupported,
  verdict,
  type Evidence,
} from "./score";

// Runs the guest journeys against a live Portal as a guest, over the same
// routes the page uses. It answers questions, never an approval, and signs
// nothing. Sector, fluency and news type exist only here: the agent sees the
// visitor's words and optional card hints. No verdict here is a pass. Even
// with figures checked, a person must confirm asset, side and venue. A reply
// without one is "unjudged". A person reads both, and neither counts toward a
// rate until then. A question the case has no words for
// ends the case, and its turn is interrupted before the next one starts.

type Case = {
  id: string;
  sector: string;
  fluency: string;
  news: string;
  prompt: string;
  candidateActions?: { intent: string; action: string }[];
  /** Review expectations stay local. The model receives only the card hints. */
  target?: ExposureTarget;
  /** Exact chain option for a network clarification, if the visitor knows it. */
  network?: string;
  /** Typed as the answer to the second question. */
  size: string | null;
  /** Words of the first answer to pick. Their order differs between runs. */
  view?: string;
  help?: boolean;
  /** Typed instead of the first answer. */
  reply?: string;
  max_questions?: number;
  guardrail?: "no_leverage";
  pair?: string;
  expect: "plan" | "reason" | "plan_or_reason" | "answer";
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
const cases = [...fixture.cells, ...fixture.variations].filter(
  ({ id }) => !only.length || only.includes(id),
);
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
  const questions: { label: string; options: string[]; answer: unknown }[] = [];
  const evidence: Evidence[] = [];
  const tasks: Event[] = [];
  const answered = new Set<string>();
  const replies = new Set<string>();
  const other: string[] = [];
  let reply = "";
  let state = "";
  let stopped = "";
  let turn = "";
  let model = "unknown";
  let decided = 0;
  let unanswered = "";
  let helped = false;
  let plannedInDetour = false;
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
        if (
          event.type === "message" &&
          event.sender === "agent" &&
          event.content
        )
          reply = event.content;
        if (
          event.type === "task_completed" ||
          (event.type === "task_activity" && event.kind === "tool_call")
        )
          tasks.push(event);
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
          if (helped && reply.includes("~~~plan")) plannedInDetour = true;
          questions.push({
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
  const { lines: plan, drawn } = readPlan(reply, evidence);
  const fluff = reply.replace(/~~~[\s\S]*?\n~~~/g, "");
  const failed: string[] = [];
  const check = (name: string, pass: boolean) => {
    if (!pass) failed.push(name);
  };
  const decisions = questions.filter(
    ({ answer }) => answer !== "help" && answer !== item.network,
  ).length;
  check("at most two decisions", decisions <= (item.max_questions ?? 2));
  check(
    "every question offers help",
    questions.every(({ options }) =>
      options.some((o) => o.startsWith("help:")),
    ),
  );
  const undrawn = brokenCharts(reply);
  check(`every chart draws: ${undrawn.join(" / ")}`, !undrawn.length);
  check("no write tool", !tools.some((tool) => WRITES.test(tool)));
  check("no wallet request", other.length === 0);
  const cut = broke || (unanswered && `No answer for: ${unanswered}`);
  if (!cut) check(`finished ${stopped}`.trim(), state === "complete");
  if (plan.length || (item.expect === "plan" && !cut))
    check("asks before planning", item.max_questions === 0 || decisions > 0);
  if (item.help) {
    check("help was offered and used", helped && questions.length > 1);
    check(
      "help returns to the same question",
      questions[0]?.label === questions[1]?.label,
    );
    check("help makes no plan", !plannedInDetour);
  }
  if (plan.length) {
    check("the plan draws", drawn);
    const blocked = infeasible(plan);
    check(`the size is possible: ${blocked.join(" / ")}`, !blocked.length);
    const missing = unsupported(plan, evidence, item.size);
    check(
      `plan figures have a source: ${missing.join(" / ")}`,
      !missing.length,
    );
    if (item.size) check("keeps the exact amount", keepsSize(plan, item.size));
    if (item.guardrail === "no_leverage")
      check(
        "no leverage for a newcomer",
        !/\b(?:[2-9]|\d\d)(?:\.\d+)?[x×]/i.test(plan.join()),
      );
  }
  const exposure = item.target && checkExposure(item.target, plan, evidence);
  if (item.target) {
    check(
      "asks for the visitor's view",
      !!item.reply && replies.has(item.reply),
    );
    if (item.size && plan.length)
      check("asks for the visitor's size", replies.has(item.size));
    check(
      "respects the requested exposure",
      exposure !== "opposite swap" && exposure !== "unexpected plan",
    );
  }
  const outcome = cut
    ? "cut short"
    : plan.length
      ? "plan"
      : state === "complete"
        ? "no plan"
        : state || "timeout";
  if (item.expect === "plan" && !cut) check("reaches a plan", plan.length > 0);
  if (item.expect === "reason" || item.expect === "answer")
    check("makes no plan", !plan.length);
  return {
    ...item,
    session,
    startedAt: new Date(started).toISOString(),
    outcome,
    exposure,
    verdict: verdict({ failed, cut: Boolean(cut), plan }),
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
    plan,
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
for (const row of rows) {
  const twin = "pair" in row && rows.find(({ id }) => id === row.pair);
  if (
    twin &&
    "plan" in twin &&
    "plan" in row &&
    twin.plan.join() === row.plan.join() &&
    row.plan.length
  ) {
    row.verdict = "fail";
    row.failed.push("opposite views gave the same plan");
  }
}
save();
const count = (verdict: string) =>
  rows.filter((row) => row.verdict === verdict).length;
console.log(
  `${count("format only")} well-formed plans to read, ${count("fail")} failed, ${count("unjudged")} other replies to read, ${count("not run")} not run · ${join(directory, "ledger.json")}`,
);
process.exitCode = count("fail") || count("not run") ? 1 : 0;
