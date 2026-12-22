import type { ToolStep } from "@aomi-labs/client";
import { stepOutcome, type StepOutcome } from "@aomi-labs/client/trace";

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
// Use RGB only when the terminal reports both truecolor and a known
// background. Otherwise let the user's ANSI palette handle contrast.
const background = process.stdout.hasColors?.(1 << 24)
  ? process.env.COLORFGBG?.split(";").at(-1)
  : undefined;
const light = background === "7" || background === "15";
const dark = background === "0" || background === "8";

function foreground(day: string, night: string, ansi: number) {
  const code = light || dark ? `38;2;${light ? day : night}` : ansi;
  return (text: string) => `${ESC}${code}m${text}${ESC}39m`;
}

const wordmark = foreground("35;61;105", "250;246;238", 39);
export const paint = {
  brand: (text: string) => wordmark(paint.bold(text)),
  accent: foreground("35;61;105", "130;181;209", 36),
  dim: light || dark
    ? foreground("92;82;87", "196;184;184", 39)
    : (text: string) => `${ESC}2m${text}${ESC}22m`,
  bold: (text: string) => `${ESC}1m${text}${ESC}22m`,
  yellow: foreground("128;74;8", "242;191;115", 33),
  green: foreground("20;99;68", "121;219;175", 32),
  red: foreground("159;45;67", "255;153;166", 31),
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

/** The host's title for a finished step, else its tool name. */
export const titleOf = (step: ToolStep) =>
  plain(step.display?.title.done ?? step.name);

export const iconOf = (step: ToolStep) => step.display?.icon ?? "glyph:tool";

export const chipsOf = (step: ToolStep) =>
  plain((step.display?.chips ?? []).map((chip) => chip.label).join(" · "));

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
