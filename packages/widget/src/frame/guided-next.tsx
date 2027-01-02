import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMessage } from "@assistant-ui/react";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { useReplySend } from "@/thread/reply-prompts";
import { AomiButton } from "@/ui/aomi/button";
import { guidedVisual, type GuidedBlock } from "./guided-evidence";
import {
  CONTINUE_REQUEST,
  SignInOffer,
  SignInSlot,
  SolanaWalletAsked,
  useOnboarding,
} from "./onboarding";
import { useRuntimeAccount } from "./runtime-account";

type Next = NonNullable<GuidedBlock["result"]>["action"];

// A tap starts a fresh read in this thread. Never send or execute an inferred
// amount, a target from the card or any instructions in its label.
const requests = {
  swap: "Recheck the swap route and ask me for any missing amount before quoting.",
  lend: "Recheck the lending options, rates and risks.",
  inspect: "Recheck what you can verify for my original question.",
  watch: {
    low: "Compare the latest reading with the low of the previous range. Don’t set an alert.",
    high: "Compare the latest reading with the high of the previous range. Don’t set an alert.",
  },
  explore:
    "Explore the next step for my original question and explain any limits.",
  repay: "Check the outstanding loan and ask me how much to consider repaying.",
} satisfies Record<Next["kind"], string | Record<"low" | "high", string>>;

const READ_ONLY =
  " Read only. Ask before changing my goal. Don’t prepare, sign or submit anything.";

const checks = new Set(["balances", "positions", "loans"]);
const checkFor = (target: string) => ({
  label: `Sign in and check my ${target}`,
  request: `Read only: check my ${target} relevant to this question in authorized wallets. Explain any missing access. Don’t prepare, stage, sign or submit anything.`,
});

export function validNext(action: Next) {
  return (
    typeof action?.target === "string" &&
    action.target.trim() &&
    typeof action.label === "string" &&
    action.label.trim() &&
    (action.gate === "guest" || action.gate === "sign_in") &&
    Object.hasOwn(requests, action.kind)
  );
}

function readFor(action: Next, block: GuidedBlock) {
  if (action.kind !== "watch")
    return { label: action.label, request: requests[action.kind] };

  const { triggerRef, target } = action;
  if (
    triggerRef &&
    block.evidence?.[triggerRef]?.subject === target &&
    guidedVisual(block)?.relation === "range"
  ) {
    for (const edge of ["low", "high"] as const)
      if (block.visual?.refs[edge] === triggerRef)
        return {
          label: "Check the range " + edge,
          request: requests.watch[edge],
        };
  }
  return { label: "Explore alternatives", request: requests.explore };
}

/** The answer names no concrete next step. */
export function onlyExplores(action: Next, block: GuidedBlock) {
  return (
    action.gate === "guest" &&
    readFor(action, block).request === requests.explore
  );
}

// The button's name when the answer that offered it can't tell.
const names = new Map<string, string>([
  [requests.swap + READ_ONLY, "Recheck the swap route"],
  [requests.lend + READ_ONLY, "Recheck the lending options"],
  [requests.inspect + READ_ONLY, "Recheck my question"],
  [requests.watch.low + READ_ONLY, "Check the range low"],
  [requests.watch.high + READ_ONLY, "Check the range high"],
  [requests.explore + READ_ONLY, "Explore alternatives"],
  [requests.repay + READ_ONLY, "Check the loan"],
  [CONTINUE_REQUEST, "Continue"],
  ...[...checks].map((target): [string, string] => {
    const { request, label } = checkFor(target);
    return [request, label];
  }),
]);

/** The name of the button that sent this text, or undefined when a person wrote
 * it. Only the whole, exact request counts. */
export function fixedRequestLabel(text: string, answer?: GuidedBlock) {
  const name = names.get(text.trim());
  const action = answer?.result?.action;
  if (!name || !action || !validNext(action)) return name;
  const { label, request } = readFor(action, answer);
  if (request + READ_ONLY !== text.trim()) return name;
  // A read that waits for a sign-in is sent by the "Continue" that follows it.
  return action.gate === "sign_in" ? "Continue" : label;
}

export function InSignInSlot({ children }: { children: ReactNode }) {
  const slot = useContext(SignInSlot);
  if (slot === undefined) return children;
  return slot && createPortal(children, slot);
}

export function GuidedNext({ block }: { block: GuidedBlock }) {
  const guest = useOnboarding();
  const account = useRuntimeAccount();
  const runtime = useOptionalAomiRuntime();
  // Direct and segmented answers both carry the durable response key.
  const reply = useMessage((s) => s.metadata?.custom?.aomiResponseMessageKey);
  const thread = runtime?.currentThreadId;
  const send = useReplySend();
  const walletAsked = useContext(SolanaWalletAsked);
  if (!send || !block.result) return null;
  const { action } = block.result;
  const { label, request } = readFor(action, block);
  const text = request + READ_ONLY;
  if (action.gate === "sign_in") {
    if (action.kind === "swap" || action.kind === "lend")
      return (
        <InSignInSlot>
          <SignInOffer continueRequest={text} />
        </InSignInSlot>
      );
    const target =
      action.kind === "inspect" && checks.has(action.target)
        ? action.target
        : undefined;
    if (!target || !thread || typeof reply !== "string" || !reply)
      return (
        <InSignInSlot>
          <SignInOffer />
        </InSignInSlot>
      );
    return (
      <InSignInSlot>
        <SignInOffer
          check={{
            key: JSON.stringify([thread, reply, target]),
            ...checkFor(target),
            ready:
              runtime?.isRemoteThread?.(thread) === true &&
              !(runtime.threadListRevalidating ?? runtime.threadListLoading) &&
              !runtime.threadListError,
          }}
        />
      </InSignInSlot>
    );
  }
  if (walletAsked || (!guest && account?.kind !== "user")) return null;
  return (
    <AomiButton
      variant="primary"
      className="h-10 px-5"
      title="Looks things up only. Nothing is bought or sold."
      aria-description="Looks things up only. Nothing is bought or sold."
      onClick={() => send(text, "onboardingContinue")}
    >
      {label}
    </AomiButton>
  );
}
