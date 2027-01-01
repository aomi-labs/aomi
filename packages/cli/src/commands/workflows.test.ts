// @vitest-environment node
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AomiApiError,
  type Aomi,
  type ScheduledThreadView,
  type Workflow,
  type WorkflowDraft,
  type WorkflowRun,
} from "@aomi-labs/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ aomi: undefined as unknown }));
vi.mock("../context", async (original) => ({
  ...(await original<typeof import("../context")>()),
  connect: async () => fake.aomi,
}));

import { main } from "../app";
import { parseAt, parseInputs, parseSchedule } from "./workflows";

const workflow: Workflow = {
  id: "wf_1",
  version: 3,
  name: "Weekly DCA",
  description: "Buys ETH.",
  files: [
    { path: "main.ts", text: 'import { cap } from "./cap";\n' },
    { path: "cap.ts", text: "export const cap = 1;\n" },
    { path: "report.md", text: "Report what I hold.\n" },
  ],
  runs: [
    {
      name: "main",
      file: "main.ts",
      about: "One buy",
      inputs: [{ name: "amount", type: "amount" }],
      packages: ["aomi/uniswap"],
      can_trade: true,
    },
    {
      name: "report",
      file: "report.md",
      about: "",
      inputs: [],
      packages: [],
      can_trade: false,
    },
  ],
  updated_at: 1,
};
const receipt = (more: Partial<WorkflowRun>): WorkflowRun => ({
  job_id: "job",
  thread_id: "job-run-1",
  name: "Weekly DCA",
  workflow_id: "wf_1",
  workflow_version: 1,
  workflow_run: null,
  parent_thread_id: null,
  kind: "script",
  permission: "ask",
  inputs: {},
  source: "manual",
  test: false,
  test_result: null,
  transactions: [],
  staged_count: 0,
  preparing_at: null,
  can_prepare_again: false,
  data: null,
  started_at: 1,
  last_active_at: 2,
  status: "processing",
  summary: null,
  steps: [],
  ...more,
});
const step = (label: string, status: string) => ({
  label,
  status,
  tool: "evm_stage_tx",
});

let dir: string;
let snapshots: WorkflowRun[];
let stored: Workflow;
const calls = {
  save: vi.fn(async (draft: WorkflowDraft) => ({
    ...workflow,
    ...draft,
    id: draft.id ?? "wf_new",
    version: (draft.version ?? 0) + 1,
  })),
  run: vi.fn(async () => ({ id: "job" })),
  remove: vi.fn(async () => ({ removed: true })),
  create: vi.fn(async () => ({ id: "sch_1", schedule_version: 5 })),
  resume: vi.fn(async () => undefined),
  prepare: vi.fn(async (id: string) => ({ id })),
  follow: vi.fn(async function* () {
    yield* snapshots;
  }),
};

beforeEach(() => {
  vi.clearAllMocks();
  dir = mkdtempSync(join(tmpdir(), "aomi-workflows-"));
  stored = workflow;
  snapshots = [];
  fake.aomi = {
    auth: { mode: "oauth" },
    workflows: {
      ...calls,
      list: async () => ({
        workflows: [stored],
        runs: [receipt({ status: "complete" })],
      }),
      runs: {
        follow: calls.follow,
        prepare: calls.prepare,
        get: async () => snapshots[0] ?? null,
      },
      schedules: {
        create: calls.create,
        get: async () => ({
          workflow_id: "wf_1",
          workflow_run: "report",
          schedule_version: 4,
          tz: "Asia/Tokyo",
        }),
        resume: calls.resume,
        list: async () =>
          [
            {
              id: "sch_1",
              schedule_version: 4,
              workflow_id: "wf_1",
              retired: null,
            },
            { workflow_id: "wf_1", retired: "completed" },
            { workflow_id: "wf_2", retired: null },
            {
              id: "job",
              workflow_id: "wf_2",
              retired: "completed",
              manual: true,
            },
          ] satisfies Partial<ScheduledThreadView>[],
      },
    },
  } as unknown as Aomi;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  process.exitCode = undefined;
});

async function cli(...argv: string[]) {
  let stdout = "";
  let stderr = "";
  const spies = [
    vi
      .spyOn(process.stdout, "write")
      .mockImplementation((chunk) => ((stdout += String(chunk)), true)),
    vi
      .spyOn(process.stderr, "write")
      .mockImplementation((chunk) => ((stderr += String(chunk)), true)),
  ];
  const code = await main(["workflows", ...argv]);
  spies.forEach((spy) => spy.mockRestore());
  return { code, stdout, stderr };
}

