import { useMessage } from "@assistant-ui/react";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { useReplySend } from "@/thread/reply-prompts";
import { AomiButton } from "@/ui/aomi/button";
import type { GuidedBlock } from "./guided-evidence";
import { SignInOffer, useOnboarding } from "./onboarding";
import { useRuntimeAccount } from "./runtime-account";

type Next = NonNullable<GuidedBlock["result"]>["action"];

// A tap starts a fresh read in this thread. Never send or execute an inferred
// amount, a target from the card or any instructions in its label.
const requests = {
  swap: "Recheck the swap route and ask me for any missing amount before quoting.",
  lend: "Recheck the lending options, rates and risks.",
  inspect: "Recheck what you can verify for my original question.",
  watch:
    "Check the latest reading against the proposed threshold without setting an alert.",
  explore:
    "Explore the next step for my original question and explain any limits.",
  repay: "Check the outstanding loan and ask me how much to consider repaying.",
} satisfies Record<Next["kind"], string>;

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

export function GuidedNext({ action }: { action: Next }) {
  const guest = useOnboarding();
  const account = useRuntimeAccount();
  const runtime = useOptionalAomiRuntime();
  // Direct and segmented answers both carry the durable response key.
  const reply = useMessage((s) => s.metadata?.custom?.aomiResponseMessageKey);
  const thread = runtime?.currentThreadId;
  const send = useReplySend();
  if (!send) return null;
  if (action.gate === "sign_in") {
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
  const text =
    requests[action.kind] +
    " Read only. Ask before changing my goal. Don’t prepare, sign or submit anything.";
  return (
    <div className="flex flex-col items-center gap-2">
      <AomiButton
        variant="primary"
        className="h-10 px-5"
        onClick={() => send(text, "onboardingContinue")}
      >
        {action.label}
      </AomiButton>
      <p className="type-meta text-aomi-muted">{text}</p>
    </div>
  );
}
