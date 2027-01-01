import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  runActive,
  runNeedsDecision,
  type Aomi,
  type ScheduledThreadView,
  type ToolStep,
  type Workflow,
  type WorkflowDraft,
  type WorkflowInput,
  type WorkflowRun,
} from "@aomi-labs/client";
import { plural } from "@aomi-labs/client/trace";
import {
  CliError,
  baseUrlOf,
  confirm,
  connect,
  err,
  explained,
  json,
  localTime,
  messageOf,
  out,
  table,
  usage,
  type ConnectFlags,
} from "../context";
import { chipsOf, iconOf, plain, statusOf, stepLine, titleOf } from "../trace";
import { commitHint } from "./chat";

type Flags = ConnectFlags & { json?: boolean };
type Starting = Flags & { run?: string; input?: string[] };
type Following = Flags & { follow?: boolean };

/** Workflows belong to an account. */
async function signedIn(flags: Flags): Promise<Aomi> {
  const aomi = await connect(flags);
  if (aomi.auth.mode === "guest")
    throw new CliError("Not signed in: aomi login", 3);
  return aomi;
}

const MANIFEST = "workflow.json";
/** The server's own rule: a plain name, so no path can leave the folder. */
const FILE = /^[\w-]+\.(ts|md)$/;

/** What only the Portal may touch, and what the server says in one code. */
const refusals = (flags: Flags) => ({
  portal_required: `Automatic signing is managed in the Portal: ${baseUrlOf(flags)}/workflows/schedules`,
  schedule_time_passed: "Its time has passed; schedule it again",
  unknown_schedule: "No such schedule; see aomi workflows schedules",
  run_unavailable: "This run isn't waiting to be prepared",
  workflow_changed_or_missing: "The workflow changed meanwhile; try again",
});

async function saved(aomi: Aomi, id: string): Promise<Workflow> {
  const { workflows } = await explained(
    aomi.workflows.list({ workflowId: id }),
  );
  const found = workflows.find((workflow) => workflow.id === id);
  if (!found) throw new CliError(`No workflow ${id}; see aomi workflows`);
  return found;
}

const print = (rows: string[][]) =>
  table(rows.map((row) => row.map(plain))).forEach((line) => out(line));

const statusText = (run: { status: string }) => run.status.replaceAll("_", " ");

const printRuns = (runs: WorkflowRun[]) =>
  print([
    ["RUN", "WORKFLOW", "STATUS", "STARTED"],
    ...runs.map((run) => [
      run.thread_id,
      [run.name, run.workflow_run, run.test && "test"]
        .filter(Boolean)
        .join(" · "),
      statusText(run),
      localTime(run.started_at),
    ]),
  ]);

/** `aomi workflows`: what is saved, then what ran last. */
export async function list(flags: Flags): Promise<void> {
  const aomi = await signedIn(flags);
  const { workflows, runs } = await explained(aomi.workflows.list());
  if (flags.json) {
    workflows.forEach((item) => json({ type: "workflow", ...item }));
    return runs.forEach((item) => json({ type: "run", ...item }));
  }
  if (!workflows.length) out("No saved workflows");
  else
    print([
      ["ID", "NAME", "VERSION", "RUNS"],
      ...workflows.map((item) => [
        item.id,
        item.name,
        `v${item.version}`,
        item.runs.map((run) => run.name).join(", "),
      ]),
    ]);
  if (!runs.length) return;
  out();
  printRuns(runs.slice(0, 10));
}

/** `amount (amount)`, `side (buy | sell)`. */
const inputText = (input: WorkflowInput) =>
  `${input.name} (${input.options?.join(" | ") ?? [input.role, input.type].filter(Boolean).join(" ")})`;

export async function show(flags: Flags, id: string): Promise<void> {
  const workflow = await saved(await signedIn(flags), id);
  if (flags.json) return json(workflow);
  out(`${plain(workflow.name)}  ${workflow.id} · v${workflow.version}`);
  if (workflow.description) out(workflow.description);
  out("\nRuns");
  for (const run of workflow.runs) {
    const trades = run.can_trade ? "prepares transactions" : "read only";
    out(plain(`  ${run.name}  ${run.file} · ${trades}`));
    if (run.about) out(plain(`    ${run.about}`));
    for (const input of run.inputs)
      out(plain(`    --input ${inputText(input)}`));
  }
  out("\nFiles");
  for (const file of workflow.files) out(plain(`  ${file.path}`));
}

