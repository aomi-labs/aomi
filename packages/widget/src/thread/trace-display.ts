import type { Display, DisplayChip } from "@aomi-labs/client";
import {
  chipText,
  stepOutcome,
  type StepOutcome,
} from "@aomi-labs/client/trace";
import { groupedExact, shownAmount } from "@/lib/amount";
import type { TokenMark } from "./trace-icons";

/**
 * How the trace shows the host's `display`: one row per step, steps sharing a
 * group key folded into one row, and the one line a burst of steps folds to.
 * Every word comes from the host; this module only picks, joins and counts,
 * and adds up only what the host's chips prove can be added.
 */

/** What a step moved: what leaves (`chip`) and what arrives (`received`). */
export type Moved = { chip: DisplayChip; received?: DisplayChip };

/** One step as its row shows it. */
export type StepView = {
  /** Icon key: the host's kind of action (`glyph:`), or the trace's own. */
  icon: string;
  title: string;
  chips: readonly DisplayChip[];
  quiet: boolean;
  done: boolean;
  outcome: StepOutcome;
  /** Absent for an event the host sent without one: a plain row. */
  display?: Display;
  /** The money a passed simulation folded into this step moves. */
  moved?: Moved;
};

type Chip<K extends DisplayChip["kind"]> = Extract<DisplayChip, { kind: K }>;

/** A step's row: the host's display, else its tool name and status. */
export function stepView(
  toolName: string,
  display: Display | undefined,
  done: boolean,
  result?: unknown,
): StepView {
  const outcome = stepOutcome(display, done ? result : undefined);
  if (!display)
    return {
      icon: "glyph:tool",
      title: toolName,
      chips: [],
      quiet: false,
      done,
      outcome,
    };
  return {
    icon: display.icon,
    title: done ? display.title.done : display.title.running,
    chips: display.chips,
    quiet: display.quiet === true,
    done,
    outcome,
    display,
  };
}

/** The icon a chip draws: its own, the warning for a token whose claimed
 * symbol copies a vouched one, coins for an unbound amount; none for a count
 * (a pile of tokens draws its marks instead). */
export function chipIcon(chip: DisplayChip): string | undefined {
  switch (chip.kind) {
    case "unbound":
      return "glyph:coins";
    case "count":
      return undefined;
    case "token":
      return chip.lookalike ? "glyph:warning" : chip.icon;
    default:
      return chip.icon;
  }
}

/** What a chip's token mark draws besides its key: a vouched token's badge
 * (a receipt or bridged copy's own mark beside the underlying's), and the
 * ticker the host sends, which the generic disc shows when there is no mark
 * (never a lookalike's copied ticker). */
export function chipMark(chip: DisplayChip): TokenMark {
  if (chip.kind === "token")
    return {
      badge: chip.badge,
      symbol: chip.lookalike ? undefined : chip.label,
    };
  if (chip.kind === "amount")
    return {
      badge: chip.vouched ? chip.badge : undefined,
      symbol: chip.symbol,
    };
  return {};
}

/** The chip's text: the host's label, and how many values hold it. The one
 * word the renderer sets itself: a Solana step whose cluster was not recorded
 * (`solana:unknown`) reads "Solana", naming no cluster. */
export function chipLabel(chip: DisplayChip): string {
  if (chip.kind === "chain" && chip.chain === "solana:unknown") return "Solana";
  return chipText(chip);
}

/** How the host signs money that moves: `+` arriving, `−` leaving. */
const signOf = (chip: Chip<"amount">): string =>
  chip.direction === "in" ? "+" : chip.direction === "out" ? "−" : "";

/** An amount chip's exact value, grouped (whole tokens, else base units),
 * with its count; a tap on the chip shows it. Absent for other kinds. */
export function chipExact(chip: DisplayChip): string | undefined {
  if (chip.kind !== "amount" && chip.kind !== "unbound") return undefined;
  const value = chip.whole ?? (chip.units && `${chip.units} raw`);
  if (!value) return undefined;
  const symbol = chip.kind === "amount" ? chip.symbol : undefined;
  const sign = chip.kind === "amount" ? signOf(chip) : "";
  const count = chip.count && chip.count > 1 ? `×${chip.count}` : undefined;
  return groupedExact([sign + value, symbol, count].filter(Boolean).join(" "));
}

/** The chip's hover: its exact value (else its label), the contract's own
 * name, then the address it stands for. */
