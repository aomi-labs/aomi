import { render, screen } from "@testing-library/react";
import type { WorkflowRun } from "@aomi-labs/client";
import { expect, it } from "vitest";
import { RunTrace } from "./run-trace";

it("keeps failed runs and reads when a later lookup succeeds", () => {
  const step = (label: string, status: string, tool: string, tier = 1) => ({
    label,
    status,
    tool,
    display: {
      tier,
      icon: "glyph:tool",
      title: { done: label, running: label },
      chips: [],
    },
  });
  const run = {
    thread_id: "run",
    started_at: 1,
    last_active_at: 5,
    steps: [
      step("Code failed", "error", "run_code"),
      step("Lookup failed", "error", "evm_call", 3),
      step("Checked balance", "ok", "get_balance"),
      step("Send failed", "error", "simulate_batch"),
    ],
  } as unknown as WorkflowRun;
  render(<RunTrace run={run} live />);
  expect(screen.queryByText("Code failed")).toBeNull();
  expect(screen.getByText("3 steps")).toBeVisible();
  expect(screen.getByText("Lookup failed")).toBeVisible();
  expect(screen.getByText("Checked balance")).toBeVisible();
  expect(screen.getByText("Send failed")).toBeVisible();
});
