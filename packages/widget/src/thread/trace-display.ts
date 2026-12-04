import type { Display, DisplayChip } from "@aomi-labs/client";
import { isFailedResult } from "@aomi-labs/client/trace";
import { shownAmount } from "@/lib/amount";

/**
 * How the trace shows the host's `display`: one row per step, steps sharing a
 * group key folded into one row, and the one line a burst of steps folds to.
 * Every word comes from the host; this module only picks, joins and counts,
 * and adds up only what the host's chips prove can be added.
 */

/** `unknown`: a step with no display that reported no error. */
export type StepOutcome = "success" | "waiting" | "failed" | "unknown";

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

type Chip<K extends DisplayChip["kind"]> = Extract<DisplayChip, { kind: K }>;

const WAITING = new Set(["awaiting_signature", "awaiting_approval", "pending"]);

/** A step's row: the host's display, else its tool name and status. */
export function stepView(
  toolName: string,
  display: Display | undefined,
  done: boolean,
  result?: unknown,
): StepView {
  const failed = done && isFailedResult(result);
  if (!display)
    return {
      icon: "glyph:tool",
      title: toolName,
      chips: [],
      quiet: false,
      done,
      outcome: failed ? "failed" : "unknown",
    };
  const status = display.chips.find(
    (chip): chip is Chip<"status"> => chip.kind === "status",
  );
  return {
    icon: display.icon,
    title: done ? display.title.done : display.title.running,
    by: display.title.by,
    chips: display.chips,
    quiet: display.quiet === true,
    done,
    outcome:
      failed ||
      display.result?.kind === "problem" ||
      status?.status === "failed"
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

/** The chip's text: the host's label, and how many values hold it. The one
 * word the renderer sets itself: a Solana step whose cluster was not recorded
 * (`solana:unknown`) reads "Solana", naming no cluster. */
export function chipLabel(chip: DisplayChip): string {
  if (chip.kind === "chain" && chip.chain === "solana:unknown") return "Solana";
  const count =
    chip.kind === "amount" || chip.kind === "unbound" ? chip.count : undefined;
  return count && count > 1 ? `${chip.label} ×${count}` : chip.label;
}

/** The chip's full text with the address it stands for, for hover. */
export function chipTitle(chip: DisplayChip): string {
  const address = "address" in chip ? chip.address : undefined;
  return address ? `${chipLabel(chip)} · ${address}` : chipLabel(chip);
}

// ---------------------------------------------------------------------------
// Exact amounts: sums only of one asset, at a known scale

type Exact = { value: bigint; scale: number };

/** An amount chip's exact quantity (times its count), when the host knows it. */
const exactOf = (chip: Chip<"amount">): Exact | undefined => {
  if (chip.all) return undefined;
  const times = BigInt(chip.count ?? 1);
  if (
    chip.units !== undefined &&
    chip.decimals !== undefined &&
    /^\d+$/.test(chip.units)
  )
    return { value: BigInt(chip.units) * times, scale: chip.decimals };
  const whole = chip.whole && /^(\d+)(?:\.(\d+))?$/.exec(chip.whole);
  if (!whole) return undefined;
  const fraction = whole[2] ?? "";
  return {
    value: BigInt(whole[1]! + fraction) * times,
    scale: fraction.length,
  };
};

const TEN = BigInt(10);
const scaled = ({ value, scale }: Exact, to: number) =>
  value * TEN ** BigInt(to - scale);

/** Whole tokens, every digit kept. */
const wholeOf = ({ value, scale }: Exact): string => {
  const digits = value.toString().padStart(scale + 1, "0");
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, "");
  const integer = digits.slice(0, digits.length - scale);
  return fraction ? `${integer}.${fraction}` : integer;
};

/** An amount chip of exactly nothing. Only exact units or whole tokens say so. */
export const isEmptyAmount = (chip: DisplayChip): boolean => {
  if (chip.kind !== "amount") return false;
  const exact = exactOf({ ...chip, count: 1 });
  return exact !== undefined && exact.value === BigInt(0);
};

/** One vouched token as the total names it: chain, address (none for the
 * native coin), ticker and logo. No ticker, no identity. */
const tokenOf = (chip: DisplayChip) =>
  chip.kind === "amount" && chip.vouched && chip.symbol
    ? JSON.stringify([chip.chain, chip.address ?? "", chip.symbol, chip.icon])
    : undefined;

/**
 * Exact amounts of one vouched token added up, each counted as often as the
 * call holds it. Every chip must name the same token, so no chip's position
 * picks the ticker or logo. Anything not proven to add up gives nothing.
 */
export function sumChips(
  chips: readonly DisplayChip[],
): Chip<"amount"> | undefined {
  const [first] = chips;
  const token = first && tokenOf(first);
  if (!token || !chips.every((chip) => tokenOf(chip) === token))
    return undefined;
  const amounts = chips as readonly Chip<"amount">[];
  const { chain, address, icon, symbol } = amounts[0]!;
  const exact = amounts.map(exactOf);
  if (exact.some((value) => value === undefined)) return undefined;
  const scale = Math.max(...exact.map((value) => value!.scale));
  const total: Exact = {
    value: exact.reduce((sum, value) => sum + scaled(value!, scale), BigInt(0)),
    scale,
  };
  const whole = wholeOf(total);
  const amount = shownAmount(whole);
  return {
    kind: "amount",
    chain,
    ...(address ? { address } : {}),
    amount,
    whole,
    label: `${amount} ${symbol}`,
    ...(icon ? { icon } : {}),
    vouched: true,
    symbol,
  };
}

const EVM_ADDRESS = /^0x[0-9a-f]{40}$/i;

/** The wallet a read answered for, by address: EVM in one case (the host
 * keeps a supplied address's spelling), Solana as written. */
const holderOf = (view: StepView): string | undefined => {
  const address = view.chips.find(
    (chip): chip is Chip<"wallet"> => chip.kind === "wallet",
  )?.address;
  return address && EVM_ADDRESS.test(address) ? address.toLowerCase() : address;
};

/** Every view names its own holder, and no holder twice. */
const distinctHolders = (views: readonly StepView[]): boolean => {
  const holders = views.map(holderOf);
  return (
    holders.every((holder) => holder !== undefined) &&
    new Set(holders).size === holders.length
  );
};

/** What reads found, added up: only exact amounts of one asset held by
 * different wallets, measured alike (one host group key: a balance and an
 * allowance never add). Empty answers add nothing and need no asset match. */
const sumAnswers = (
  answers: readonly { view: StepView; chip: DisplayChip }[],
): DisplayChip | undefined => {
  if (answers.length === 1) return answers[0]!.chip;
  const views = answers.map((answer) => answer.view);
  const key = views[0]?.display?.group?.key;
  if (!key || views.some((view) => view.display?.group?.key !== key))
    return undefined;
  if (!distinctHolders(views)) return undefined;
  const found = answers
    .map((answer) => answer.chip)
    .filter((chip) => !isEmptyAmount(chip));
  return found.length === 1 ? found[0] : sumChips(found);
};

// ---------------------------------------------------------------------------
// Grouping (inside the burst's dropdown)

/** A row of an open burst: one step, or the steps one group key folds. */
export type TraceRow<S> =
  | { kind: "step"; step: S }
  | { kind: "group"; key: string; steps: S[]; view: StepView };

type Groupable = { view: StepView; groupable: boolean };

const GROUP_MIN = 3;
/** Package reads, host reads and context; writes and signing stay apart. */
const READ_TIER = 2;

const amountOf = (view: StepView): Chip<"amount"> | undefined =>
  view.chips.find((chip): chip is Chip<"amount"> => chip.kind === "amount");

/** A group row's chips: its chains (a count from three on), and, when the
 * members are different wallets, what they hold of one asset and how many
 * hold nothing. */
function groupChips(views: readonly StepView[]): DisplayChip[] {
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
  if (amounts.length === views.length && distinctHolders(views)) {
    const found = amounts.filter((chip) => !isEmptyAmount(chip));
    const total = found.length === 1 ? found[0] : sumChips(found);
    if (total) chips.push(total);
    const empty = amounts.length - found.length;
    if (empty > 0)
      chips.push({
        kind: "text",
        icon: "glyph:wallet",
        label: `${empty} empty`,
      });
  }
  return chips.slice(0, 3);
}

/** A group's members, the ones that found something first. */
export function groupMembers<S extends { view: StepView }>(
  steps: readonly S[],
): S[] {
  const empty = (step: S) => {
    const amount = amountOf(step.view);
    return amount !== undefined && isEmptyAmount(amount);
  };
  return [...steps.filter((step) => !empty(step)), ...steps.filter(empty)];
}

/**
 * Successful reads of one burst that share a group key fold into one row
 * (three or more), at the place of the first. Writes, failures and steps
 * waiting on someone stay their own rows.
 */
export function groupRows<S extends Groupable>(
  steps: readonly S[],
): TraceRow<S>[] {
  const keyOf = (step: S) =>
    step.groupable &&
    step.view.outcome === "success" &&
    (step.view.display?.tier ?? 0) >= READ_TIER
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
      outcome: "success",
      display: first.display,
    };
  }
  return rows;
}

