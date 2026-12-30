import { useMessage } from "@assistant-ui/react";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { useReplySend } from "@/thread/reply-prompts";
import { AomiButton } from "@/ui/aomi/button";
import { guidedVisual, type GuidedBlock } from "./guided-evidence";
import { SignInOffer, useOnboarding } from "./onboarding";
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

const checks = new Set(["balances", "positions", "loans"]);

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

export function GuidedNext({ block }: { block: GuidedBlock }) {
  const guest = useOnboarding();
  const account = useRuntimeAccount();
  const runtime = useOptionalAomiRuntime();
  // Direct and segmented answers both carry the durable response key.
  const reply = useMessage((s) => s.metadata?.custom?.aomiResponseMessageKey);
  const thread = runtime?.currentThreadId;
  const send = useReplySend();
  if (!send || !block.result) return null;
  const { action } = block.result;
  const { label, request } = readFor(action, block);
  const text =
    request +
    " Read only. Ask before changing my goal. Don’t prepare, sign or submit anything.";
  if (action.gate === "sign_in") {
    if (action.kind === "swap" || action.kind === "lend")
      return <SignInOffer continueRequest={text} />;
    const target =
      action.kind === "inspect" && checks.has(action.target)
        ? action.target
        : undefined;
    if (!target || !thread || typeof reply !== "string" || !reply)
      return <SignInOffer />;
    return (
      <SignInOffer
        check={{
          key: JSON.stringify([thread, reply, target]),
          label: `Sign in and check my ${target}`,
          request: `Read only: check my ${target} relevant to this question in authorized wallets. Explain any missing access. Don’t prepare, stage, sign or submit anything.`,
          ready:
            runtime?.isRemoteThread?.(thread) === true &&
            !(runtime.threadListRevalidating ?? runtime.threadListLoading) &&
            !runtime.threadListError,
        }}
      />
    );
  }
  if (!guest && account?.kind !== "user") return null;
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
