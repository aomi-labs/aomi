import type { Display, DisplayChip } from "../agent/types";
import { isFailedStep } from "./items";
import { parseRecord } from "./portfolio";

/** `unknown`: a step with no display that reported no error. */
export type StepOutcome = "success" | "waiting" | "failed" | "unknown";

const WAITING = new Set(["awaiting_signature", "awaiting_approval", "pending"]);

/** How a step stands: an error result, else what the host's display says. */
export function stepOutcome(
  display: Display | undefined,
  result?: unknown,
): StepOutcome {
  if (isFailedStep(display, result)) return "failed";
  if (!display) return "unknown";
  const status = display.chips.find((chip) => chip.kind === "status");
  return status?.kind === "status" && WAITING.has(status.status)
    ? "waiting"
    : "success";
}

/** The rule tools in words: a host without its own for them only takes the
 * tool's name apart ("Rules propose"). */
const RULE_TOOLS: Readonly<Record<string, [string, string, string]>> = {
  rules_get: ["Reading the rules", "Read the rules", "Couldn’t read the rules"],
  rules_propose: [
    "Suggesting a rule",
    "Suggested a rule",
    "Couldn’t suggest a rule",
  ],
  rules_tighten: [
    "Making a rule stricter",
    "Made a rule stricter",
    "Couldn’t make the rule stricter",
  ],
  rules_pause: [
    "Pausing the wallet",
    "Paused the wallet",
    "Couldn’t pause the wallet",
  ],
};
/** `w_2` only means something to the tools. */
const withoutIds = (text: string) =>
  text
    .replace(
      /\b(of|in|for|from|to|on|with|into|by|via|at) w_\d+\b/gi,
      "$1 the wallet",
    )
    .replace(/ ?\bw_\d+\b(?:[’']s)?/g, "")
    .trim();

/** The display with a title a person would use. */
export function namedDisplay(
  tool: string,
  display: Display,
  failed = false,
): Display {
  if (/\bw_\d/.test(display.title.done + display.title.running))
    display = {
      ...display,
      title: {
        ...display.title,
        done: withoutIds(display.title.done),
        running: withoutIds(display.title.running),
      },
    };
  const words = Object.hasOwn(RULE_TOOLS, tool) ? RULE_TOOLS[tool] : undefined;
  if (!words || !/^rules /i.test(display.title.done)) return display;
  const [running, done, not] = words;
  return {
    ...display,
    title: { ...display.title, running, done: failed ? not : done },
  };
}

const NO_ANSWER = "Aomi’s transaction service didn’t answer";
const REFUSED = "Aomi’s transaction service refused it";
const CHECK_FAILED = "The transaction failed its last check";
const NO_CHECK = "The last check before signing couldn’t run";

/** Why a signature request stopped before the wallet, by the host's code.
 * `{chain}` is where it was meant to run. */
const UNOPENED: Readonly<Record<string, string>> = {
  commit_service_unavailable: NO_ANSWER,
  commit_service_rate_limited: "Aomi’s transaction service was too busy",
  commit_service_rejected: REFUSED,
  commit_service_authorization_failed: REFUSED,
  commit_steps_protected: "Flash loans don’t run while {chain} is protected",
  commit_chain_unavailable: "Aomi can’t send on this network right now",
  commit_rpc_unavailable: "The network didn’t answer",
  commit_account_merging: "Your account is still being linked",
  evm_replay_failed: CHECK_FAILED,
  svm_simulation_failed: CHECK_FAILED,
  evm_replay_unavailable: NO_CHECK,
  evm_replay_incomplete: NO_CHECK,
  svm_simulation_unavailable: NO_CHECK,
  svm_blockhash_provider_unavailable: "The network didn’t answer",
};
/** The service may hold this request, or an earlier one like it. */
const UNSURE = new Set([
  "commit_service_conflict",
  "commit_service_internal",
  "commit_service_transport",
]);

/**
 * A signature request that ended before any wallet was asked, so nothing can
 * have been sent. Undefined when the result doesn't prove that.
 */
export function unopenedWallet(
  display: Display,
  result: unknown,
):
  | {
      title: string;
      chips: DisplayChip[];
      details: NonNullable<Display["details"]>;
    }
  | undefined {
  const record = parseRecord(result);
  if (display.icon !== "glyph:sign" || record?.status !== "preparation_failed")
    return undefined;
  const error = parseRecord(record.error);
  const said = [error?.service_error_code, error?.code].map(String);
  const why = said.find((code) => Object.hasOwn(UNOPENED, code));
  if (!why && said.some((code) => UNSURE.has(code))) return undefined;
  const wallet = display.chips.find((chip) => chip.kind === "wallet");
  const chain = display.chips.find((chip) => chip.kind === "chain");
  const known =
    why && UNOPENED[why]!.replace("{chain}", chain?.label ?? "this chain");
  const unsent = "Nothing was sent";
  return {
    title: "Not prepared",
    // A failed status is the one pill a narrow line never hides.
    chips: [
      {
        kind: "status",
        status: "failed",
        icon: "glyph:x",
        label: known ?? unsent,
      },
    ],
    details: [
      {
        label: "Why",
        value: known ?? "Aomi couldn’t prepare the request",
      },
      { label: "Money", value: unsent },
      ...(wallet ? [{ label: "Wallet", chip: wallet }] : []),
      ...(display.details ?? []).filter(({ label }) => label !== "Account"),
    ],
  };
}
