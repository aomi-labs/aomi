import type { Display, DisplayChip } from "@aomi-labs/client";
import { stepOutcome, type StepView } from "@aomi-labs/client/trace";
export {
  showToolStep,
  chipLabel,
  chipExact,
  chipTitle,
  chipKey,
  isPackageChip,
  chipRank,
  withoutRepeats,
  statusLabel,
  isEmptyAmount,
  sumChips,
  memberChips,
  groupMembers,
  groupRows,
  placeMoves,
  type StepView,
  type TraceRow,
} from "@aomi-labs/client/trace";
import { tokenChainLabel } from "@/composer/capability-composer/tokens";
import { portfolioReadDisplay } from "@aomi-labs/client/trace";
import type { PortfolioWalletInfo } from "@/portfolio/model";
import type { TokenMark } from "./trace-icons";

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