/** `path` in `dir`, when it is a plain name and no link out of the folder. */
function inFolder(dir: string, path: string): string {
  if (path !== MANIFEST && !FILE.test(path))
    throw new CliError(
      `Refused file ${JSON.stringify(path)}: use a plain name ending in .ts or .md, without folders`,
    );
  const full = join(dir, path);
  if (lstatSync(full, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new CliError(`Refused ${full}: it is a link`);
  return full;
}

const manifestOf = ({ id, version, name, description, runs }: Workflow) =>
  `${JSON.stringify({ id, version, name, description, runs }, null, 2)}\n`;

/** Write the workflow's folder; a file that differs is replaced after a yes. */
export async function pull(
  flags: Flags & { yes?: boolean },
  id: string,
  given?: string,
): Promise<void> {
  const workflow = await saved(await signedIn(flags), id);
  const slug = workflow.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const dir = given ?? (slug.replace(/^-|-$/g, "") || "workflow");
  const files = [
    ...workflow.files,
    { path: MANIFEST, text: manifestOf(workflow) },
  ].map(({ path, text }) => ({ path, text, full: inFolder(dir, path) }));
  const changed = files.filter(
    ({ full, text }) =>
      lstatSync(full, { throwIfNoEntry: false }) &&
      readFileSync(full, "utf8") !== text,
  );
  if (changed.length && !flags.yes) {
    const names = changed.map(({ path }) => path).join(", ");
    if (!(await confirm(`Replace ${names} in ${dir}?`)))
      throw new CliError("Nothing written");
  }
  mkdirSync(dir, { recursive: true });
  for (const { full, text } of files) writeFileSync(full, text);
  for (const name of readdirSync(dir))
    if (/\.(ts|md)$/.test(name) && !files.some(({ path }) => path === name))
      err(`${name} is not in this workflow; aomi workflows save would add it`);
  if (flags.json) return json({ dir, id, version: workflow.version });
  out(`${plain(workflow.name)} v${workflow.version} is in ${dir}`);
}

/** The folder as `save` sends it: workflow.json and every .ts and .md in it. */
export function readFolder(dir: string): WorkflowDraft {
  const path = inFolder(dir, MANIFEST);
  let manifest: Partial<Workflow> | null;
  try {
    manifest = JSON.parse(readFileSync(path, "utf8")) as Partial<Workflow>;
  } catch (error) {
    throw new CliError(`Can't read ${path}: ${messageOf(error)}`);
  }
  const { id, version, name, description = "", runs } = manifest ?? {};
  if (typeof name !== "string" || !Array.isArray(runs))
    throw new CliError(`${path} needs a name and its runs`);
  if ((id === undefined) !== (version === undefined))
    throw new CliError(`${path} needs both id and version, or neither`);
  const files = readdirSync(dir)
    .filter((file) => /\.(ts|md)$/.test(file))
    .sort()
    .map((file) => ({
      path: file,
      text: readFileSync(inFolder(dir, file), "utf8"),
    }));
  for (const run of runs) {
    inFolder(dir, String(run?.file));
    if (!files.some((file) => file.path === run.file))
      throw new CliError(`${run.name} starts ${run.file}, which isn't there`);
  }
  const draft = { name, description, files, runs };
  return id === undefined || version === undefined
    ? draft
    : { ...draft, id, version };
}

/** Create the folder's workflow, or save it as the next version. */
export async function save(flags: Flags, dir = "."): Promise<void> {
  const draft = readFolder(dir);
  const aomi = await signedIn(flags);
  if (draft.id !== undefined) {
    const { version } = await saved(aomi, draft.id);
    if (version !== draft.version)
      throw new CliError(
        `It is at v${version} now and this folder at v${draft.version}; pull it into another folder and merge`,
      );
  }
  const workflow = await explained(aomi.workflows.save(draft));
  try {
    writeFileSync(inFolder(dir, MANIFEST), manifestOf(workflow));
  } catch (error) {
    // Without its id the next save would create a second workflow.
    throw new CliError(
      `Saved as ${workflow.id} v${workflow.version}, but ${MANIFEST} could not be written (${messageOf(error)}). Set that id and version in it before saving again`,
    );
  }
  if (flags.json) return json(workflow);
  out(`Saved ${plain(workflow.name)} · ${workflow.id} v${workflow.version}`);
}

/** `--input key=value`, each named once; the value may hold more `=`. */
export function parseInputs(pairs: string[] = []): Record<string, string> {
  const inputs = new Map<string, string>();
  for (const pair of pairs) {
    const at = pair.indexOf("=");
    if (at < 1) throw usage(`--input takes key=value, not ${pair}`);
    const key = pair.slice(0, at);
    if (inputs.has(key)) throw usage(`--input ${key} is given twice`);
    inputs.set(key, pair.slice(at + 1));
  }
  return Object.fromEntries(inputs);
}

/** The named run with exactly the inputs it asks for. */
function binding(
  workflow: Workflow,
  inputs: Record<string, string>,
  name = "main",
) {
  const run = workflow.runs.find((entry) => entry.name === name);
  if (!run)
    throw usage(
      `No run ${name}; pass --run ${workflow.runs.map((entry) => entry.name).join(" or ")}`,
    );
  const missing = run.inputs.filter(({ name }) => !inputs[name]?.trim());
  if (missing.length)
    throw usage(`Missing --input ${missing.map(inputText).join(", ")}`);
  const known = new Set(run.inputs.map((input) => input.name));
  const unknown = Object.keys(inputs).filter((key) => !known.has(key));
  if (unknown.length) throw usage(`${name} has no input ${unknown.join(", ")}`);
  return { version: workflow.version, run: name, inputs };
}

/** A run's step as the chat trace draws one. */
const toolStep = (step: WorkflowRun["steps"][number]): ToolStep => ({
  id: step.tool_call_id ?? "",
  name: step.label,
  display: step.display ?? undefined,
  result: ["error", "failed", "interrupted"].includes(step.status)
    ? { error: step.detail ?? step.status }
    : undefined,
});

const stepRow = (step: ToolStep, tool?: string | null) => ({
  type: "step",
  tool: tool ?? null,
  status: statusOf(step),
  icon: iconOf(step),
  title: titleOf(step),
  chips: chipsOf(step),
});

/** What the run came to, and what the person does next. */
function finish(flags: Flags, run: WorkflowRun): void {
  if (runActive(run)) {
    process.exitCode = 4;
    return flags.json ? json({ type: "run", ...run }) : out(statusText(run));
  }
  const tested = run.test_result?.outcome;
  const waits = !run.test && (run.status === "review" || runNeedsDecision(run));
  const fine =
    ["complete", "confirmed"].includes(run.status) &&
    tested !== "failed" &&
    tested !== "simulation_blocked";
  process.exitCode = waits ? 3 : fine ? undefined : 1;
  if (flags.json) return json({ type: "run", ...run });
  err(
    plain(
      `${run.name} · ${tested ? `test: ${tested.replaceAll("_", " ")}` : statusText(run)}`,
    ),
  );
  // Written before signing, so it is no longer true once these ended.
  const stale = ["superseded", "rejected", "expired", "partial"];
  if (run.summary && !stale.includes(run.status)) out(run.summary);
  const sent = run.transactions ?? [];
  if (run.status === "partial")
    out(
      `${sent.filter(({ state }) => state === "confirmed").length} of ${sent.length} transactions confirmed`,
    );
  if (run.data != null) json(run.data, 2);
  if (run.status === "review")
    return err(
      `\nPrepare it again  aomi workflows prepare ${plain(run.thread_id)}`,
    );
  // One decision covers a batch, so its first waiting commit stands for it.
  const batches = new Set<string>();
  for (const { ref, batch, state } of run.transactions ?? []) {
    if (!["awaiting_approval", "needs_signature"].includes(state)) continue;
    if (batches.has(batch)) continue;
    batches.add(batch);
    err(commitHint({ ref, state }, Boolean(process.stderr.isTTY)));
  }
}

/** Follow until the run ends or waits for a person. Ctrl-C only stops looking. */
export async function follow(
  aomi: Aomi,
  flags: Flags,
  id: string,
  launched = false,
): Promise<void> {
  const watching = new AbortController();
  const stop = () => watching.abort();
  process.once("SIGINT", stop);
  let run: WorkflowRun | undefined;
  const printed = new Set<string | number>();
  try {
    for await (const next of aomi.workflows.runs.follow(id, {
      signal: watching.signal,
      launched,
    })) {
      run = next;
      const over = !runActive(next);
      for (const [at, row] of next.steps.entries()) {
        const key = row.tool_call_id ?? row.index ?? at;
        if (printed.has(key)) continue;
        if (row.status === "running" && !over) break;
        printed.add(key);
        const step = toolStep(row);
        if (flags.json) json(stepRow(step, row.tool));
        else err(stepLine(step, Boolean(process.stderr.isTTY)));
      }
      if (over) break;
    }
  } finally {
    process.off("SIGINT", stop);
  }
  if (run && !runActive(run)) return finish(flags, run);
  err(`Stopped following; it runs on: aomi workflows runs ${plain(id)}`);
  process.exitCode = 4;
}

const started = (flags: Following, id: string) => {
  if (flags.json) json({ type: "started", id });
  else if (flags.follow === false) out(id);
  else err(`Started ${plain(id)}`);
};

export async function run(
  flags: Starting & Following & { test?: boolean },
  id: string,
): Promise<void> {
  const inputs = parseInputs(flags.input);
  const aomi = await signedIn(flags);
  const bound = binding(await saved(aomi, id), inputs, flags.run);
  const job = await explained(
    aomi.workflows.run(id, { ...bound, test: flags.test }),
  );
  started(flags, job.id);
  if (flags.follow !== false) await follow(aomi, flags, job.id, true);
}

/** `aomi workflows runs [id]`: the last ones, or one of them. */
export async function runs(
  flags: Following & { limit?: number },
  id?: string,
): Promise<void> {
  const aomi = await signedIn(flags);
  if (id && flags.follow !== false) return explained(follow(aomi, flags, id));
  if (id) {
    const run = await explained(aomi.workflows.runs.get(id));
    if (!run) throw new CliError(`No run ${id}; see aomi workflows runs`);
    return finish(flags, run);
  }
  const { runs } = await explained(aomi.workflows.list());
  const rows = runs.slice(0, flags.limit ?? 20);
  if (flags.json) return rows.forEach((item) => json(item));
  if (!rows.length) return out("No runs yet");
  printRuns(rows);
}

export async function prepare(flags: Following, thread: string): Promise<void> {
  const aomi = await signedIn(flags);
  await explained(aomi.workflows.runs.prepare(thread), refusals(flags));
  started(flags, thread);
  if (flags.follow !== false) await follow(aomi, flags, thread);
}

const UNITS = { m: 60, h: 3600, d: 86_400, w: 604_800 };

/** `--every 6h` in seconds: m, h, d or w. */
export function parseEvery(value: string): number {
  const match = /^(\d+)([mhdw])$/.exec(value.trim());
  const seconds = match && Number(match[1]) * UNITS[match[2] as "m"];
  if (!seconds || seconds > 365 * UNITS.d)
    throw usage(`--every takes 30m, 6h, 1d or 1w (up to a year), not ${value}`);
  return seconds;
}

/** `21600` as `every 6h`. */
function everyText(seconds: number): string {
  const unit = (["w", "d", "h", "m"] as const).find(
    (name) => seconds % UNITS[name] === 0,
  );
  return `every ${unit ? `${seconds / UNITS[unit]}${unit}` : `${seconds}s`}`;
}

/** The wall clock of `zone` at `ms`, read as if it were UTC. */
function wallClock(ms: number, zone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(ms)
      .map(({ type, value }) => [type, Number(value)]),
  );
  const { year, month, day, hour, minute, second } = parts;
  return Date.UTC(year!, month! - 1, day, hour, minute, second);
}

/** Parse the clock before login. A schedule edit can supply its saved zone later. */
function clockInput(value: string, now: number) {
  const bad = usage(
    `--at takes a coming time such as 08:00, "2026-12-30 08:00" or 2026-12-30T08:00Z, not ${value}`,
  );
  const match =
    /^(?:(\d{4}-\d\d-\d\d)[ T])?(\d\d:\d\d(?::\d\d)?)(Z|[+-]\d\d:\d\d)?$/.exec(
      value.trim(),
    );
  if (!match || (match[3] && !match[1])) throw bad;
  const [, date, time, offset] = match;
  const day = date ?? new Date(now).toISOString().slice(0, 10);
  const parsed = Date.parse(`${day}T${time}${offset ?? "Z"}`);
  if (Number.isNaN(parsed) || new Date(day).toISOString().slice(0, 10) !== day)
    throw bad;
  if (offset && parsed <= now) throw bad;
  return { date, time, offset, parsed, bad };
}

export function parseAt(value: string, zone: string, now = Date.now()): number {
  const { date, time, offset, parsed, bad } = clockInput(value, now);
  if (offset) return Math.floor(parsed / 1000);
  const today = new Date(wallClock(now, zone)).toISOString().slice(0, 10);
  const wall = date ? parsed : Date.parse(`${today}T${time}Z`);
  const instant = (clock: number) => {
    // The offset at the guess can differ from the one at the answer (DST).
    let at = clock;
    for (let turn = 0; turn < 2; turn++) at -= wallClock(at, zone) - clock;
    if (wallClock(at, zone) !== clock)
      throw usage(`${value} doesn't exist in ${zone} that day`);
    return at;
  };
  let at = instant(wall);
  if (!date && at <= now) at = instant(wall + UNITS.d * 1000);
  if (at <= now) throw bad;
  return Math.floor(at / 1000);
}

export type When = {
  at?: string;
  every?: number;
  tz?: string;
  when?: string;
  summary?: string;
  recurring?: boolean;
};

/** A time or a condition, never both. */
export function parseSchedule(
  flags: When & { edit?: string },
  now = Date.now(),
) {
  if ((flags.at === undefined) === (flags.when === undefined))
    throw usage("Pass --at <time>, or --when <file.ts> with --summary");
  if (flags.at !== undefined) {
    if (flags.summary !== undefined || flags.recurring)
      throw usage("--summary and --recurring go with --when");
    if (flags.edit && flags.tz === undefined) {
      clockInput(flags.at, now);
      return;
    }
    const tz = flags.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      Intl.DateTimeFormat("en-US", { timeZone: tz });
    } catch {
      throw usage(`Unknown time zone ${tz}; use one such as Europe/Budapest`);
    }
    return {
      trigger_at: parseAt(flags.at, tz, now),
      recurrence_seconds: flags.every,
      tz,
    };
  }
  if (flags.every !== undefined || flags.tz !== undefined)
    throw usage("--every and --tz go with --at");
  if (!flags.summary?.trim())
    throw usage('--when needs --summary "what it waits for"');
  let program: string;
  try {
    program = readFileSync(flags.when!, "utf8");
  } catch (error) {
    throw usage(`Can't read ${flags.when}: ${messageOf(error)}`);
  }
  return {
    condition: {
      program,
      summary: flags.summary.trim(),
      recurring: flags.recurring,
    },
  };
}

