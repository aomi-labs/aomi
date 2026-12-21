import { render, screen } from "@testing-library/react";
import type { WorkflowRun } from "@aomi-labs/client";
import { expect, it } from "vitest";
import { RunTrace } from "./run-trace";

it("drops a failed program that a later step made good, and keeps a last failure", () => {
  const step = (label: string, status: string, tool: string) => ({
    label,
    status,
    tool,
    display: {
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
      step("Checked balance", "ok", "get_balance"),
      step("Send failed", "error", "simulate_batch"),
    ],
  } as unknown as WorkflowRun;
  render(<RunTrace run={run} live />);
  expect(screen.queryByText("Code failed")).toBeNull();
  expect(screen.getByText("Checked balance")).toBeVisible();
  expect(screen.getByText("Send failed")).toBeVisible();
});
