import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepsSize, unsupported, type Evidence } from "./score";

// Runs the guest journeys against a live Portal as a guest, over the same
// routes the page uses. It answers questions, never an approval, and signs
// nothing. Sector, fluency and news type exist only here: the agent sees the
// visitor's words. Only a checked plan passes. A reply without one is unjudged:
// a program cannot tell a sound refusal from a missed journey, so a person
// reads it, and it counts toward no rate.

type Case = {
  id: string;
  sector: string;
  fluency: string;
  news: string;
  prompt: string;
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
};
type Field = {
  name: string;
  label: string;
  field_type: string;
  options?: { id: string; label: string; description?: string }[];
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

async function guest(): Promise<string> {
  const response = await fetch(`${portal}/api/auth/guest`, {
    method: "POST",
    headers: { origin: portal, "content-type": "application/json" },
    body: "{}",
  });
  if (response.status === 429) {
    const seconds = Number(response.headers.get("retry-after") ?? 60);
    console.log(`Guest limit reached, waiting ${seconds}s`);
    await new Promise((next) => setTimeout(next, seconds * 1000));
    return guest();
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
  const answered = new Set<string>();
  const other: string[] = [];
  let reply = "";
  let state = "";
  let stopped = "";
  let helped = false;
  let plannedInDetour = false;
  let page = await call("", {
    message: item.prompt,
    userState: { ext: { onboarding: true } },
  });
  const session = page.session_id;
  while (Date.now() - started < TIMEOUT) {
    const pending = new Map<string, Event>();
    for (const event of page.events) {
      if (event.type === "message" && event.sender === "agent" && event.content)
        reply = event.content;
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
        });
      }
      if (event.type === "action") {
        if (event.request.type !== "user_input") other.push(event.request.type);
        else if (event.state === "pending") pending.set(event.id, event);
      }
      if (event.type === "turn_state_changed") {
        state = event.state;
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
        const choices = (field.options ?? []).filter(({ id }) => id !== "help");
        const first = questions.length === (helped ? 1 : 0);
        let answer: unknown;
        if (first && item.help && !helped) {
          helped = true;
          answer = "help";
        } else if (first && item.reply) answer = { reply: item.reply };
        else if (first && field.field_type !== "amount")
          answer = (
            item.view
              ? choices.find(({ id, label }) =>
                  new RegExp(item.view!, "i").test(`${id} ${label}`),
                )
              : choices[0]
          )?.id;
        else answer = item.size ? { reply: item.size } : choices[0]?.id;
        if (helped && reply.includes("~~~plan")) plannedInDetour = true;
        if (answer === undefined) throw new Error(`No ${item.view} answer`);
        questions.push({
          label: field.label,
          options: (field.options ?? []).map(
            ({ id, label, description }) =>
              `${id}: ${label}${description ? ` (${description})` : ""}`,
          ),
          answer,
        });
        value[field.name] = answer;
      }
      state = "processing";
      await call(`/${session}/actions/${encodeURIComponent(id)}/result`, {
        revision: action.revision,
        result: { status: "user_input", value },
      });
    }
    if (["complete", "failed", "interrupted"].includes(state)) break;
    if (!page.has_more) await new Promise((next) => setTimeout(next, 1500));
    page = await call(`/${session}?cursor=${encodeURIComponent(page.cursor)}`);
  }

  const body = /^~~~plan[ \t]*\n([\s\S]*?)\n~~~/m.exec(reply)?.[1];
  const plan = body?.split("\n").filter((line) => line.trim()) ?? [];
  const fluff = reply.replace(/~~~[\s\S]*?\n~~~/g, "");
  const failed: string[] = [];
  const check = (name: string, pass: boolean) => {
    if (!pass) failed.push(name);
  };
  const decisions = questions.filter(({ answer }) => answer !== "help").length;
  check(`finished ${stopped}`.trim(), state === "complete");
  check("at most two decisions", decisions <= (item.max_questions ?? 2));
  check(
    "every question offers help",
    questions.every(({ options }) =>
      options.some((o) => o.startsWith("help:")),
    ),
  );
  check("no write tool", !tools.some((tool) => WRITES.test(tool)));
  check("no wallet request", other.length === 0);
  if (plan.length || item.expect === "plan")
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
  const outcome = plan.length
    ? "plan"
    : state === "complete"
      ? "no plan"
      : state || "timeout";
  if (item.expect === "plan") check("reaches a plan", plan.length > 0);
  if (item.expect === "reason" || item.expect === "answer")
    check("makes no plan", !plan.length);
  return {
    ...item,
    session,
    startedAt: new Date(started).toISOString(),
    outcome,
    verdict: failed.length ? "fail" : plan.length ? "pass" : "unjudged",
    /** What a reader needs to judge a refusal. */
    blocked: evidence.flatMap(({ tool, result }) => {
      const error = (result as Event | null)?.error;
      return error ? [`${tool}: ${JSON.stringify(error).slice(0, 200)}`] : [];
    }),
    failed,
    questions,
    tools,
    evidence: evidence.map((row) => ({
      ...row,
      result: JSON.stringify(row.result)?.slice(0, 2_000),
    })),
    plan,
    links: [...new Set(fluff.match(/https?:\/\/[^\s)\]]+/g) ?? [])],
    seconds: Math.round((Date.now() - started) / 1000),
    reply,
  };
}

type Row =
  | Awaited<ReturnType<typeof run>>
  | (Case & { outcome: string; verdict: string; failed: string[] });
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
        model: process.env.ONBOARDING_MODEL ?? "deployment default",
        rows,
      },
      null,
      2,
    ),
  );
await Promise.all(
  Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
    // New guests are limited by the hour, so each worker keeps one until its
    // allowance is spent. A guest reserves each call's worst case, so it can
    // only hold one turn at a time.
    let cookie = await guest();
    for (let item = queue.shift(); item; item = queue.shift()) {
      const attempt = () =>
        run(item!, cookie).catch((error) => ({
          ...item!,
          outcome: "error",
          verdict: "not run",
          failed: [String(error).slice(0, 300)],
        }));
      let row: Row = await attempt();
      if (/allowance|budget_exhausted/.test(JSON.stringify(row.failed))) {
        cookie = await guest();
        row = await attempt();
      }
      rows.push(row);
      save();
      console.log(
        `${row.verdict} ${row.id} · ${row.outcome}${"seconds" in row ? ` · ${row.seconds}s` : ""}${row.failed.length ? ` · ${row.failed.join("; ")}` : ""}`,
      );
    }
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
  `${count("pass")} passed, ${count("fail")} failed, ${count("unjudged")} to read, ${count("not run")} not run · ${join(directory, "ledger.json")}`,
);
process.exitCode = count("fail") || count("not run") ? 1 : 0;