describe("list and show", () => {
  it("lists what is saved, then what ran", async () => {
    const { stdout } = await cli();
    expect(stdout).toMatch(/wf_1 +Weekly DCA +v3 +main, report/);
    expect(stdout).toMatch(/job-run-1 +Weekly DCA +complete/);
  });

  it("shows a run's inputs and the files", async () => {
    const { stdout } = await cli("show", "wf_1");
    expect(stdout).toContain("main.ts · prepares transactions");
    expect(stdout).toContain("--input amount (amount)");
    expect(stdout).toContain("report.md · read only");
    expect(stdout).toContain("  cap.ts");
  });
});

describe("pull and save", () => {
  it("round-trips the folder and writes the new version back", async () => {
    expect((await cli("pull", "wf_1", dir)).code).toBe(0);
    writeFileSync(join(dir, "cap.ts"), "export const cap = 2;\n");
    expect((await cli("save", dir)).stdout).toContain("wf_1 v4");
    const { updated_at: _, ...sent } = workflow;
    expect(calls.save).toHaveBeenCalledWith({
      ...sent,
      files: [
        { path: "cap.ts", text: "export const cap = 2;\n" },
        workflow.files[0],
        workflow.files[2],
      ],
    });
    const manifest = readFileSync(join(dir, "workflow.json"), "utf8");
    expect(JSON.parse(manifest)).toMatchObject({ id: "wf_1", version: 4 });
  });

  it("creates a workflow from a folder with no id", async () => {
    writeFileSync(join(dir, "report.md"), "Report.");
    writeFileSync(
      join(dir, "workflow.json"),
      JSON.stringify({ name: "New", runs: [workflow.runs[1]] }),
    );
    expect((await cli("save", dir)).stdout).toContain("wf_new v1");
    expect(calls.save.mock.calls[0]![0]).not.toHaveProperty("id");
  });

  it("names the new id when the folder cannot take it", async () => {
    writeFileSync(join(dir, "report.md"), "Report.");
    writeFileSync(
      join(dir, "workflow.json"),
      JSON.stringify({ name: "New", runs: [workflow.runs[1]] }),
      { mode: 0o444 },
    );
    const { code, stderr } = await cli("save", dir);
    expect(code).toBe(1);
    expect(stderr).toContain("Saved as wf_new v1");
  });

  it("does not overwrite a changed file without a yes", async () => {
    await cli("pull", "wf_1", dir);
    expect((await cli("pull", "wf_1", dir)).code).toBe(0);
    const file = join(dir, "cap.ts");
    writeFileSync(file, "mine");
    const refused = await cli("pull", "wf_1", dir);
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain("--yes");
    expect(readFileSync(file, "utf8")).toBe("mine");
    expect((await cli("pull", "wf_1", dir, "--yes")).code).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(workflow.files[1]!.text);
  });

  it.each(["../out.ts", "/tmp/out.ts", "a/b.ts", "..\\out.ts", "x.sh"])(
    "refuses the file path %s both ways, writing nothing",
    async (path) => {
      stored = { ...workflow, files: [{ path, text: "x" }] };
      expect((await cli("pull", "wf_1", dir)).stderr).toContain("Refused file");
      expect(existsSync(join(dir, "workflow.json"))).toBe(false);
      writeFileSync(
        join(dir, "workflow.json"),
        JSON.stringify({ name: "X", runs: [{ name: "main", file: path }] }),
      );
      expect((await cli("save", dir)).stderr).toContain("Refused file");
      expect(calls.save).not.toHaveBeenCalled();
    },
  );

  it("follows no link out of the folder", async () => {
    const outside = join(dir, "secret");
    writeFileSync(outside, "s3cret");
    await cli("pull", "wf_1", dir);
    rmSync(join(dir, "cap.ts"));
    symlinkSync(outside, join(dir, "cap.ts"));
    expect((await cli("save", dir)).stderr).toContain("it is a link");
    expect((await cli("pull", "wf_1", dir, "--yes")).code).toBe(1);
    expect(readFileSync(outside, "utf8")).toBe("s3cret");
    expect(calls.save).not.toHaveBeenCalled();
  });

  it("refuses to save over a newer version", async () => {
    await cli("pull", "wf_1", dir);
    stored = { ...workflow, version: 5 };
    expect((await cli("save", dir)).stderr).toContain("at v5 now");
    expect(calls.save).not.toHaveBeenCalled();
  });
});

