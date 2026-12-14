import type { Display, DisplayChip } from "../agent/types";
import { isFailedResult } from "./items";

/** `unknown`: a step with no display that reported no error. */
export type StepOutcome = "success" | "waiting" | "failed" | "unknown";

const WAITING = new Set(["awaiting_signature", "awaiting_approval", "pending"]);

/** How a step stands: an error result, else what the host's display says. */
export function stepOutcome(
  display: Display | undefined,
  result?: unknown,
): StepOutcome {
  if (isFailedResult(result)) return "failed";
  if (!display) return "unknown";
  const status = display.chips.find((chip) => chip.kind === "status");
  if (
    display.result?.kind === "problem" ||
    (status?.kind === "status" && status.status === "failed")
  )
    return "failed";
  return status?.kind === "status" && WAITING.has(status.status)
    ? "waiting"
    : "success";
}

/** A chip's text: the host's label, and how many values hold it. */
export function chipText(chip: DisplayChip): string {
  const count =
    chip.kind === "amount" || chip.kind === "unbound" ? chip.count : undefined;
  return count && count > 1 ? `${chip.label} ×${count}` : chip.label;
}