export function chipTitle(chip: DisplayChip): string {
  return [
    chipExact(chip) ?? chipLabel(chip),
    chip.kind === "contract" ? chip.name : undefined,
    "address" in chip ? chip.address : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

const EVM_ADDRESS = /^0x[0-9a-f]{40}$/i;

/** What a chip names (kind, label, chain, address): equal keys, same chip.
 * An EVM address in one case (the host keeps a supplied spelling), Solana's
 * as written. */
export const chipKey = (chip: DisplayChip): string => {
  const address = "address" in chip ? (chip.address ?? "") : "";
  return [
    chip.kind,
    chip.label,
    "chain" in chip ? chip.chain : "",
    EVM_ADDRESS.test(address) ? address.toLowerCase() : address,
  ].join("|");
};

/** A step's status in the host's words ("Not sent", "Reverted"), if any. */
export const statusLabel = (view: StepView): string | undefined =>
  view.chips.find((chip) => chip.kind === "status")?.label;

/** A burst's failed steps counted: "2 failed", or the host's own word when
 * every one says the same ("1 not sent"), so a commit that never reached the
 * wallet is not called failed. */
export function failedTally(views: readonly StepView[]): string | undefined {
  const failed = views.filter((view) => view.outcome === "failed");
  if (!failed.length) return undefined;
  const labels = new Set(failed.map(statusLabel));
  const [label] = labels;
  const word = labels.size === 1 && label ? label.toLowerCase() : "failed";
  return `${failed.length} ${word}`;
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
 * native coin), ticker, logo and which way it moves (money in never adds to
 * money out). No ticker, no identity. */
const tokenOf = (chip: DisplayChip) =>
  chip.kind === "amount" && chip.vouched && chip.symbol
    ? JSON.stringify([
        chip.chain,
        chip.address ?? "",
        chip.symbol,
        chip.icon,
        chip.direction ?? "",
      ])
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
  const { chain, address, icon, symbol, direction } = amounts[0]!;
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
    label: `${signOf(amounts[0]!)}${amount} ${symbol}`,
    icon,
    vouched: true,
    symbol,
    ...(direction ? { direction } : {}),
  };
}

/** A quantity or a status: what a row found, not what it was about. */
const isFound = (chip: DisplayChip) =>
  chip.kind === "amount" || chip.kind === "unbound" || chip.kind === "status";

/** What a read was about (its chain, target and subject), as one key. */
const subjectOf = (view: StepView): string =>
  view.chips
    .filter((chip) => !isFound(chip))
    .map(chipKey)
    .join("\u0000");

/** No two views are about the same thing, so their answers never count one
 * holding twice. */
const distinctSubjects = (views: readonly StepView[]): boolean =>
  new Set(views.map(subjectOf)).size === views.length;

/** What non-empty amounts add up to: one passes as is, more must sum. */
const totalOf = (chips: readonly DisplayChip[]): DisplayChip | undefined => {
  const found = chips.filter((chip) => !isEmptyAmount(chip));
  return found.length === 1 ? found[0] : sumChips(found);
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
  if (!distinctSubjects(views)) return undefined;
  return totalOf(answers.map((answer) => answer.chip));
};

// ---------------------------------------------------------------------------
// Grouping (inside the burst's dropdown)

/** A row of an open burst: one step, or the steps one group key folds. */
export type TraceRow<S> =
  | { kind: "step"; step: S }
  | { kind: "group"; key: string; steps: S[]; view: StepView };

type Groupable = { view: StepView; groupable: boolean };

/** Identical rows from two on fold. */
const GROUP_MIN = 2;
/** Package reads, host reads and context; writes and signing stay apart. */
const READ_TIER = 2;

const amountOf = (view: StepView): Chip<"amount"> | undefined =>
  view.chips.find((chip): chip is Chip<"amount"> => chip.kind === "amount");

/** A group row's chips: what every member shares (chain, target), and what
 * they hold of one token when each is about a different subject. */
function groupChips(views: readonly StepView[]): DisplayChip[] {
  const shared = views[0]!.chips.filter(
    (chip) =>
      !isFound(chip) &&
      views.every((view) =>
        view.chips.some((other) => chipKey(other) === chipKey(chip)),
      ),
  );
  const amounts = views.flatMap((view) => amountOf(view) ?? []);
  const total =
    amounts.length === views.length && distinctSubjects(views)
      ? totalOf(amounts)
      : undefined;
  return total ? [...shared, total] : shared;
}

/** A member's own chips: what the group row's shared chips do not already
 * say (its subject and amount). */
export const memberChips = (member: StepView, group: StepView) => {
  const said = new Set(
    group.chips.filter((chip) => !isFound(chip)).map(chipKey),
  );
  return member.chips.filter((chip) => !said.has(chipKey(chip)));
};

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

