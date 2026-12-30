import { expect, it } from "vitest";
import type {
  ScheduledRun,
  ScheduledThreadView,
  WorkflowRun,
} from "@aomi-labs/client";
import {
  cadence,
  reading,
  retryOf,
  runResult,
  sentence,
  shortTime,
} from "./model";

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).getTime() / 1000;

it("reads near times as distances and later ones as local days", () => {
  const now = at(21, 12);
  expect(shortTime(now + 40, now)).toBe("in 40 s");
  expect(shortTime(now - 60 * 12, now)).toBe("12 min ago");
  expect(shortTime(at(22, 8), now)).toMatch(/^Tomorrow, 0?8:00/);
  expect(shortTime(at(20, 23), now)).toMatch(/^Yesterday, /);
  expect(shortTime(at(26, 8), now)).toMatch(/26.*8:00/);
});

it("names the local time a schedule repeats at", () => {
  const trigger_at = at(21, 8);
  const every = (recurrence_seconds: number | null) =>
    cadence({ recurrence_seconds, trigger_at });
  expect(every(86_400)).toMatch(/^Every day at 0?8:00/);
  expect(every(604_800)).toMatch(/^Every Monday at 0?8:00/);
  expect(every(21_600)).toBe("Every 6 hours");
  expect(every(null)).toBe("Once");
});

it("reads a check as a value only when it is one short number", () => {
  for (const value of [
    "1,740 USDC",
    "11 gwei",
    "4.2%",
    "$1,300",
    "-0.5 ETH",
    "3",
  ])
    expect(reading(value)).toBe(value);
  for (const text of [
    "2 new proposals since Monday",
    "Gas is 11 gwei",
    "0xabc123",
    "1,740 USDC and 3 ETH",
    "4.2% on Aave, 3.9% on Morpho",
    "",
    null,
    undefined,
  ])
    expect(reading(text)).toBeUndefined();
});

const run = (overrides: Partial<ScheduledRun> & Partial<WorkflowRun>) =>
  ({
    job_id: "job",
    thread_id: "run",
    source: "schedule",
    status: "complete",
    summary: null,
    started_at: 1,
    last_active_at: 2,
    ...overrides,
  }) as WorkflowRun;

it("says what a run found, or how its transactions ended", () => {
  expect(runResult(run({ summary: "**Net worth** is $12,480" }))).toBe(
    "Net worth is $12,480",
  );
  expect(
    runResult(
      run({ status: "partial", transaction_count: 2, confirmed_count: 1 }),
    ),
  ).toBe("1 of 2 transactions confirmed");
  // Its one transaction confirmed and the rest of the run failed.
  expect(
    runResult(
      run({ status: "partial", transaction_count: 1, confirmed_count: 1 }),
    ),
  ).toBe("1 of 1 transaction confirmed");
  // Its report was written before anything was signed.
  expect(
    runResult(
      run({ status: "confirmed", summary: "Will send", transaction_count: 1 }),
    ),
  ).toBe("Transaction confirmed");
  expect(
    runResult(run({ status: "failed", summary: "Morpho did not answer" })),
  ).toBe("Morpho did not answer");
  expect(runResult(run({ status: "failed", transaction_count: 1 }))).toBe(
    "Transaction failed",
  );
  expect(runResult(run({ status: "expired" }))).toBeUndefined();
  expect(runResult(run({ status: "expired", can_prepare_again: false }))).toBe(
    "Not confirmed in time",
  );
  expect(runResult(run({ status: "expired", can_prepare_again: true }))).toBe(
    "Not signed in time",
  );
  expect(runResult(run({ status: "rejected" }))).toBeUndefined();
});

it("promises another run only when the schedule will start one", () => {
  const task = {
    id: "job",
    next_run_at: 100,
    recurrence_seconds: 60,
  } as ScheduledThreadView;
  const failed = run({ status: "failed" });
  expect(retryOf(failed, [task])).toBe(task);
  expect(retryOf(run({}), [task])).toBeUndefined();
  expect(retryOf(run({ ...failed, source: "manual" }), [task])).toBe(undefined);
  for (const stopped of [
    { paused: true },
    { retired: true },
    { next_run_at: null },
    { recurrence_seconds: null },
    { id: "other" },
  ])
    expect(
      retryOf(failed, [{ ...task, ...stopped } as ScheduledThreadView]),
    ).toBeUndefined();
});

it("ends a fragment as a sentence once", () => {
  expect(sentence("Morpho did not answer")).toBe("Morpho did not answer.");
  expect(sentence("Done.")).toBe("Done.");
  expect(sentence("Why?")).toBe("Why?");
});
