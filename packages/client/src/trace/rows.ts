import { tokenChainLabel } from "../package-chains";
import type { Display, DisplayChip } from "./types";
import { stepOutcome, type StepOutcome } from "./display";
import { groupedExact, shownAmount } from "./amount";
/**
 * How the trace shows the host's `display`: one row per step, and steps
 * sharing a group key folded into one row. Portfolio reads also carry
 * wallet snapshots used to summarize their holdings.
 */

/** One step as its row shows it. */
export type StepView = {
  /** The tool that ran, where the row is a call. */
  tool?: string;
  /** Icon key: the host's kind of action (`glyph:`), or the trace's own. */
  icon: string;
  title: string;
  chips: readonly DisplayChip[];
  portfolio?: boolean;
  quiet: boolean;
  done: boolean;
  outcome: StepOutcome;
  /** Said quietly after the title. */
  note?: string;
  /** Absent for an event the host sent without one: a plain row. */
  display?: Display;
};

type Chip<K extends DisplayChip["kind"]> = Extract<DisplayChip, { kind: K }>;
type Amount = Chip<"amount">;

/** Keep actual activations and failures. Reopening an active package adds no step. */
export function showToolStep(
  toolName: string,
  display: Display | undefined,
  result: unknown,
): boolean {
  if (toolName === "tool_search")
    return stepOutcome(display, result) === "failed";
  if (toolName === "activate_package" && display?.quiet)
    return stepOutcome(display, result) !== "success";
  return true;
}

/** The chip's text: the host's label, and how many values hold it. The one
 * word the renderer sets itself: a Solana step whose cluster was not recorded
 * (`solana:unknown`) reads "Solana", naming no cluster. */
export function chipLabel(chip: DisplayChip): string {
  if (chip.kind === "chain" && chip.chain === "solana:unknown") return "Solana";
  return chip.label;
}

/** Host balances use a generic label. Older traces sometimes use a chain ID. */
export function traceDetails(display: Display): Display["details"] {
  const { details, chips } = display;
  if (!details?.length) return details;
  const multichain = chips.some(
    (chip) => chip.kind === "count" && chip.of === "chains",
  );
  let changed = false;
  const rows = details.map((line) => {
    const { chip, label } = line;
    if (
      chip?.kind !== "amount" ||
      (label !== chip.chain && !(multichain && label === "Balance"))
    )
      return line;
    changed = true;
    return { ...line, label: tokenChainLabel(chip.chain) };
  });
  return changed ? rows : details;
}

/** How the host signs money that moves: `+` arriving, `−` leaving. */
const signOf = (direction: Amount["direction"]): string =>
  direction === "in" ? "+" : direction === "out" ? "−" : "";

/** An amount chip's exact value, grouped (whole tokens, else base units),
 * with the host's marker of a package's word for it (`≈` a
 * quote, `reported` a venue's fill); a tap on the chip shows it. Absent for
 * other kinds. */
export function chipExact(chip: DisplayChip): string | undefined {
  if (chip.kind !== "amount" && chip.kind !== "unbound") return undefined;
  const value = chip.whole ?? (chip.units && `${chip.units} raw`);
  if (!value) return undefined;
  const sign = chip.kind === "amount" ? signOf(chip.direction) : "";
  const exact = groupedExact(
    [sign + value, chip.symbol].filter(Boolean).join(" "),
  );
  if (chip.basis === "quoted") return `≈ ${exact}`;
  return chip.basis === "reported" ? `${exact} reported` : exact;
}

/** Money on its way out and in, as one `[out, in]` pair at the first one's
 * place. It also says what was asked for, when that is the same amount. More
 * than one of either stays a list. */
