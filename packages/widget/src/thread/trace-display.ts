import type { CommitView, Display, DisplayChip } from "@aomi-labs/client";
import {
  buildTraceItems,
  isPackageChip,
  namedDisplay,
  parseRecord,
  showToolStep,
  unopenedWallet,
  type TracePart,
  stepOutcome,
  traceDetails,
  type StepView,
  portfolioReadDisplay,
  type PortfolioWalletInfo,
} from "@aomi-labs/client/trace";
import type { TaskRunStep } from "@aomi-labs/react";
import { aomiSignedState } from "@/sidebar/activity/model";
import { STATES } from "@/ui/aomi/states";
import type { TokenMark } from "./trace-icons";

/** Adapt one attempt to chat parts for the shared chat trace selector. */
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

// Historical hosts did not tell apart a partial scan, an empty result and
// an absent account. Only reconstruct them for built-ins with complete data.
// Never display a chain's free-form failure note or invent a balance.
function historicalRead(
  tool: string,
  result: unknown,
):
  | { title?: string; note?: Extract<DisplayChip, { kind: "text" }> }
  | undefined {
  if (
    tool !== "portfolio_read" &&
    tool !== "svm_get_account_info" &&
    tool !== "evm_get_contract" &&
    tool !== "search_tokens"
  )
    return;
  const data = parseRecord(result);
  if (!data) return;
  if (tool === "evm_get_contract") {
    if (
      Array.isArray(data.contracts) &&
      !data.contracts.length &&
      (data.count === undefined || data.count === 0) &&
      (data.found === undefined || data.found === false)
    )
      return {
        title: "Searched contracts",
        note: { kind: "text", icon: "glyph:search", label: "not found" },
      };
    return;
  }
  if (tool === "search_tokens") {
    if (Array.isArray(data.results) && !data.results.length)
      return { title: "Searched tokens" };
    return;
  }
  if (tool === "svm_get_account_info") {
    if (data.found === false)
      return {
        title: "Checked account",
        note: {
          kind: "text",
          icon: "glyph:search",
          label: "Account not found",
        },
      };
    return;
  }
  if (!Array.isArray(data.wallets) || !data.wallets.length) return;
  const limited = data.wallets.some(
    (wallet) =>
      Array.isArray(wallet?.chains) &&
      wallet.chains.some((chain: unknown) => {
        const status = parseRecord(chain)?.coverage;
        return (
          status === "partial" || status === "failed" || status === "unread"
        );
      }),
  );
  const empty = data.view === "positions" && data.total_matching === 0;
  if (limited)
    return {
      title: empty ? "Checked positions" : undefined,
      note: {
        kind: "text",
        icon: "glyph:warning",
        label: empty ? "No matches · data incomplete" : "Incomplete data",
      },
    };
  if (empty)
    return {
      title: "Checked positions",
      note: {
        kind: "text",
        icon: "glyph:search",
        label: "No matching positions",
      },
    };
}

// The host refused a sibling of a failed call before invoking the tool.
// Only the exact refusal code counts. An upstream message can mention it too.
export function skippedStep(result: unknown) {
  return (
    parseRecord(parseRecord(result)?.error)?.code === "step_staging_failed"
  );
}

function failureTitle(tool: string, display: Display, result: unknown) {
  if (skippedStep(result)) return display.title.running;
  // What a script threw away was prepared before.
  if (tool === "run_code") return display.title.done;
  if (tool === "portfolio_read" && stalePosition(result))
    return "Position needs refresh";
  // A past-tense model topic can claim a quote we never received. Keep
  // this failure visible even if another provider later returned a rate.
  if (display.icon === "glyph:quote" && display.tier === 2) {
    const providers = display.chips.filter(isPackageChip);
    if (providers.length === 1)
      return `${providers[0]!.label} quote unavailable`;
  }
  return display.title.done
    .replace(/^Prepared /, "Couldn’t prepare ")
    .replace(/^Simulated /, "Couldn’t simulate ");
}

function stalePosition(result: unknown): boolean {
  const err = parseRecord(parseRecord(result)?.error);
  if (err?.code === "tool_call_failed" && typeof err.message === "string") {
    const stale = "unavailable: position needs rediscovery";
    return (
      err.message === stale ||
      err.message.startsWith(stale + ". Refresh positions once ") ||
      err.message.startsWith("position_not_found: ")
    );
  }
  return false;
}

/**
 * A step that asked Aomi to sign says what the panel says. Its own display was
 * written when it ran, so it can still wait for a signature nobody owes, or
 * call a trade reverted that never went out.
 */
