import { useContext, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMessage } from "@assistant-ui/react";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { useReplySend } from "@/thread/reply-prompts";
import { AomiButton } from "@/ui/aomi/button";
import { useIsomorphicLayoutEffect } from "@/ui/aomi/motion";
import { guidedVisual, type GuidedBlock } from "./guided-evidence";
import {
  CONTINUE_REQUEST,
  ShortPageSlot,
  SignInOffer,
  SignInSlot,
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

function InSignInSlot({ children }: { children: ReactNode }) {
  const slot = useContext(SignInSlot);
  if (slot === undefined) return children;
  return slot && createPortal(children, slot);
}

/** On a short window a result that is too long for the page hands its next step
 * to the place above the message box, so there is always one in view. */
function InView({
  slot,
  children,
}: {
  slot: HTMLElement;
  children: ReactNode;
}) {
  const place = useRef<HTMLDivElement>(null);
  // One element that moves, so the step is never mounted, or counted, twice.
  const [step] = useState(() => {
    const element = document.createElement("div");
    element.className = "flex";
    return element;
  });
  useIsomorphicLayoutEffect(() => {
    const node = place.current!;
    node.append(step);
    const page = node.closest<HTMLElement>(".aui-thread-viewport");
    const words = node.closest(".aui-exchange");
    if (!page || !words || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      // Opening the details is reading: the button stays where it is.
      if (words.querySelector(".aui-guided-details[open]")) return;
      const top =
        node.getBoundingClientRect().top -
        page.getBoundingClientRect().top +
        page.scrollTop;
      // The place above the message box takes its height from the page.
      const room = page.clientHeight + slot.offsetHeight - top;
      const long = step.hasChildNodes() && step.offsetHeight > room;
      const to = long ? slot : node;
      if (step.parentNode !== to) to.append(step);
    };
    fit();
    const sizes = new ResizeObserver(fit);
    for (const element of [page, words]) sizes.observe(element);
    return () => {
      sizes.disconnect();
      step.remove();
    };
  }, [slot, step]);
  return <div ref={place}>{createPortal(children, step)}</div>;
}

export function GuidedNext({ block }: { block: GuidedBlock }) {
  const slot = useContext(ShortPageSlot);
  const next = <NextStep block={block} />;
  return slot ? <InView slot={slot}>{next}</InView> : next;
}

function NextStep({ block }: { block: GuidedBlock }) {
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