describe("inputs", () => {
  it("splits at the first =, and refuses a repeat or no key", () => {
    expect(parseInputs(["a=1", "b=x=y"])).toEqual({ a: "1", b: "x=y" });
    expect(() => parseInputs(["a=1", "a=2"])).toThrow("twice");
    expect(() => parseInputs(["=1"])).toThrow("key=value");
  });

  it("names what is missing, unknown or no run", async () => {
    const run = (...more: string[]) => cli("run", "wf_1", ...more);
    expect((await run()).stderr).toContain("Missing --input amount (amount)");
    const extra = await run("--input", "amount=1", "--input", "x=1");
    expect(extra).toMatchObject({ code: 2 });
    expect(extra.stderr).toContain("no input x");
    expect((await run("--run", "zz")).stderr).toContain("main or report");
    expect(calls.run).not.toHaveBeenCalled();
  });
});

describe("run", () => {
  const start = (...more: string[]) =>
    cli("run", "wf_1", "--input", "amount=5", ...more);

  it("prints each step once and exits 0 when it ends", async () => {
    const [read, stage] = ["Read price", "Staged swap"];
    snapshots = [
      receipt({ steps: [step(read!, "ok"), step(stage!, "running")] }),
      receipt({ steps: [step(read!, "ok"), step(stage!, "ok")] }),
      receipt({
        status: "complete",
        summary: "Nothing to buy.",
        steps: [step(read!, "ok"), step(stage!, "ok")],
      }),
    ];
    const { code, stdout, stderr } = await start();
    expect(code).toBe(0);
    expect(stdout).toBe("Nothing to buy.\n");
    expect(stderr.match(/Read price/g)).toHaveLength(1);
    expect(stderr.match(/Staged swap/g)).toHaveLength(1);
    expect(calls.run).toHaveBeenCalledWith(
      "wf_1",
      expect.objectContaining({ version: 3, inputs: { amount: "5" } }),
    );
    expect(calls.follow).toHaveBeenCalledWith(
      "job",
      expect.objectContaining({ launched: true }),
    );
  });

  it("knows a step by its id when the receipt lists earlier ones", async () => {
    const [a, b] = ["Read price", "Staged swap"].map((label, i) => ({
      ...step(label, "ok"),
      tool_call_id: `call_${i}`,
    }));
    snapshots = [
      receipt({ steps: [b!] }),
      receipt({ status: "complete", steps: [a!, b!] }),
    ];
    const { stderr } = await start();
    expect(stderr.match(/Read price/g)).toHaveLength(1);
    expect(stderr.match(/Staged swap/g)).toHaveLength(1);
  });

  it("drops the pre-signing summary once it no longer holds", async () => {
    snapshots = [
      receipt({ status: "superseded", summary: "Ready to review." }),
    ];
    expect((await cli("runs", "job")).stdout).toBe("");
    snapshots = [
      receipt({
        status: "partial",
        summary: "Ready to review.",
        transactions: [{ state: "confirmed" }, { state: "failed" }] as never,
      }),
    ];
    expect((await cli("runs", "job")).stdout).toBe(
      "1 of 2 transactions confirmed\n",
    );
  });

  it("exits 4 for a run that is still moving", async () => {
    snapshots = [receipt({ status: "confirming" })];
    expect((await cli("runs", "job", "--no-follow")).code).toBe(4);
  });

  it("stops at a decision with one tx command per batch", async () => {
    const tx = (ref: string, batch: string, state: string) =>
      ({ ref, batch, state }) as NonNullable<
        WorkflowRun["transactions"]
      >[number];
    snapshots = [
      receipt({
        status: "awaiting_approval",
        transactions: [
          tx("c1", "a", "awaiting_approval"),
          tx("c2", "a", "awaiting_approval"),
          tx("c3", "b", "needs_signature"),
        ],
      }),
      receipt({ status: "confirmed" }),
    ];
    const { code, stderr } = await start();
    expect(code).toBe(3);
    expect(stderr).toContain("aomi tx approve c1");
    expect(stderr).toContain("aomi tx sign c3");
    expect(stderr).not.toContain("c2");
  });

  it("exits 1 when it fails, and when a test is blocked", async () => {
    snapshots = [
      receipt({
        status: "failed",
        summary: "No route.",
        steps: [step("Quote", "error")],
      }),
    ];
    const failed = await start();
    expect(failed.code).toBe(1);
    expect(failed.stderr).toContain("✗ Quote");
    expect(failed.stdout).toContain("No route.");
    snapshots = [
      receipt({
        status: "complete",
        test: true,
        test_result: {
          version: 1,
          digests: {},
          tested_at: 2,
          runtime: "typescript-v1",
          outcome: "simulation_blocked",
          simulated_count: 1,
          authority: "none",
          permission: "prepare",
          tools: [],
        },
      }),
    ];
    expect((await start("--test")).code).toBe(1);
  });

  it("names prepare for a run that waits to be prepared", async () => {
    snapshots = [receipt({ status: "review" })];
    const { code, stderr } = await cli("runs", "job");
    expect(code).toBe(3);
    expect(stderr).toContain("aomi workflows prepare job-run-1");
  });

  it("stops looking on Ctrl-C and leaves the run alone", async () => {
    calls.follow.mockImplementationOnce(async function* (
      ...[, options]: unknown[]
    ) {
      const { signal } = options as { signal: AbortSignal };
      yield receipt({});
      process.emit("SIGINT");
      expect(signal.aborted).toBe(true);
    } as never);
    const { code, stderr } = await start();
    expect(code).toBe(4);
    expect(stderr).toContain("aomi workflows runs job");
  });

  it("prints only the id with --no-follow, and NDJSON with --json", async () => {
    expect((await start("--no-follow")).stdout).toBe("job\n");
    expect(calls.follow).not.toHaveBeenCalled();
    snapshots = [receipt({ status: "complete", steps: [step("Read", "ok")] })];
    const { stdout } = await start("--json");
    const types = stdout
      .trim()
      .split("\n")
      .map((line) => (JSON.parse(line) as { type: string }).type);
    expect(types).toEqual(["started", "step", "run"]);
  });
});