const rowViews = <S extends { view: StepView }>(row: TraceRow<S>) =>
  row.kind === "group" ? row.steps.map((step) => step.view) : [row.step.view];

/** A display's refs; a payload from before refs has none. */
const refsOf = (view: StepView): readonly string[] => {
  const refs = view.display?.refs;
  return Array.isArray(refs) ? refs : [];
};

/**
 * The views that fold into another step of the burst: an approval or a passed
 * simulation whose `absorb.into` names another step's `refs` (never its own:
 * an approval of a token to itself names its own target). Never a failure,
 * and never by position: with nothing to fold into, the step stands on its
 * own. A payload from before typed targets (`absorb: "simulate"`) folds
 * nowhere.
 */
function absorbedViews(views: readonly StepView[]): Set<StepView> {
  return new Set(
    views.filter((view) => {
      const into = view.display?.absorb?.into;
      return (
        view.outcome !== "failed" &&
        Array.isArray(into) &&
        views.some(
          (other) =>
            other !== view && refsOf(other).some((ref) => into.includes(ref)),
        )
      );
    }),
  );
}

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
  /** The host's typed count when the noun is just that count. */
  count?: { n: number; of: string };
  tier: number;
  at: number;
  icon: string;
};
type Clause = { verb: string; phrases: Phrase[]; at: number; tier: number };
/** A clause's words, and whether they list more than one thing. */
type Body = { text: string; listed: boolean };