export async function schedule(
  flags: Starting & When & { edit?: string; version?: number },
  id: string,
): Promise<void> {
  const { edit, version } = flags;
  let target;
  if (edit !== undefined || version !== undefined) {
    if (
      !edit?.trim() ||
      version === undefined ||
      !Number.isInteger(version) ||
      version < 1 ||
      version > 2_147_483_647
    )
      throw usage(
        "Pass --edit <schedule-id> and --version <schedule-version> together",
      );
    target = { schedule_id: edit, schedule_version: version };
  }
  const inputs = parseInputs(flags.input);
  const timing = parseSchedule(flags);
  const aomi = await signedIn(flags);
  const current = target
    ? await explained(
        aomi.workflows.schedules.get(target.schedule_id),
        refusals(flags),
      )
    : undefined;
  if (current) {
    if (current.workflow_id !== id)
      throw usage("The schedule belongs to a different workflow");
    if (current.schedule_version !== version)
      throw new CliError(
        "Schedule changed. Review it with aomi workflows schedules --json",
      );
  }
  const when =
    timing ??
    parseSchedule({ ...flags, edit: undefined, tz: current?.tz ?? undefined })!;
  const run = flags.run ?? current?.workflow_run ?? undefined;
  const bound = binding(await saved(aomi, id), inputs, run);
  const body = { ...bound, ...when };
  const made = await explained(
    aomi.workflows.schedules.create(id, target ? { ...body, ...target } : body),
    refusals(flags),
  );
  if (flags.json) return json(made);
  out(
    `${edit ? "Updated" : "Scheduled"} ${made.id} v${made.schedule_version} · ${
      when.condition
        ? `when ${plain(when.condition.summary)}`
        : [
            localTime(when.trigger_at),
            when.recurrence_seconds && everyText(when.recurrence_seconds),
          ]
            .filter(Boolean)
            .join(", ")
    }`,
  );
}

