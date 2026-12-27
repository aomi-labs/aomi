import { replyFacts } from "../../../packages/client/src/references";
import { parseChart } from "../../../packages/client/src/trace/chart";
import {
  plainReplyLabels,
  planRows,
} from "../../../packages/client/src/trace/plan";

export type Evidence = {
  tool: string;
  at: string;
  input: unknown;
  result: unknown;
  /** Its updates share one call. The last is the one the page keeps. */
  call?: string;
  /** What the host lets the reply name from this result. */
  display?: unknown;
};
export type Quantity = { amount: number; places: number; unit: string };

const DOLLARS = new Set(["$", "USD", "USDC", "USDT"]);

/** Every number in a line with the unit written beside it. "$70" is not "$7". */
export const quantities = (line: string): Quantity[] =>
  [
    ...line.matchAll(
      /(?<![\w.])(\$?)\s*(\d[\d,]*(?:\.(\d+))?)\s*(%|¢|[x×]\b|\p{L}[\p{L}\d]*)?/gu,
    ),
  ].map(([, dollar, digits, places = "", after = ""]) => ({
    amount: Number(digits!.replaceAll(",", "")),
    places: places.length,
    unit: dollar || after.toUpperCase(),
  }));

const value = (row: string) => row.split("|")[1] ?? "";

/** Whether the plan's own rows state exactly this size in dollars. */
export const keepsSize = (plan: readonly string[], size: string) => {
  const [wanted] = quantities(size);
  return plan.some((row) =>
    quantities(value(row)).some(
      ({ amount, unit }) => amount === wanted?.amount && DOLLARS.has(unit),
    ),
  );
};

const KEYS: Record<string, RegExp> = {
  $: /usd|price|value|cost|fee/i,
  "%": /ap[ry]|pct|percent|rate|yield|change|impact|slippage/i,
  "¢": /price|bid|ask|odds|prob/i,
};

/** Whether one field of a tool result holds the quantity in the same unit. */
function holds(result: unknown, want: Quantity): boolean {
  const scales = want.unit === "%" || want.unit === "¢" ? [1, 100] : [1];
  const equal = (number: unknown) =>
    number !== "" &&
    scales.some(
      (scale) =>
        Math.abs(Math.abs(Number(number) * scale) - want.amount) <=
        0.5 * 10 ** -want.places + 1e-12,
    );
  const visit = (node: unknown, key: string, named: boolean): boolean => {
    if (Array.isArray(node))
      return node.some((item) => visit(item, key, named));
    if (typeof node === "object" && node !== null) {
      const here =
        named ||
        Object.values(node).some(
          (field) =>
            typeof field === "string" && field.toUpperCase() === want.unit,
        );
      return Object.entries(node).some(([name, field]) =>
        visit(field, name, here),
      );
    }
    if (typeof node !== "number" && typeof node !== "string") return false;
    const written = quantities(String(node)).filter(
      ({ unit }) => unit === want.unit,
    );
    if (written.length) return written.some(({ amount }) => equal(amount));
    return equal(node) && (KEYS[want.unit]?.test(key) ?? named);
  };
  return visit(result, "", false);
}

/**
 * These two read a plan's form: its amount is the visitor's, and each number
 * appears in some result with that unit. They do not read its asset, side,
 * venue or network, so a well-formed plan can still be wrong.
 *
 * The plan rows with a quantity that has no unit or that no result holds. */
export const unsupported = (
  plan: readonly string[],
  evidence: readonly Evidence[],
  size: string | null,
): string[] =>
  plan.filter((row) =>
    quantities(value(row)).some((want) => {
      if (
        size &&
        DOLLARS.has(want.unit) &&
        quantities(size)[0]?.amount === want.amount
      )
        return false;
      return !want.unit || !evidence.some(({ result }) => holds(result, want));
    }),
  );

/**
 * The chart fences the page would show as "Chart unavailable". One that names a
 * saved value is left out: only the page can resolve it.
 */
export const brokenCharts = (reply: string): string[] =>
  [...reply.matchAll(/^(~~~|```)(chart\b.*)\n([\s\S]*?)^\1/gm)]
    .filter(
      ([, , language, body]) =>
        !/\bout:/.test(language! + body!) &&
        !parseChart(language!, body!, () => undefined),
    )
    .map(([, , language]) => language!);

/**
 * The reply's plan as the page reads it: tool references named, then the
 * page's own parser. `drawn` is false when the page would show no cards. The
 * lines keep every digit, so figures are checked against results before a card
 * shortens them.
 */
export const readPlan = (reply: string, evidence: readonly Evidence[]) => {
  const body = /^~~~plan[ \t]*\n([\s\S]*?)\n~~~/m.exec(reply)?.[1] ?? "";
  const calls = new Map<unknown, unknown>();
  for (const row of evidence)
    if (row.display) calls.set(row.call ?? row, row.display);
  const facts = replyFacts(
    [...calls.values()].map((display) => ({ type: "tool-call", display })),
  );
  return {
    lines: plainReplyLabels(body, facts)
      .split("\n")
      .filter((line) => line.trim()),
    drawn: planRows(body, facts).length > 0,
  };
};

/** Rows that call their own size too small. That is a reason, not a plan. */
export const infeasible = (plan: readonly string[]): string[] =>
  plan.filter((row) =>
    /\b(?:below|under|less than|short of)\b[^|]*\bminimum\b|\btoo small\b|\bnot (?:currently )?(?:possible|achievable|tradable)\b/i.test(
      row,
    ),
  );

/** What a program can say. A person judges the rest; nothing here passes. */
export const verdict = (run: {
  failed: readonly string[];
  cut: boolean;
  plan: readonly string[];
}) =>
  run.failed.length
    ? "fail"
    : run.cut
      ? "not run"
      : run.plan.length
        ? "format only"
        : "unjudged";