const lowerFirst = (text: string) =>
  text.slice(0, 1).toLowerCase() + text.slice(1);

/** "A", "A and B", "A, B and C": no comma before "and". */
const list = (names: readonly string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The first names, then how many more phrases there are: "A, B, C +2". */
const overflow = (names: readonly string[], shown: number, total: number) =>
  `${names.slice(0, shown).join(", ")} +${total - shown}`;

const plural = (noun: string) =>
  /(s|x|z|ch|sh)$/i.test(noun)
    ? `${noun}es`
    : /[^aeiou]y$/i.test(noun)
      ? `${noun.slice(0, -1)}ies`
      : `${noun}s`;

const phraseOf = <S extends { view: StepView }>(
  row: TraceRow<S>,
  at: number,
  absorbed: ReadonlySet<StepView>,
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
  if (display.quiet || absorbed.has(view)) return undefined;
  const count = view.chips.find(
    (chip): chip is Chip<"count"> =>
      chip.kind === "count" && chip.label === display.phrase.noun,
  );
  return {
    verb: display.phrase.verb,
    noun: display.phrase.noun,
    owner: display.phrase.owner,
    ...(count ? { count: { n: count.n, of: count.of } } : {}),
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

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The phrase already names its owner: in the noun ("SPL Token program" by
 * SPL Token, "USDT swap" by Swap) or as its verb ("Bridged" by Bridge). */
const saysOwner = ({ verb, noun, owner }: Phrase): boolean =>
  !!owner &&
  (new RegExp(`(^|\\W)${escaped(owner)}(\\W|$)`, "i").test(noun) ||
    verb.toLowerCase().startsWith(owner.toLowerCase()));

/** What follows a clause's verb. `force` names one thing and counts the
 * rest; `named` owners the line already said are not repeated. Every phrase
 * is either named or counted, so the line never hides a step. */
const clauseBody = (
  clause: Clause,
  force: boolean,
  named: ReadonlySet<string>,
): Body => {
  // Reads said twice are one read; writes and signatures are each counted.
  const phrases =
    clause.tier >= READ_TIER
      ? clause.phrases.filter(
          (phrase, index, all) =>
            all.findIndex(
              (other) =>
                other.fixed === phrase.fixed &&
                other.owner === phrase.owner &&
                other.noun === phrase.noun,
            ) === index,
        )
      : clause.phrases;
  const own = (phrase: Phrase) =>
    phrase.owner && !named.has(phrase.owner) && !saysOwner(phrase)
      ? phrase.owner
      : "";
  const shown = (names: readonly string[]) =>
    force ? 1 : Math.min(MAX_NAMES, names.length);
  const first = phrases[0]!;
  const owners = [...new Set(phrases.flatMap((phrase) => phrase.owner ?? []))];
  if (
    first.fixed === undefined &&
    first.noun !== "" &&
    owners.length > 1 &&
    owners.length === phrases.length &&
    phrases.every(
      (phrase) => phrase.fixed === undefined && phrase.noun === first.noun,
    )
  ) {
    // One thing done for several owners: "Morpho and Aave withdrawals".
    const noun = plural(first.noun);
    if (!force && owners.length <= MAX_NAMES)
      return { text: `${list(owners)} ${noun}`, listed: true };
    return {
      text: `${overflow(owners, shown(owners), owners.length)} ${noun}`,
      listed: true,
    };
  }
  // Typed counts of one thing add up: "9 transactions" + "7 transactions".
  const counts = phrases.flatMap((phrase) =>
    phrase.count && !phrase.owner && phrase.fixed === undefined
      ? [phrase.count]
      : [],
  );
  if (
    phrases.length > 1 &&
    counts.length === phrases.length &&
    counts.every((count) => count.of === counts[0]!.of)
  )
    return {
      text: `${counts.reduce((sum, count) => sum + count.n, 0)} ${counts[0]!.of}`,
      listed: false,
    };
  // Different things: "Aave withdrawal and USDT swap"; an owner once. A
  // phrase with no noun of its own is its owner's ("Prepared Jupiter").
  const items: string[] = [];
  let previous: string | undefined;
  for (const phrase of phrases) {
    const item =
      phrase.fixed ??
      ([phrase.owner !== previous ? own(phrase) : "", phrase.noun]
        .filter(Boolean)
        .join(" ") ||
        phrase.owner ||
        "");
    if (phrase.owner) previous = phrase.owner;
    if (item && !items.includes(item)) items.push(item);
  }
  if (!items.length) return { text: "", listed: false };
  if (phrases.length === 1) return { text: items[0]!, listed: false };
  if (!force && items.length === phrases.length && items.length <= MAX_NAMES)
    return { text: list(items), listed: true };
  return {
    text: overflow(items, shown(items), phrases.length),
    listed: true,
  };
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
      segments.push({ text: body.text, quiet: false });
      for (const phrase of clause.phrases)
        if (phrase.owner && body.text.includes(phrase.owner))
          named.add(phrase.owner);
    });
  return { segments, text: segments.map((segment) => segment.text).join("") };
};

const listed = (clause: Clause) => clauseBody(clause, false, new Set()).listed;

/**
 * The line a burst folds to: the most important steps' phrases joined (sign ›
 * stage and simulate › package actions › reads; context never), at most two
 * verbs, three names, then +N. Null when no step has a phrase.
 */
export function burstLine<S extends { view: StepView }>(
  rows: readonly TraceRow<S>[],
): BurstLine | null {
  const absorbed = absorbedViews(rows.flatMap(rowViews));
  const phrases = rows.flatMap((row, at) => phraseOf(row, at, absorbed) ?? []);
  if (phrases.length === 0) return null;
  const top = Math.min(...phrases.map((phrase) => phrase.tier));
  const leading = phrases.filter((phrase) => phrase.tier === top);
  let lead = clausesOf(leading).slice(0, 2);
  // A second verb never follows a list: "A, B +2 and read C" reads badly.
  if (lead.length === 2 && listed(lead[0]!)) lead = lead.slice(0, 1);
  let extra: Clause | undefined;
  if (lead.length === 1 && !listed(lead[0]!)) {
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

/** The burst's line, else a neutral count of its steps (context only, or
 * steps the host sent no display for). */
export function burstHeading<S extends { view: StepView }>(
  rows: readonly TraceRow<S>[],
): BurstLine & { neutral?: true } {
  const line = burstLine(rows);
  if (line) return line;
  const n = rows.flatMap(rowViews).length;
  const text = `${n} ${n === 1 ? "step" : "steps"}`;
  return {
    text,
    segments: [{ text, quiet: false }],
    icon: "glyph:stack",
    neutral: true,
  };
}

/**
 * The one chip a folded burst shows: a problem first (from any step, folded
 * or not), then money that moves, then the answer to the question. What does
 * not provably add up shows none.
 */
export function resultChip<S extends { view: StepView }>(
  rows: readonly TraceRow<S>[],
): DisplayChip | undefined {
  const views = rows.flatMap(rowViews);
  const problem = views.find(
    (view) => view.display?.result?.kind === "problem",
  );
  if (problem) return problem.display!.result!.chip;
  const absorbed = absorbedViews(views);
  const results = views.flatMap((view) =>
    view.display?.result && !absorbed.has(view)
      ? [{ view, ...view.display.result }]
      : [],
  );
  const moved = results.filter((result) => result.kind === "moved");
  if (moved.length)
    return moved.length === 1
      ? moved[0]!.chip
      : sumChips(moved.map((result) => result.chip));
  return sumAnswers(results.filter((result) => result.kind === "answer"));
}