export function pairMoves(
  chips: readonly DisplayChip[],
): (DisplayChip | readonly [Amount, Amount])[] {
  const [out, ...outs] = chips.filter(isMove("out"));
  const [into, ...intos] = chips.filter(isMove("in"));
  if (!out || !into || outs.length || intos.length) return [...chips];
  const first = chips.find((chip) => chip === out || chip === into);
  const said = new Set([out, into].map((chip) => chipKey(unsigned(chip))));
  return chips.flatMap((chip): (DisplayChip | readonly [Amount, Amount])[] =>
    chip === first
      ? [[out, into]]
      : chip === out || chip === into || said.has(chipKey(chip))
        ? []
        : [chip],
  );
}

const isMove =
  (direction: "in" | "out") =>
  (chip: DisplayChip): chip is Amount =>
    chip.kind === "amount" && chip.direction === direction;

/** The amount without its sign, for where the direction is drawn. */
export const unsigned = (chip: Amount): Amount => ({
  ...chip,
  label: chip.label.replace(/^[+−-]/, ""),
  direction: undefined,
});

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
const addressKey = (address = "") =>
  EVM_ADDRESS.test(address) ? address.toLowerCase() : address;

/** What a chip names (kind, label, chain, address): equal keys, same chip.
 * An EVM address in one case (the host keeps a supplied spelling), Solana's
 * as written. */
export const chipKey = (chip: DisplayChip): string => {
  if (chip.kind === "asset" || chip.kind === "account")
    return [
      chip.kind,
      chip.label,
      chip.package,
      chip.network,
      addressKey(chip.owner),
      chip.account,
      chip.kind === "asset" ? (chip.position ?? chip.asset) : undefined,
    ].join("|");
  const address = "address" in chip ? (chip.address ?? "") : "";
  return [
    chip.kind,
    chip.label,
    "chain" in chip ? chip.chain : "",
    addressKey(address),
  ].join("|");
};

export const isPackageChip = (chip: DisplayChip) =>
  chip.kind === "account" ||
  (chip.kind === "text" && chip.icon.startsWith("package:"));

/** How long a pill stays on a full header (higher stays longer): amounts,
 * status, what the step is about (token, target: a package too), counts,
 * then context. */
export function chipRank(chip: DisplayChip): number {
  switch (chip.kind) {
    case "amount":
    case "asset":
    case "unbound":
      return 4;
    case "status":
      return 3;
    case "token":
    case "contract":
    case "account":
    case "address":
      return 2;
    case "count":
      return chip.of === "chains" ? 0 : 1;
    case "text":
      return isPackageChip(chip) ? 2 : 0;
    case "chain":
    case "wallet":
      return 0;
  }
}

/** A header's pills without the chain or wallet last named by the headers
 * `above` (their pills, oldest first); all of them when none would be left. */
export const withoutRepeats = (
  chips: readonly DisplayChip[],
  above: readonly DisplayChip[],
): readonly DisplayChip[] => {
  const said = new Set(
    (["chain", "wallet"] as const).flatMap((kind) => {
      const last = above.findLast((chip) => chip.kind === kind);
      return last ? [chipKey(last)] : [];
    }),
  );
  const kept = chips.filter((chip) => !said.has(chipKey(chip)));
  return kept.length ? kept : chips;
};

/** A step's status in the host's words ("Not sent", "Reverted"), if any. */
export const statusLabel = (view: StepView): string | undefined =>
  view.chips.find((chip) => chip.kind === "status")?.label;

// ---------------------------------------------------------------------------
// Exact amounts: sums only of one asset, at a known scale

type Exact = { value: bigint; scale: number };