describe("schedule", () => {
  const now = Date.parse("2026-12-29T12:00:00Z");

  it("reads a time in its zone, across daylight saving", () => {
    const at = (value: string, zone = "Europe/Budapest") =>
      new Date(parseAt(value, zone, now) * 1000).toISOString();
    expect(at("2026-12-30 08:00")).toBe("2026-12-30T07:00:00.000Z");
    expect(at("2027-07-01T08:00")).toBe("2027-07-01T06:00:00.000Z");
    expect(at("2026-12-30T08:00-05:00")).toBe("2026-12-30T13:00:00.000Z");
    expect(at("14:00")).toBe("2026-12-29T13:00:00.000Z");
    expect(at("08:00")).toBe("2026-12-30T07:00:00.000Z");
    // Clocks skip 02:00 to 03:00 on this night.
    expect(() => at("2027-03-28 02:30")).toThrow("doesn't exist");
  });

  it.each(["2026-12-01 08:00", "2027-02-30 08:00", "25:00", "tomorrow"])(
    "refuses --at %s",
    (value) => expect(() => parseAt(value, "UTC", now)).toThrow("--at takes"),
  );

  it("takes a time or a condition, each with its own flags", () => {
    const file = join(dir, "when.ts");
    writeFileSync(file, "return true;");
    expect(
      parseSchedule({ at: "08:00", every: 86_400, tz: "UTC" }, now),
    ).toEqual({
      trigger_at: Date.parse("2026-12-30T08:00:00Z") / 1000,
      recurrence_seconds: 86_400,
      tz: "UTC",
    });
    expect(parseSchedule({ when: file, summary: "ETH is low" })).toEqual({
      condition: { program: "return true;", summary: "ETH is low" },
    });
    for (const flags of [
      {},
      { at: "08:00", when: file },
      { at: "08:00", recurring: true },
      { at: "08:00", tz: "Mars/Base" },
      { when: file },
      { when: file, summary: "x", every: 60 },
      { when: join(dir, "none.ts"), summary: "x" },
    ])
      expect(() => parseSchedule(flags, now)).toThrow();
  });

  it("creates it with the run and inputs", async () => {
    const { code, stdout } = await cli(
      ...["schedule", "wf_1", "--input", "amount=5"],
      ...["--at", "08:00", "--every", "6h"],
    );
    expect(code).toBe(0);
    expect(stdout).toContain("sch_1");
    expect(stdout).toContain("every 6h");
    expect(calls.create).toHaveBeenCalledWith(
      "wf_1",
      expect.objectContaining({
        version: 3,
        run: "main",
        inputs: { amount: "5" },
        recurrence_seconds: 21_600,
      }),
    );
    const bad = await cli("schedule", "wf_1", "--at", "08:00", "--every", "6");
    expect(bad.code).toBe(2);
  });

  it.each(["run", "schedule"])(
    "validates %s inputs before login",
    async (command) => {
      fake.aomi = { auth: { mode: "guest" } };
      const args = command === "schedule" ? ["--at", "08:00"] : [];
      for (const input of [["bad"], ["x=1", "--input", "x=2"]])
        expect(
          (await cli(command, "wf_1", ...args, "--input", ...input)).code,
        ).toBe(2);
    },
  );

  it("reports invalid timing before asking for login", async () => {
    fake.aomi = { auth: { mode: "guest" } };
    for (const args of [
      [],
      ["--at", "25:00"],
      ["--at", "08:00", "--tz", "Mars/Base"],
      ["--when", "missing.ts", "--summary", "test"],
      ["--at", "bad", "--edit", "sch_1", "--version", "4"],
    ])
      expect((await cli("schedule", "wf_1", ...args)).code).toBe(2);
  });

  it("edits only the schedule version the caller saw", async () => {
    const args = ["schedule", "wf_1", "--at", "2099-01-03 08:00"];
    for (const flags of [
      ["--version", "4"],
      ["--edit", "sch_1"],
      ["--edit", "sch_1", "--version", "1.5"],
      ["--edit", "sch_1", "--version", "0"],
      ["--edit", "sch_1", "--version", "2147483648"],
    ])
      expect((await cli(...args, ...flags)).code).toBe(2);
    const stale = await cli(...args, "--edit", "sch_1", "--version", "3");
    expect(stale.stderr).toContain("Schedule changed");
    expect(calls.create).not.toHaveBeenCalled();
    const edit = ["--edit", "sch_1", "--version", "4"];
    const wrong = await cli("schedule", "wf_2", "--at", "08:00", ...edit);
    expect(wrong.stderr).toContain("different workflow");
    expect(calls.create).not.toHaveBeenCalled();
    const { stdout, code } = await cli(...args, ...edit);
    expect(code).toBe(0);
    expect(stdout).toContain("Updated sch_1 v5");
    expect(calls.create).toHaveBeenCalledWith(
      "wf_1",
      expect.objectContaining({
        version: 3,
        run: "report",
        schedule_id: "sch_1",
        schedule_version: 4,
        tz: "Asia/Tokyo",
        trigger_at: Date.parse("2099-01-02T23:00Z") / 1000,
      }),
    );
    await cli(
      ...args,
      ...edit,
      "--tz",
      "UTC",
      "--run",
      "main",
      "--input",
      "amount=5",
    );
    expect(calls.create).toHaveBeenLastCalledWith(
      "wf_1",
      expect.objectContaining({ tz: "UTC", run: "main" }),
    );
  });

  it("says where a Portal-only schedule is managed", async () => {
    calls.resume.mockRejectedValueOnce(
      new AomiApiError(403, "portal_required", "portal_required"),
    );
    const { code, stderr } = await cli("resume", "sch_1");
    expect(code).toBe(3);
    expect(stderr).toContain("/workflows/schedules");
  });
});

it("sends someone who is not signed in to aomi login", async () => {
  fake.aomi = { auth: { mode: "guest" } };
  const { code, stderr } = await cli();
  expect(code).toBe(3);
  expect(stderr).toContain("Not signed in: aomi login");
});

it("lists schedules without the workflows that ran once", async () => {
  const { stdout } = await cli("schedules", "--json");
  const rows = stdout.trim().split("\n");
  expect(rows).toHaveLength(3);
  expect(JSON.parse(rows[0]!)).toMatchObject({
    id: "sch_1",
    schedule_version: 4,
  });
  expect(stdout).not.toContain('"job"');
});

it("asks before removing, and says which schedules go too", async () => {
  expect((await cli("remove", "wf_1")).code).toBe(2);
  expect(calls.remove).not.toHaveBeenCalled();
  const { stdout } = await cli("remove", "wf_1", "--yes");
  expect(stdout).toBe("Removed Weekly DCA and cancelled 1 schedule\n");
  expect(calls.remove).toHaveBeenCalledWith("wf_1", 3);
});
