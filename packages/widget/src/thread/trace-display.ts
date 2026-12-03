import type { Display, DisplayChip } from "@aomi-labs/client";

/**
 * How the trace shows the host's `display`: one row per step, steps sharing a
 * group key folded into one row, and the one line a burst of steps folds to.
 * Every word comes from the host; this module only picks, joins and counts.
 */

export type StepOutcome = "success" | "waiting" | "failed";

/** One step as its row shows it. */
export type StepView = {
  /** Icon key: `glyph:`, `package:`, `wallet:`, `chain:` or `token:`. */
  icon: string;
  title: string;
  /** Whose template the title is, shown on hover. */
  by?: string;
  chips: readonly DisplayChip[];
  quiet: boolean;
  done: boolean;
  outcome: StepOutcome;
  /** Absent for an event the host sent without one: a plain row. */
  display?: Display;
};

const WAITING = new Set(["awaiting_signature", "awaiting_approval", "pending"]);

const failedResult = (result: unknown): boolean => {
  if (!result || typeof result !== "object") return false;
  const record = result as Record<string, unknown>;
  return record.is_error === true || Boolean(record.error);
};

/** A step's row: the host's display, else its tool name and status. */
export function stepView(
  toolName: string,
  display: Display | undefined,
  done: boolean,
  result?: unknown,
): StepView {
  if (!display)
    return {
      icon: "glyph:tool",
      title: toolName,
      chips: [],
      quiet: false,
      done,
      outcome: done && failedResult(result) ? "failed" : "success",
    };
  const status = display.chips.find(
    (chip): chip is Extract<DisplayChip, { kind: "status" }> =>
      chip.kind === "status",
  );
  return {
    icon: display.icon,
    title: done ? display.title.done : display.title.running,
    by: display.title.by,
    chips: display.chips,
    quiet: display.quiet === true,
    done,
    outcome:
      display.result?.kind === "problem" || status?.status === "failed"
        ? "failed"
        : status && WAITING.has(status.status)
          ? "waiting"
          : "success",
    display,
  };
}

/** The icon a chip draws: its own, else what its kind stands for. A token
 * the host does not vouch for shows a warning, never a logo. */
export function chipIcon(chip: DisplayChip): string {
  switch (chip.kind) {
    case "address":
      return "glyph:warning";
    case "amount":
      return chip.vouched ? (chip.icon ?? "token:default") : "glyph:warning";
    case "token":
      return chip.icon ?? "token:default";
    case "unbound":
      return "glyph:coins";
    case "count":
      return "glyph:stack";
    default:
      return chip.icon;
  }
}

/** The chip's full text with the address it stands for, for hover. */
export function chipTitle(chip: DisplayChip): string {
  const address = "address" in chip ? chip.address : undefined;
  return address ? `${chip.label} · ${address}` : chip.label;
}

// ---------------------------------------------------------------------------
// Sums (a group's amount, the Result chip)

const MICRO = BigInt(1_000_000);
const ZERO = BigInt(0);

/** Whole tokens with at most six decimals, as micro-units. */
const micro = (amount: string): bigint | undefined => {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(amount);
  return match
    ? BigInt(match[1]!) * MICRO + BigInt((match[2] ?? "").padEnd(6, "0"))
    : undefined;
};

const fromMicro = (value: bigint): string => {
  const whole = value / MICRO;
  const fraction = (value % MICRO)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
};

type AmountChip = Extract<DisplayChip, { kind: "amount" }>;
type CountChip = Extract<DisplayChip, { kind: "count" }>;

/** The ticker an amount chip's label names after its amount. */
const ticker = (chip: AmountChip): string | undefined =>
  chip.vouched && chip.label.startsWith(`${chip.amount} `)
    ? chip.label.slice(chip.amount.length + 1)
    : undefined;

/**
 * Several chips as one: amounts of one vouched ticker summed, or counts of one
 * thing summed. Anything else does not sum.
 */