export function withCommitState(
  view: StepView,
  result: unknown,
  commits: readonly CommitView[],
): StepView {
  const record = commits.length ? parseRecord(result) : undefined;
  if (!record) return view;
  const members = Array.isArray(record.commits) ? record.commits : [record];
  const ids = members.map((member) => parseRecord(member)?.commit_id);
  const at = commits.find(
    ({ commit_id, state }) => state !== "confirmed" && ids.includes(commit_id),
  );
  const state = at && aomiSignedState(at);
  if (!state) return view;
  const unsent = state === STATES.notSent;
  return {
    ...view,
    outcome: unsent ? "failed" : "success",
    chips: [
      ...view.chips.filter(({ kind }) => kind !== "status"),
      {
        kind: "status",
        status: unsent ? "failed" : "pending",
        label: state.label,
        icon: unsent ? "glyph:x" : "glyph:pending",
      },
    ],
  };
}

/** A step's row: the host's display, else its tool name and status. */
export function stepView(
  toolName: string,
  display: Display | undefined,
  done: boolean,
  result?: unknown,
  wallets?: readonly PortfolioWalletInfo[],
  args?: unknown,
): StepView {
  const outcome = stepOutcome(display, done ? result : undefined);
  if (!display)
    return {
      tool: toolName,
      icon: "glyph:tool",
      title: toolName,
      chips: [],
      quiet: false,
      done,
      outcome,
    };
  display = namedDisplay(toolName, display, done && outcome === "failed");
  // What the request was called still finds a later one like it.
  const unopened = done && unopenedWallet(display, result);
  if (unopened)
    return {
      tool: toolName,
      icon: display.icon,
      title: unopened.title,
      chips: unopened.chips,
      quiet: false,
      done,
      outcome,
      display: { ...display, details: unopened.details },
    };
  const original = display;
  const skipped = done && outcome === "failed" && skippedStep(result);
  if (done && outcome === "success" && toolName === "portfolio_read")
    display = portfolioReadDisplay(display, result, wallets);
  const legacy =
    done && outcome === "success"
      ? historicalRead(toolName, result)
      : undefined;
  // This is a presentation note, not another wire chip. Retain the host's
  // original four facts when reconstructing coverage on older snapshots.
  const note = legacy?.note;
  const chips = skipped
    ? display.chips.map((chip) =>
        chip.kind === "status" && chip.status === "failed"
          ? { ...chip, label: "Skipped" }
          : chip,
      )
    : note &&
        !display.chips.some(
          (chip) =>
            chip.kind === "text" &&
            chip.icon === note.icon &&
            chip.label === note.label,
        )
      ? [...display.chips, note]
      : display.chips;
  let details = traceDetails(display);
  // Prefer a specific host explanation. A generic status adds nothing
  // to the existing detail disclosure and must not replace its contents.
  const reason = skipped
    ? "An earlier step failed"
    : display.result?.kind === "problem" && display.result.chip.label;
  if (
    done &&
    outcome === "failed" &&
    reason &&
    !["Failed", "Tool call failed", "Tool failed"].includes(reason) &&
    !details?.some(
      (d) =>
        d.label === "Reason" || d.value === reason || d.chip?.label === reason,
    ) &&
    !display.chips.some((c) => c.kind === "status" && c.label === reason)
  ) {
    details = [...(details ?? []), { label: "Reason", value: reason }];
  }
  const miss =
    legacy?.title &&
    (toolName === "evm_get_contract" || toolName === "search_tokens");
  // Old hosts grouped misses and decoded only the result. Add just the
  // bounded lookup fields, never the entire request or executable data.
  if (miss && display.group) {
    const input = parseRecord(args);
    const fields =
      toolName === "search_tokens"
        ? ["query"]
        : ["protocol", "name", "symbol", "contract_type", "version"];
    const search = fields.flatMap((field) => {
      const value = input?.[field];
      if (
        typeof value !== "string" ||
        !/^[a-z0-9][a-z0-9 _-]{0,47}$/i.test(value)
      )
        return [];
      const label = field[0]!.toUpperCase() + field.slice(1).replace("_", " ");
      return [{ label, value }];
    });
    if (search.length) details = [...search, ...(details ?? [])];
  }
  return {
    ...(display !== original && { portfolio: true }),
    tool: toolName,
    icon: display.icon,
    title:
      done && outcome === "failed"
        ? failureTitle(toolName, display, result)
        : done
          ? (legacy?.title ?? display.title.done)
          : display.title.running,
    chips,
    quiet: display.quiet === true,
    done,
    outcome,
    display: miss
      ? { ...display, group: undefined, details }
      : details === display.details
        ? display
        : { ...display, details },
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
