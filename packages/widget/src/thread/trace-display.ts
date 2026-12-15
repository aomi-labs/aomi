import type { Display, DisplayChip } from "@aomi-labs/client";
import {
  chipText,
  stepOutcome,
  type StepOutcome,
} from "@aomi-labs/client/trace";
import { groupedExact, shownAmount } from "@/lib/amount";
import { tokenChainLabel } from "@/composer/capability-composer/tokens";
import { portfolioReadDisplay } from "./portfolio-read";
import type { PortfolioWalletInfo } from "@/portfolio/model";
import type { TokenMark } from "./trace-icons";

/**
 * How the trace shows the host's `display`: one row per step, and steps
 * sharing a group key folded into one row. Portfolio reads also carry
 * wallet snapshots used to summarize their holdings.
 */

/** One step as its row shows it. */
export type StepView = {
  /** Icon key: the host's kind of action (`glyph:`), or the trace's own. */
  icon: string;
  title: string;
  chips: readonly DisplayChip[];
  portfolio?: boolean;
  quiet: boolean;
  done: boolean;
  outcome: StepOutcome;
  /** Absent for an event the host sent without one: a plain row. */
  display?: Display;
};

type Chip<K extends DisplayChip["kind"]> = Extract<DisplayChip, { kind: K }>;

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

/** A step's row: the host's display, else its tool name and status. */
export function stepView(
  toolName: string,
  display: Display | undefined,
  done: boolean,
  result?: unknown,
  wallets?: readonly PortfolioWalletInfo[],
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
  const original = display;
  if (done && outcome === "success" && toolName === "portfolio_read")
    display = portfolioReadDisplay(display, result, wallets);
  const { chips } = display;
  const multichain =
    toolName === "evm_get_token_holdings" &&
    chips.some((chip) => chip.kind === "count" && chip.of === "chains");
  const details = multichain
    ? display.details?.map((line) =>
        line.chip?.kind === "amount"
          ? { ...line, label: tokenChainLabel(line.chip.chain) }
          : line,
      )
    : display.details;
  return {
    ...(display !== original && { portfolio: true }),
    icon: display.icon,
    title: done ? display.title.done : display.title.running,
    chips,
    quiet: display.quiet === true,
    done,
    outcome,
    display: details === display.details ? display : { ...display, details },
  };
}

/** The icon a chip draws: its own, the warning for a token whose claimed
 * symbol copies a vouched one, coins for an unbound amount; a count's only
 * when the host sends one (a pile of tokens draws its marks instead). */
export function chipIcon(chip: DisplayChip): string | undefined {
  switch (chip.kind) {
    case "unbound":
      return "glyph:coins";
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
 * with its count, and the host's marker of a package's word for it (`≈` a
 * quote, `reported` a venue's fill); a tap on the chip shows it. Absent for
 * other kinds. */
export function chipExact(chip: DisplayChip): string | undefined {
  if (chip.kind !== "amount" && chip.kind !== "unbound") return undefined;
  const value = chip.whole ?? (chip.units && `${chip.units} raw`);
  if (!value) return undefined;
  const sign = chip.kind === "amount" ? signOf(chip) : "";
  const count = chip.count && chip.count > 1 ? `×${chip.count}` : undefined;
  const exact = groupedExact(
    [sign + value, chip.symbol, count].filter(Boolean).join(" "),
  );
  if (chip.basis === "quoted") return `≈ ${exact}`;
  return chip.basis === "reported" ? `${exact} reported` : exact;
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

export const isPackageChip = (chip: DisplayChip) =>
  chip.kind === "text" && chip.icon.startsWith("package:");

/** How long a pill stays on a full header (higher stays longer): amounts,
 * status, what the step is about (token, target: a package too), counts,
 * then context. */
export function chipRank(chip: DisplayChip): number {
  switch (chip.kind) {
    case "amount":
    case "unbound":
      return 4;
    case "status":
      return 3;
    case "token":
    case "contract":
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
 * money out). No ticker, no identity; nor for a package's quote or reported
 * fill, which never add up. */
const tokenOf = (chip: DisplayChip) =>
  chip.kind === "amount" && chip.vouched && chip.symbol && !chip.basis
    ? JSON.stringify([
        chip.chain,
        chip.address ?? "",
        chip.symbol,
        chip.icon,
        chip.badge ?? "",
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
  const { chain, address, icon, badge, symbol, direction } = amounts[0];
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
    ...(badge ? { badge } : {}),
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

/** A view with `moves` shown on it: their chips placed, their details added
 * after its own, within the cap. */
function withMoves(view: StepView, moves: readonly Move[]): StepView {
  const details = moves.flatMap((move) => move.details ?? []);
  return {
    ...view,
    chips: withMoved(
      view.chips,
      moves.flatMap((move) => move.chips),
    ),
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

/**
 * A passed simulation shows what each transaction moved on the one step of
 * the burst that staged it (`−0.1 USDC · +0.1 aBasUSDC` on a supply; an
 * approval moves nothing). A move no step holds stays on the simulation row,
 * which itself always stays, so the trace still says it ran, without the
 * chips it placed.
 */
export function placeMoves<S extends { view: StepView }>(
  steps: readonly S[],
): S[] {
  const views = steps.map((step) => step.view);
  const placed = new Map<StepView, Move[]>();
  const moved = new Map<StepView, Set<string>>();
  for (const simulation of views) {
    if (simulation.outcome === "failed") continue;
    const gone = new Set<string>();
    const left = movesOf(simulation).filter((move) => {
      const [into, ...more] = views.filter(
        (view) => view !== simulation && holds(view, move.into),
      );
      if (!into || more.length) return true;
      placed.set(into, [...(placed.get(into) ?? []), move]);
      for (const chip of move.chips) gone.add(chipKey(chip));
      return false;
    });
    if (left.length) placed.set(simulation, left);
    if (gone.size) moved.set(simulation, gone);
  }
  return steps.map((step) => {
    const gone = moved.get(step.view);
    // A display stored before `moves` also had its amounts as chips.
    const own = gone
      ? {
          ...step.view,
          chips: step.view.chips.filter((chip) => !gone.has(chipKey(chip))),
        }
      : step.view;
    const moves = placed.get(step.view);
    if (!moves && own === step.view) return step;
    return { ...step, view: moves ? withMoves(own, moves) : own };
  });
}