/** The row a run of identical steps folds to: the host's group title. */
function groupOf<S extends Groupable>(
  key: string,
  steps: S[],
): Extract<TraceRow<S>, { kind: "group" }> {
  const views = steps.map((step) => step.view);
  const first = views[0]!;
  const done = views.every((view) => view.done);
  const template = done
    ? first.display!.group!.done
    : first.display!.group!.running;
  return {
    kind: "group",
    key,
    steps,
    view: {
      icon: first.icon,
      title: template.replaceAll("{n}", String(views.length)),
      chips: groupChips(views),
      quiet: views.every((view) => view.quiet),
      done,
      outcome: "success",
      display: first.display,
    },
  };
}

/**
 * Consecutive successful reads of one burst with the same group key (same
 * tool, target and title) fold into one row "×n". Writes, failures and steps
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
  const rows: TraceRow<S>[] = [];
  let run: S[] = [];
  let runKey: string | undefined;
  const flush = () => {
    if (runKey && run.length >= GROUP_MIN) rows.push(groupOf(runKey, run));
    else rows.push(...run.map((step) => ({ kind: "step" as const, step })));
  };
  for (const step of steps) {
    const key = keyOf(step);
    if (key && key === runKey) {
      run.push(step);
      continue;
    }
    flush();
    run = [step];
    runKey = key;
  }
  flush();
  return rows;
}

const rowViews = <S extends { view: StepView }>(row: TraceRow<S>) =>
  row.kind === "group" ? row.steps.map((step) => step.view) : [row.step.view];

/** The step answers to one of `into`'s references. */
const foldsInto = (view: StepView, into: readonly string[]) =>
  (view.display?.refs ?? []).some((ref) => into.includes(ref));

/** What moved, without an absent `received`. */
const movedOf = ({ chip, received }: Moved): Moved =>
  received ? { chip, received } : { chip };

/**
 * The views that fold into another step of the burst: an approval or a passed
 * simulation whose `absorb.into` names another step's `refs` (never its own:
 * an approval of a token to itself names its own target). Never a failure,
 * and never by position: with nothing to fold into, the step stands on its
 * own.
 */
function absorbedViews(views: readonly StepView[]): Set<StepView> {
  return new Set(
    views.filter((view) => {
      const into = view.display?.absorb?.into;
      return (
        view.outcome !== "failed" &&
        !!into &&
        views.some((other) => other !== view && foldsInto(other, into))
      );
    }),
  );
}

/**
 * A passed simulation's moved result (`−54.79 USDT → +54.51 USDC`) shows on
 * one row: the last step it folds into that is not an approval (an approval
 * only grants; the money moves in the call after it). With none, it shows
 * only in the burst's Result.
 */
export function foldMoved<S extends { view: StepView }>(
  steps: readonly S[],
): S[] {
  const absorbed = absorbedViews(steps.map((step) => step.view));
  const shown = new Map<StepView, StepView>();
  for (const simulation of absorbed) {
    const { absorb, result } = simulation.display!;
    if (absorb?.kind !== "simulate" || result?.kind !== "moved") continue;
    const row = steps.findLast(
      ({ view }) =>
        view !== simulation &&
        view.display?.absorb?.kind !== "approve" &&
        foldsInto(view, absorb.into),
    );
    if (row) shown.set(row.view, simulation);
  }
  return steps.map((step) => {
    const simulation = shown.get(step.view);
    if (!simulation) return step;
    const moved = movedOf(simulation.display!.result!);
    return { ...step, view: { ...step.view, moved } };
  });
}

/** The staged calls (`call:3`, `ix:4`) a moved result covers. */
const coveredCalls = (view: StepView) =>
  (view.display?.absorb?.kind === "simulate"
    ? view.display.absorb.into
    : (view.display?.refs ?? [])
  ).filter((ref) => /^(call|ix):/.test(ref));

/**
 * Each staged call's movement once: a confirmed receipt over a simulation
 * over a prepared call's own reading; a second result for the same calls
 * drops. A receipt naming no call replaces every forecast; results that
 * cover some of the same calls do not provably add up (undefined).
 */
function movedOnce<R extends { view: StepView }>(
  results: readonly R[],
): R[] | undefined {
  const rank = ({ view }: R) =>
    view.display?.icon === "glyph:sign"
      ? 0
      : view.display?.absorb?.kind === "simulate"
        ? 1
        : 2;
  const kept: R[] = [];
  const claimed = new Set<string>();
  let receiptCoversAll = false;
  for (const result of [...results].sort((a, b) => rank(a) - rank(b))) {
    const calls = coveredCalls(result.view);
    if (rank(result) > 0 && receiptCoversAll) continue;
    if (!calls.length) {
      receiptCoversAll ||= rank(result) === 0;
      kept.push(result);
      continue;
    }
    const seen = calls.filter((call) => claimed.has(call)).length;
    if (seen === calls.length) continue;
    if (seen) return undefined;
    calls.forEach((call) => claimed.add(call));
    kept.push(result);
  }
  return kept;
}

