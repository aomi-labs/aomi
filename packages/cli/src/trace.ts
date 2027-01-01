import type { ToolStep } from "@aomi-labs/client";
import {
  namedDisplay,
  stepOutcome,
  unopenedWallet,
  type StepOutcome,
} from "@aomi-labs/client/trace";

/** How a finished step ended: an error result, else the host's display. */
export const statusOf = (step: ToolStep): StepOutcome =>
  stepOutcome(step.display, step.result);

export const GLYPHS: Record<StepOutcome, string> = {
  success: "✓",
  waiting: "◐",
  failed: "✗",
  unknown: "·",
};

/** A status glyph in its terminal colour. */
export const statusGlyph = (status: StepOutcome): string =>
  status === "success"
    ? paint.green(GLYPHS.success)
    : status === "waiting"
      ? paint.yellow(GLYPHS.waiting)
      : status === "failed"
        ? paint.red(GLYPHS.failed)
        : paint.dim(GLYPHS.unknown);

const ESC = "\u001b[";
export const paint = {
  dim: (text: string) => `${ESC}2m${text}${ESC}22m`,
  bold: (text: string) => `${ESC}1m${text}${ESC}22m`,
  yellow: (text: string) => `${ESC}33m${text}${ESC}39m`,
  green: (text: string) => `${ESC}32m${text}${ESC}39m`,
  red: (text: string) => `${ESC}31m${text}${ESC}39m`,
  cyan: (text: string) => `${ESC}36m${text}${ESC}39m`,
  italic: (text: string) => `${ESC}3m${text}${ESC}23m`,
  underline: (text: string) => `${ESC}4m${text}${ESC}24m`,
  strike: (text: string) => `${ESC}9m${text}${ESC}29m`,
};

const CONTROL =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]+/gu;

/** Text from a package, a token or a message, with nothing a terminal acts on. */
export const plain = (text: string) => text.replace(CONTROL, " ");

/** The same, its lines and tabs kept. */
export const plainText = (text: string) =>
  text.replace(CONTROL, (run) => run.replace(/[^\n\t]/gu, " "));

const unopened = ({ display, result }: ToolStep) =>
  display && unopenedWallet(display, result);

/** The host's title for a finished step, else its tool name. */
export const titleOf = (step: ToolStep) =>
  plain(
    unopened(step)?.title ??
      (step.display &&
        namedDisplay(
          step.name,
          step.display,
          stepOutcome(step.display, step.result) === "failed",
        ).title.done) ??
      step.name,
  );

export const iconOf = (step: ToolStep) => step.display?.icon ?? "glyph:tool";

export const chipsOf = (step: ToolStep) =>
  plain(
    (unopened(step)?.chips ?? step.display?.chips ?? [])
      .map((chip) => chip.label)
      .join(" · "),
  );

/** One step as one line: `✓ Simulated 2 transactions  Base · 2 transactions`. */
export function stepLine(step: ToolStep, color: boolean): string {
  const status = statusOf(step);
  const line =
    `${GLYPHS[status]} ${titleOf(step).padEnd(21)} ${chipsOf(step)}`.trimEnd();
  if (!color) return line;
  return status === "waiting"
    ? paint.yellow(line)
    : status === "failed"
      ? paint.red(line)
      : paint.dim(line);
}