/** An amount chip's exact quantity, when the host knows it. */
const exactOf = (chip: Chip<"amount">): Exact | undefined => {
  if (chip.all) return undefined;
  if (
    chip.units !== undefined &&
    chip.decimals !== undefined &&
    /^\d+$/.test(chip.units)
  )
    return { value: BigInt(chip.units), scale: chip.decimals };
  const whole = chip.whole && /^(\d+)(?:\.(\d+))?$/.exec(chip.whole);
  if (!whole) return undefined;
  const fraction = whole[2] ?? "";
  return {
    value: BigInt(whole[1]! + fraction),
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
  const exact = exactOf(chip);
  return exact !== undefined && exact.value === BigInt(0);
};

/** A finding of exactly nothing: no balance, no positions, no matches. Among
 * findings that say something, it is not worth a row. */
export const isEmptyFinding = (chip: DisplayChip): boolean =>
  isEmptyAmount(chip) || (chip.kind === "count" && chip.n === 0);

/** Only exact amounts of one vouched asset can be combined. */
const tokenOf = (chip: Amount) =>
  chip.vouched && chip.symbol && !chip.basis
    ? JSON.stringify([
        chip.chain,
        addressKey(chip.address),
        chip.symbol,
        chip.icon,
        chip.badge ?? "",
      ])
    : undefined;

/** Holdings sum in one direction. Only simulation effects can offset. */
export function sumChips(chips: readonly DisplayChip[]): Amount | undefined {
  const [first] = chips;
  if (first?.kind !== "amount") return undefined;
  const token = tokenOf(first);
  if (
    !token ||
    !chips.every(
      (chip): chip is Amount =>
        chip.kind === "amount" &&
        chip.direction === first.direction &&
        tokenOf(chip) === token,
    )
  )
    return undefined;
  return totalAmount(chips);
}

function totalAmount(amounts: readonly Amount[]): Amount | undefined {
  const { chain, address, icon, badge, symbol, direction } = amounts[0]!;
  const exact = amounts.map(exactOf);
  if (exact.some((value) => value === undefined)) return undefined;
  const scale = Math.max(...exact.map((value) => value!.scale));
  const total = exact.reduce((sum, value, i) => {
    const n = scaled(value!, scale);
    return amounts[i]!.direction === "out" ? sum - n : sum + n;
  }, BigInt(0));
  const negative = total < BigInt(0);
  const net =
    total === BigInt(0) || !direction ? direction : negative ? "out" : "in";
  const whole = wholeOf({ value: negative ? -total : total, scale });
  const amount = shownAmount(whole);
  return {
    kind: "amount",
    chain,
    ...(address ? { address } : {}),
    amount,
    whole,
    label: `${signOf(net)}${amount} ${symbol}`,
    icon,
    ...(badge ? { badge } : {}),
    vouched: true,
    symbol,
    ...(net ? { direction: net } : {}),
  };
}

const isWarning = (chip: DisplayChip) =>
  chip.kind === "text" && chip.icon === "glyph:warning";

/** A result, status or coverage warning belongs to its own call. */
export const isFound = (chip: DisplayChip) =>
  chip.kind === "amount" ||
  chip.kind === "unbound" ||
  chip.kind === "status" ||
  isWarning(chip);

/** What a read was about (its chain, target and subject), as one key. */
export const subjectOf = (view: Pick<StepView, "chips">): string =>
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

/** A view's held amount: never a package's quote or reported fill. */
const amountOf = (view: StepView): Chip<"amount"> | undefined =>
  view.chips.find(
    (chip): chip is Chip<"amount"> => chip.kind === "amount" && !chip.basis,
  );

/** A group row's chips: what every member shares (chain, target), and what
 * they hold of one token when each is about a different subject. */
function groupChips(views: readonly StepView[]): DisplayChip[] {
  const shared = views[0]!.chips.filter(
    (chip) =>
      !isFound(chip) &&
      // "1 result" belongs to each response, never to the group.
      !(chip.kind === "count" && chip.of === "results") &&
      views.every((view) =>
        view.chips.some((other) => chipKey(other) === chipKey(chip)),
      ),
  );
  // One incomplete member rules out a group total. Never promote that
  // member's "no matches" qualifier to the entire group.
  if (views.some((view) => view.chips.some(isWarning)))
    return [
      ...shared,
      { kind: "text", icon: "glyph:warning", label: "Incomplete data" },
    ];
  // A quote can have both an unmarked input and a quoted output. The
  // inputs are alternatives, not holdings, even across different routes.
  if (
    views.some((view) =>
      view.chips.some(
        (chip) =>
          (chip.kind === "amount" || chip.kind === "unbound") &&
          chip.basis === "quoted",
      ),
    )
  )
    return shared;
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

/** The row a run of identical steps folds to: the steps' own title (a
 * running one's while any runs), never how many there are. */
function groupOf<S extends Groupable>(
  key: string,
  steps: S[],
): Extract<TraceRow<S>, { kind: "group" }> {
  const views = steps.map((step) => step.view);
  const first = views[0]!;
  const done = views.every((view) => view.done);
  return {
    kind: "group",
    key,
    steps,
    view: {
      icon: first.icon,
      title: (views.find((view) => !view.done) ?? first).title,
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
 * tool, target and title) fold silently into one row that opens to them.
 * Writes, failures and steps waiting on someone stay their own rows.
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

/** The step answers to every one of `into`'s references. */
const holds = (view: StepView, into: readonly string[]) =>
  into.length > 0 && into.every((ref) => view.display?.refs?.includes(ref));

/** Pills a row shows before its status (the host's cap). */
const CHIPS = 4;

/** What one simulated transaction moved, for the step that staged `into`. */
type Move = NonNullable<Display["moves"]>[number];

/** A single prepared amount and its exact simulated debit share one pill.
 * The display keeps the original plan for detail and replay. */
function stagedView(view: StepView, moves: readonly Move[]): StepView {
  const [move] = moves;
  if (
    !view.done ||
    view.icon !== "glyph:prepare" ||
    view.outcome !== "success" ||
    view.display?.absorb?.kind === "approve" ||
    view.chips.some((c) => c.kind === "chain" && c.to) ||
    moves.length !== 1 ||
    move?.into.length !== 1 ||
    move.details?.length
  )
    return view;
  const [plan, other] = view.chips.filter((c) => c.kind === "amount");
  if (!plan || other || plan.direction || plan.all) return view;
  const token = tokenOf(plan);
  if (!token || plan.decimals === undefined || !/^\d+$/.test(plan.units ?? ""))
    return view;
  const [debit, more] = move.chips.filter(
    (c): c is Amount => c.kind === "amount" && tokenOf(c) === token,
  );
  if (
    more ||
    debit?.direction !== "out" ||
    debit.all ||
    debit.units !== plan.units ||
    debit.decimals !== plan.decimals
  )
    return view;
  return { ...view, chips: view.chips.map((c) => (c === plan ? debit : c)) };
}

/** Place the simulation's amounts after the row's own. Each set is already
 * capped by the host. A full row can drop a count, never the received asset. */
function withMoved(
  chips: readonly DisplayChip[],
  moved: readonly DisplayChip[],
): DisplayChip[] {
  const status = chips.filter((chip) => chip.kind === "status");
  const rest = chips.filter((chip) => chip.kind !== "status");
  const said = new Set(rest.map(chipKey));
  const amounts = rest.findLastIndex(
    (chip) => chip.kind === "amount" || chip.kind === "unbound",
  );
  const counts = rest.findIndex((chip) => chip.kind === "count");
  const at = amounts >= 0 ? amounts + 1 : counts >= 0 ? counts : rest.length;
  const additions = moved.filter((chip) => !said.has(chipKey(chip)));
  return [
    ...rest.slice(0, at),
    ...additions,
    ...rest.slice(at, Math.max(at, CHIPS - additions.length)),
    ...status,
  ];
}

/** Detail lines a row shows (the host's cap). */
const LINES = 12;

type Detail = NonNullable<Display["details"]>[number];

/** `details` in their order within {@link LINES}, the rest counted in a
 * last line. */
function capLines(details: readonly Detail[]): Detail[] {
  if (details.length <= LINES) return [...details];
  const kept = details.slice(0, LINES - 1);
  return [...kept, { label: `+${details.length - kept.length} more` }];
}

/** Show effects after the step's own chips, preserving its detail lines. */
function withMoves(
  view: StepView,
  chips: DisplayChip[],
  details: Detail[],
): StepView {
  return {
    ...view,
    chips: withMoved(view.chips, chips),
    display: details.length
      ? {
          ...view.display!,
          details: capLines([...(view.display!.details ?? []), ...details]),
        }
      : view.display,
  };
}

/** What a passed simulation moved, per transaction: the host's `moves`. A
 * display stored before them folded whole into the step holding every call
 * it simulated: one move of its moved result (else its amount chips). */
function movesOf(view: StepView): readonly Move[] {
  const { moves, absorb, result } = view.display ?? {};
  if (moves) return moves;
  if (absorb?.kind !== "simulate") return [];
  const chips =
    result?.kind === "moved"
      ? [result.chip, ...(result.received ? [result.received] : [])]
      : view.chips
          .filter((chip) => chip.kind === "amount" && chip.direction)
          .slice(0, CHIPS);
  return [{ into: absorb.into, chips }];
}

/** Sum each asset within a single simulation, before rounding. Keep
 * unverified or inexact amounts separate and put residuals after direct legs. */
function netChanges(chips: Amount[]): Amount[] {
  const groups = new Map<string | number, Amount[]>();
  chips.forEach((chip, i) => {
    const key = tokenOf(chip) ?? i;
    const group = groups.get(key);
    if (group) group.push(chip);
    else groups.set(key, [chip]);
  });
  const direct: Amount[] = [];
  const residuals: Amount[] = [];
  for (const group of groups.values()) {
    const first = group[0]!;
    const total = group.length === 1 ? first : totalAmount(group);
    if (!total) direct.push(...group);
    else if (!isEmptyAmount(total)) {
      const both = group.some((c) => c.direction !== first.direction);
      (both ? residuals : direct).push(total);
    }
  }
  return [...direct, ...residuals].sort(
    (a, b) => Number(b.direction === "out") - Number(a.direction === "out"),
  );
}

const directed = (chip: DisplayChip): chip is Amount =>
  chip.kind === "amount" && !!chip.direction;

/** Include effects without a matching stage and any past the host's chip cap. */
function simulationView(view: StepView, moves: readonly Move[]): StepView {
  const context = view.chips.filter((chip) => !directed(chip));
  const amounts = view.chips.filter(directed);
  for (const move of moves) {
    amounts.push(...move.chips.filter(directed));
    for (const { chip } of move.details ?? []) {
      if (chip && directed(chip)) amounts.push(chip);
    }
  }
  const net = netChanges(amounts);
  const room =
    CHIPS -
    context.filter((c) => c.kind !== "count" && c.kind !== "status").length;
  // Equal-ranked pills disappear from the right as a summary narrows.
  // Keep the first debit and receipt together without guessing which is a fee.
  const visible = net.slice(0, room);
  const receipt = visible.findIndex((chip) => chip.direction === "in");
  if (receipt > 1) visible.splice(1, 0, ...visible.splice(receipt, 1));
  return withMoves(
    { ...view, chips: context },
    visible,
    net.slice(room).map((chip) => ({
      label: chip.direction === "out" ? "Sent" : "Received",
      chip,
    })),
  );
}

/** Show each transaction on its unique preparation and the whole batch
 * on the simulation, even when the preparations are in another group. */
export function placeMoves<S extends { view: StepView }>(
  steps: readonly S[],
): S[] {
  const views = steps.map((step) => step.view);
  const placed = new Map<StepView, Move[]>();
  for (const simulation of views) {
    if (simulation.outcome !== "success") continue;
    for (const move of movesOf(simulation)) {
      const [into, ...more] = views.filter(
        (view) => view !== simulation && holds(view, move.into),
      );
      if (into && !more.length)
        placed.set(into, [...(placed.get(into) ?? []), move]);
    }
  }
  return steps.map((step) => {
    const view = step.view;
    const moves = view.display?.moves;
    if (moves?.length && view.outcome === "success")
      return { ...step, view: simulationView(view, moves) };
    const staged = placed.get(view);
    if (!staged) return step;
    return {
      ...step,
      view: withMoves(
        stagedView(view, staged),
        staged.flatMap((m) => m.chips),
        staged.flatMap((m) => m.details ?? []),
      ),
    };
  });
}