// ---------------------------------------------------------------------------
// The burst's line

export type BurstLine = { text: string; icon: string };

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
 * is either named (a repeat as "×N") or counted, so the line never hides a
 * step. */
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
  // How often each name comes: a write repeated reads "×2", never hidden.
  const items = new Map<string, number>();
  let unnamed = 0;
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
    if (!item) unnamed += 1;
    else items.set(item, (items.get(item) ?? 0) + 1);
  }
  const names = [...items].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
  if (!names.length) return { text: "", listed: false };
  if (phrases.length === 1) return { text: names[0]!, listed: false };
  if (!force && !unnamed && names.length <= MAX_NAMES)
    return { text: list(names), listed: true };
  const distinct = [...items.keys()];
  return {
    text: overflow(distinct, shown(distinct), phrases.length),
    listed: true,
  };
};

const buildLine = (clauses: readonly Clause[], force: boolean): string => {
  const named = new Set<string>();
  const parts: { verb: string; body: string }[] = [];
  for (const clause of [...clauses].sort((a, b) => a.at - b.at)) {
    const { text } = clauseBody(
      clause,
      force,
      parts.length ? named : new Set(),
    );
    for (const phrase of clause.phrases)
      if (phrase.owner && text.includes(phrase.owner)) named.add(phrase.owner);
    const previous = parts.at(-1);
    // Two verbs of one thing name it once: "Prepared and simulated USDT swap".
    if (previous?.verb && clause.verb && text && previous.body === text)
      previous.verb += ` and ${lowerFirst(clause.verb)}`;
    else parts.push({ verb: clause.verb, body: text });
  }
  // One join: "and", then the next verb in lower case.
  return parts
    .map(({ verb, body }, index) =>
      [index ? `and ${lowerFirst(verb)}` : verb, body]
        .filter((word) => word.trim())
        .join(" ")
        .replace(/ +/g, " "),
    )
    .join(" ");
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
  let text = buildLine(extra ? [...lead, extra] : lead, false);
  if (text.length > LIMIT && extra) text = buildLine(lead, false);
  if (text.length > LIMIT && lead.length > 1) {
    lead = lead.slice(0, 1);
    text = buildLine(lead, false);
  }
  if (text.length > LIMIT) text = buildLine(lead, true);
  const first = leading.reduce((a, b) => (b.at < a.at ? b : a));
  return { text, icon: first.icon };
}

/** The burst's line, else (context only, or steps the host sent no display
 * for) the one step's title or a neutral count of the steps. */
export function burstHeading<S extends { view: StepView }>(
  rows: readonly TraceRow<S>[],
): BurstLine & { neutral?: true } {
  const line = burstLine(rows);
  if (line) return line;
  const views = rows.flatMap(rowViews);
  if (views.length === 1)
    return { text: views[0]!.title, icon: views[0]!.icon };
  return { text: `${views.length} steps`, icon: "glyph:stack", neutral: true };
}

/**
 * What a folded burst shows as its result: a problem first (from any step,
 * folded or not), then money that moves (each staged call's once), then the
 * answer to the question. What does not provably add up shows none.
 */
export function burstResult<S extends { view: StepView }>(
  rows: readonly TraceRow<S>[],
): Moved | undefined {
  const views = rows.flatMap(rowViews);
  const problem = views.find(
    (view) => view.display?.result?.kind === "problem",
  );
  if (problem) return { chip: problem.display!.result!.chip };
  const absorbed = absorbedViews(views);
  const results = views.flatMap((view) => {
    const result = view.display?.result;
    const folded =
      absorbed.has(view) &&
      !(view.display?.absorb?.kind === "simulate" && result?.kind === "moved");
    return result && !folded && !view.moved ? [{ view, ...result }] : [];
  });
  const moved = movedOnce(results.filter((result) => result.kind === "moved"));
  if (!moved) return undefined;
  if (moved.length === 1) return movedOf(moved[0]!);
  if (moved.length) {
    const total = moved.some((result) => result.received)
      ? undefined
      : sumChips(moved.map((result) => result.chip));
    return total && { chip: total };
  }
  const answer = sumAnswers(
    results.filter((result) => result.kind === "answer"),
  );
  return answer && { chip: answer };
}
