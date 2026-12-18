import type { Display } from "../agent/types";
import { isFailedStep } from "./items";

/** `unknown`: a step with no display that reported no error. */
export type StepOutcome = "success" | "waiting" | "failed" | "unknown";

const WAITING = new Set(["awaiting_signature", "awaiting_approval", "pending"]);

/** How a step stands: an error result, else what the host's display says. */
export function stepOutcome(
  display: Display | undefined,
  result?: unknown,
): StepOutcome {
  if (isFailedStep(display, result)) return "failed";
  if (!display) return "unknown";
  const status = display.chips.find((chip) => chip.kind === "status");
  return status?.kind === "status" && WAITING.has(status.status)
    ? "waiting"
    : "success";
}