export function sumChips(
  chips: readonly DisplayChip[],
): DisplayChip | undefined {
  const [first] = chips;
  if (!first) return undefined;
  if (chips.length === 1) return first;
  if (first.kind === "amount") {
    const symbol = ticker(first);
    const amounts = chips as readonly AmountChip[];
    if (
      !symbol ||
      !amounts.every(
        (chip) => chip.kind === "amount" && ticker(chip) === symbol,
      )
    )
      return undefined;
    let total = ZERO;
    for (const chip of amounts) {
      const value = micro(chip.amount);
      if (value === undefined) return undefined;
      total += value;
    }
    const amount = fromMicro(total);
    const sameToken = amounts.every(
      (chip) => chip.chain === first.chain && chip.address === first.address,
    );
    return {
      kind: "amount",
      chain: first.chain,
      ...(sameToken && first.address ? { address: first.address } : {}),
      amount,
      label: `${amount} ${symbol}`,
      ...(first.icon ? { icon: first.icon } : {}),
      vouched: true,
    };
  }
  if (first.kind === "count") {
    const counts = chips as readonly CountChip[];
    if (!counts.every((chip) => chip.kind === "count" && chip.of === first.of))
      return undefined;
    const n = counts.reduce((total, chip) => total + chip.n, 0);
    return { kind: "count", n, of: first.of, label: `${n} ${first.of}` };
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Grouping (inside the burst's dropdown)

/** A row of an open burst: one step, or the steps one group key folds. */
export type TraceRow<S> =
  | { kind: "step"; step: S }
  | { kind: "group"; key: string; steps: S[]; view: StepView };

type Groupable = { view: StepView; groupable: boolean };

const GROUP_MIN = 3;

/** An amount chip of nothing ("0 USDT"). */
export const isZeroAmount = (chip: DisplayChip): boolean =>
  chip.kind === "amount" && micro(chip.amount) === ZERO;

const amountOf = (view: StepView): AmountChip | undefined =>
  view.chips.find((chip): chip is AmountChip => chip.kind === "amount");

/** A group row's chips: its chains (a count from three on), what it found in
 * one token, and how many members found nothing. */
export function groupChips(views: readonly StepView[]): DisplayChip[] {
  const chains = new Map<string, DisplayChip>();
  for (const view of views)
    for (const chip of view.chips)
      if (chip.kind === "chain" && !chains.has(chip.chain))
        chains.set(chip.chain, chip);
  const chips: DisplayChip[] =
    chains.size >= 3
      ? [
          {
            kind: "text",
            icon: "glyph:network",
            label: `${chains.size} chains`,
          },
        ]
      : [...chains.values()];
  const amounts = views.flatMap((view) => amountOf(view) ?? []);
  const found = amounts.filter((chip) => !isZeroAmount(chip));
  const total = amounts.length === views.length ? sumChips(found) : undefined;
  if (total) chips.push(total);
  const empty = amounts.length - found.length;
  if (empty > 0)
    chips.push({ kind: "text", icon: "glyph:wallet", label: `${empty} empty` });
  return chips.slice(0, 3);
}

/** A group's members, the ones that found something first. */
export function groupMembers<S extends { view: StepView }>(
  steps: readonly S[],
): S[] {
  const zero = (step: S) => {
    const amount = amountOf(step.view);
    return amount !== undefined && isZeroAmount(amount);
  };
  return [...steps.filter((step) => !zero(step)), ...steps.filter(zero)];
}

/**
 * Steps of one burst that share a group key fold into one row (three or more;
 * never a failed step), at the place of the first.
 */
export function groupRows<S extends Groupable>(
  steps: readonly S[],
): TraceRow<S>[] {
  const keyOf = (step: S) =>
    step.groupable && step.view.outcome !== "failed"
      ? step.view.display?.group?.key
      : undefined;
  const sizes = new Map<string, number>();
  for (const step of steps) {
    const key = keyOf(step);
    if (key) sizes.set(key, (sizes.get(key) ?? 0) + 1);
  }
  const rows: TraceRow<S>[] = [];
  const groups = new Map<string, Extract<TraceRow<S>, { kind: "group" }>>();
  for (const step of steps) {
    const key = keyOf(step);
    if (!key || (sizes.get(key) ?? 0) < GROUP_MIN) {
      rows.push({ kind: "step", step });
      continue;
    }
    const group = groups.get(key);
    if (group) group.steps.push(step);
    else {
      const row = {
        kind: "group" as const,
        key,
        steps: [step],
        view: step.view,
      };
      groups.set(key, row);
      rows.push(row);
    }
  }
  for (const group of groups.values()) {
    const views = group.steps.map((step) => step.view);
    const first = views[0]!;
    const done = views.every((view) => view.done);
    const template = done
      ? first.display!.group!.done
      : first.display!.group!.running;
    group.view = {
      icon: first.icon,
      title: template.replaceAll("{n}", String(views.length)),
      chips: groupChips(views),
      quiet: views.every((view) => view.quiet),
      done,
      outcome: views.some((view) => view.outcome === "waiting")
        ? "waiting"
        : "success",
      display: first.display,
    };
  }
  return rows;
}

const rowViews = <S extends { view: StepView }>(row: TraceRow<S>) =>
  row.kind === "group" ? row.steps.map((step) => step.view) : [row.step.view];

// ---------------------------------------------------------------------------
// The burst's line

export type LineSegment = { text: string; quiet: boolean };
export type BurstLine = { text: string; segments: LineSegment[]; icon: string };

/** Names a clause lists before it counts the rest. */
const MAX_NAMES = 3;
/** Characters the line may take before it gives up detail. */
const LIMIT = 56;

type Phrase = {
  verb: string;
  noun: string;
  owner?: string;
  /** A group's count phrase, kept whole. */
  fixed?: string;
  tier: number;
  at: number;
  icon: string;
};
type Clause = { verb: string; phrases: Phrase[]; at: number; tier: number };

const lowerFirst = (text: string) =>
  text.slice(0, 1).toLowerCase() + text.slice(1);

/** "A", "A and B", "A, B and C": no comma before "and". */
const list = (names: readonly string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const plural = (noun: string) =>
  /(s|x|z|ch|sh)$/i.test(noun)
    ? `${noun}es`
    : /[^aeiou]y$/i.test(noun)
      ? `${noun.slice(0, -1)}ies`
      : `${noun}s`;

const phraseOf = <S extends { view: StepView }>(
  row: TraceRow<S>,
  at: number,
): Phrase | undefined => {
  const view = row.kind === "group" ? row.view : row.step.view;
  const { display } = view;
  if (!display) return undefined;
  if (row.kind === "group") {
    const [verb = "", ...rest] = view.title.split(" ");
    return {
      verb,
      noun: "",
      fixed: rest.join(" "),
      tier: display.tier,
      at,
      icon: view.icon,
    };
  }
  if (display.quiet || display.absorb) return undefined;
  return {
    verb: display.phrase.verb,
    noun: display.phrase.noun,
    owner: display.phrase.owner,
    tier: display.tier,
    at,
    icon: display.icon,
  };
};

const clausesOf = (phrases: readonly Phrase[]): Clause[] => {
  const clauses = new Map<string, Clause>();
  for (const phrase of phrases) {
    const clause = clauses.get(phrase.verb);
    if (clause) clause.phrases.push(phrase);
    else
      clauses.set(phrase.verb, {
        verb: phrase.verb,
        phrases: [phrase],
        at: phrase.at,
        tier: phrase.tier,
      });
  }
  return [...clauses.values()];
};

/** What follows a clause's verb. `force` counts instead of naming;
 * `named` owners the line already said are not repeated. */
const clauseBody = (
  clause: Clause,
  force: boolean,
  named: ReadonlySet<string>,
): string => {
  const seen = new Set<string>();
  const phrases = clause.phrases.filter((phrase) => {
    const key =
      phrase.fixed !== undefined
        ? `fixed:${phrase.fixed}`
        : `${phrase.owner ?? ""}|${phrase.noun}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const own = (owner?: string) =>
    owner && !named.has(owner) ? `${owner} ` : "";
  const first = phrases[0]!;
  if (phrases.length === 1) return first.fixed ?? own(first.owner) + first.noun;
  const nouns = new Set(
    phrases.map((phrase) =>
      phrase.fixed !== undefined ? `fixed:${phrase.fixed}` : phrase.noun,
    ),
  );
  if (nouns.size === 1 && first.fixed === undefined) {
    // One thing done for several owners: "Morpho and Aave withdrawals".
    const owners = [
      ...new Set(phrases.flatMap((phrase) => phrase.owner ?? [])),
    ];
    if (owners.length <= 1) return own(owners[0]) + first.noun;
    if (!force && owners.length <= MAX_NAMES)
      return `${list(owners)} ${plural(first.noun)}`;
    return `${owners.length} ${plural(first.noun)}`;
  }
  // Different things: "Aave withdrawal and USDT swap"; an owner once.
  const items: string[] = [];
  let previous: string | undefined;
  for (const phrase of phrases) {
    if (phrase.fixed !== undefined) {
      items.push(phrase.fixed);
      continue;
    }
    items.push(
      (phrase.owner && phrase.owner !== previous ? own(phrase.owner) : "") +
        phrase.noun,
    );
    if (phrase.owner) previous = phrase.owner;
  }
  if (!force && items.length <= MAX_NAMES) return list(items);
  if (clause.tier <= 1) return `${phrases.length} transactions`;
  const shown = force ? 1 : MAX_NAMES;
  return `${items.slice(0, shown).join(", ")} +${items.length - shown}`;
};

const buildLine = (
  clauses: readonly Clause[],
  force: boolean,
): Omit<BurstLine, "icon"> => {
  const segments: LineSegment[] = [];
  const named = new Set<string>();
  [...clauses]
    .sort((a, b) => a.at - b.at)
    .forEach((clause, index) => {
      const body = clauseBody(clause, force, index ? named : new Set());
      segments.push({
        text: `${index ? ` and ${lowerFirst(clause.verb)}` : clause.verb} `,
        quiet: true,
      });
      segments.push({ text: body, quiet: false });
      for (const phrase of clause.phrases)
        if (phrase.owner && body.includes(phrase.owner))
          named.add(phrase.owner);
    });
  return { segments, text: segments.map((segment) => segment.text).join("") };
};

const isList = (clause: Clause, pattern: RegExp) =>
  pattern.test(clauseBody(clause, false, new Set()));

/**
 * The line a burst folds to: the most important steps' phrases joined (sign ›
 * stage and simulate › package actions › reads; context never), at most two
 * verbs, three names, then counts. Null when no step has a phrase.
 */
export function burstLine<S extends { view: StepView }>(
  rows: readonly TraceRow<S>[],
): BurstLine | null {
  const phrases = rows.flatMap((row, at) => phraseOf(row, at) ?? []);
  if (phrases.length === 0) return null;
  const top = Math.min(...phrases.map((phrase) => phrase.tier));
  const leading = phrases.filter((phrase) => phrase.tier === top);
  let lead = clausesOf(leading).slice(0, 2);
  // A second verb never follows a list: "A, B +2 and read C" reads badly.
  if (lead.length === 2 && isList(lead[0]!, /, | and |\+\d/))
    lead = lead.slice(0, 1);
  let extra: Clause | undefined;
  if (lead.length === 1 && !isList(lead[0]!, /, | and /)) {
    // One clause of the next tier, when it is about the same owner.
    const owners = new Set(leading.flatMap((phrase) => phrase.owner ?? []));
    const next = clausesOf(
      phrases.filter((phrase) => phrase.tier === top + 1),
    ).find((clause) => clause.verb !== lead[0]!.verb);
    if (
      next?.phrases.every((phrase) => !phrase.owner || owners.has(phrase.owner))
    )
      extra = next;
  }
  let line = buildLine(extra ? [...lead, extra] : lead, false);
  if (line.text.length > LIMIT && extra) line = buildLine(lead, false);
  if (line.text.length > LIMIT && lead.length > 1) {
    lead = lead.slice(0, 1);
    line = buildLine(lead, false);
  }
  if (line.text.length > LIMIT) line = buildLine(lead, true);
  const first = leading.reduce((a, b) => (b.at < a.at ? b : a));
  return { ...line, icon: first.icon };
}

/**
 * The one chip a folded burst shows: a problem first, then money that moves,
 * then the answer to the question. Several tokens moving, or answers that do
 * not add up, show none.
 */
export function resultChip<S extends { view: StepView }>(
  rows: readonly TraceRow<S>[],
): DisplayChip | undefined {
  const views = rows.flatMap(rowViews);
  const results = views.flatMap((view) =>
    view.display?.result && !view.display.absorb ? [view.display.result] : [],
  );
  const problem = results.find((result) => result.kind === "problem");
  if (problem) return problem.chip;
  const moved = results.filter((result) => result.kind === "moved");
  if (moved.length) return sumChips(moved.map((result) => result.chip));
  return sumChips(
    results
      .filter((result) => result.kind === "answer")
      .map((result) => result.chip),
  );
}