const timing = (item: ScheduledThreadView) =>
  item.kind === "condition"
    ? `when ${item.condition_summary ?? "its condition is true"}`
    : item.recurrence_seconds
      ? everyText(item.recurrence_seconds)
      : "once";

export async function schedules(flags: Flags): Promise<void> {
  const aomi = await signedIn(flags);
  // Running a workflow once makes one too; `aomi workflows` shows those.
  const rows = (await explained(aomi.workflows.schedules.list())).filter(
    (item) => !item.manual,
  );
  if (flags.json) return rows.forEach((item) => json(item));
  if (!rows.length) return out("No schedules");
  print([
    ["ID", "VERSION", "NAME", "WHEN", "NEXT", "STATE"],
    ...rows.map((item) => [
      item.id,
      String(item.schedule_version),
      item.intent.slice(0, 50),
      timing(item),
      item.next_run_at && !item.paused ? localTime(item.next_run_at) : "-",
      [
        item.retired?.replaceAll("_", " ") ??
          (item.paused ? "paused" : "active"),
        item.last_error,
      ]
        .filter(Boolean)
        .join(": "),
    ]),
  ]);
}

/** Pause, resume or cancel one schedule. */
export const change =
  (how: "pause" | "resume" | "remove") =>
  async (flags: Flags, id: string): Promise<void> => {
    const { schedules } = (await signedIn(flags)).workflows;
    const result = await explained<void | { deleted: boolean }>(
      schedules[how](id),
      refusals(flags),
    );
    if (result && !result.deleted)
      throw new CliError(refusals(flags).unknown_schedule);
    const state = { pause: "paused", resume: "active", remove: "cancelled" };
    if (flags.json) return json({ id, state: state[how] });
    out(`${id} is ${state[how]}`);
  };

/** Delete the workflow; its schedules go with it. */
export async function remove(
  flags: Flags & { yes?: boolean },
  id: string,
): Promise<void> {
  const aomi = await signedIn(flags);
  const [workflow, all] = await Promise.all([
    saved(aomi, id),
    explained(aomi.workflows.schedules.list()),
  ]);
  const count = all.filter(
    (item) => item.workflow_id === id && !item.retired,
  ).length;
  const name = plain(workflow.name);
  const also = count ? ` and cancel ${plural(count, "schedule")}` : "";
  if (!flags.yes && !(await confirm(`Remove ${name}${also}?`)))
    throw new CliError("Not removed");
  const result = await explained(
    aomi.workflows.remove(id, workflow.version),
    refusals(flags),
  );
  if (flags.json) return json({ ...result, schedules: count });
  out(
    `Removed ${name}${count ? ` and cancelled ${plural(count, "schedule")}` : ""}`,
  );
}
