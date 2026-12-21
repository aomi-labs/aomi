import type { Display, DisplayChip } from "@aomi-labs/client";
import {
  buildTraceItems,
  parseRecord,
  showToolStep,
  type TracePart,
  stepOutcome,
  traceDetails,
  type StepView,
  portfolioReadDisplay,
  type PortfolioWalletInfo,
} from "@aomi-labs/client/trace";
import type { TaskRunStep } from "@aomi-labs/react";
import type { TokenMark } from "./trace-icons";

/** Adapt one attempt to chat parts before joining pages and hiding recovered errors. */
export function activityItems(steps: readonly TaskRunStep[]) {
  const parts: TracePart[] = [];
  for (const step of steps) {
    if (step.kind === "note") {
      parts.push({ type: "text", text: step.text });
      continue;
    }
    const preview = parseRecord(step.resultPreview);
    const result = step.running
      ? undefined
      : step.failed
        ? { ...preview, is_error: true }
        : step.sourceCallId
          ? { ...preview, source_call_id: step.sourceCallId }
          : (preview ?? step.resultPreview);
    if (!showToolStep(step.toolName, step.display, result)) continue;
    parts.push({
      type: "tool-call",
      toolName: step.toolName,
      toolCallId: step.toolCallId ?? `step:${step.childSeq}`,
      args: step.args,
      argsText:
        step.args == null ? undefined : JSON.stringify(step.args, null, 2),
      result,
      running: step.running,
      display: step.display,
    });
  }
  return buildTraceItems(parts, []);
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
      icon: toolName === "run_code" ? "glyph:code" : "glyph:tool",
      title:
        toolName === "run_code"
          ? done
            ? "Ran code"
            : "Running code"
          : toolName,
      chips: [],
      quiet: false,
      done,
      outcome,
    };
  const original = display;
  if (done && outcome === "success" && toolName === "portfolio_read")
    display = portfolioReadDisplay(display, result, wallets);
  const { chips } = display;
  const details = traceDetails(display);
  return {
    ...(display !== original && { portfolio: true }),
    icon: display.icon,
    title:
      done && outcome === "failed" && toolName === "portfolio_read"
        ? "Portfolio read failed"
        : done
          ? display.title.done
          : display.title.running,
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
  if (chip.kind === "asset")
    return { badge: `package:${chip.package}`, symbol: chip.symbol };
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

/** Strict schemas fill every unused field with null. Keep the actual call intact. */
export function traceArgs(toolName: string, raw?: string) {
  if (!raw || raw === "undefined") return undefined;
  if (toolName !== "portfolio_read") return raw;
  try {
    const args = JSON.parse(raw);
    if (args && typeof args === "object" && !Array.isArray(args)) {
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(args).filter(
            ([key, value]) => key !== "topic" && value !== null,
          ),
        ),
        null,
        2,
      );
    }
  } catch {
    // The arguments may still be streaming.
  }
  return raw;
}
