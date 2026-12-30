import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useChatViewFlag, useUser } from "@aomi-labs/react";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { useRuntimeAccount } from "./runtime-account";
import {
  ReplyPrompts,
  ReplyPromptsEnabled,
  ReplySendBlocked,
  useReplySend,
} from "@/thread/reply-prompts";

// Navigation is local to the current transcript and never posts a chat turn.
export const GuidedQuestionSlot = createContext<HTMLElement | null>(null);
export const ExploreIdeas = createContext<(() => void) | null>(null);

export type Onboarding = {
  headline?: string;
  suggestions: readonly {
    label: string;
    prompt: string;
    candidateActions?: readonly { intent: string; action: string }[];
    topic?: string;
    context?: string;
    source?: string;
    /** The story behind the label. */
    url?: string;
  }[];
  /** Ideas are still being researched. The composer works meanwhile. */
  loading?: boolean;
  refresh: () => void;
  onAdvance: () => void;
  onSuggestion?: () => void;
  onInvite: (event: "offered" | "dismissed" | "started" | "exhausted") => void;
};

export const OnboardingContext = createContext<Onboarding | undefined>(
  undefined,
);
export const useOnboarding = () => useContext(OnboardingContext);

/** What tapping an idea sends: everything its card shows and nothing else. */
export function ideaMessage({
  label,
  prompt,
  context,
  source,
  url,
}: Onboarding["suggestions"][number]) {
  const story = [label !== prompt && `“${label}”`, url].filter(Boolean);
  const figure = [context, source].filter(Boolean);
  return [
    prompt,
    story.length && `Story: ${story.join(" ")}`,
    figure.length && `Figure: ${figure.join(" · ")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

// The host checks guest status before applying the guided turn restrictions.
export function OnboardingHint() {
  const { addExtValue, removeExtValue } = useUser();
  useEffect(() => {
    addExtValue("onboarding", true);
    return () => removeExtValue("onboarding");
  }, [addExtValue, removeExtValue]);
  return null;
}

/** Only sent on an explicit click. Never interpolate agent-provided text. */
export const CONTINUE_REQUEST =
  "Continue from my last question. Read only: check relevant balances or fresh quotes if needed. Ask if anything is unclear. Don’t prepare, stage, sign or submit anything.";

export function SignInOffer({
  others = "",
  benefit,
}: {
  others?: string;
  benefit?: string;
}) {
  const mode = useOnboarding();
  const account = useRuntimeAccount();
  const enabled = useContext(ReplyPromptsEnabled);
  const blocked = useContext(ReplySendBlocked);
  const send = useReplySend();
  const [dismissed, dismiss] = useChatViewFlag("guest-invite-dismissed", false);
  if (!enabled || blocked || (!mode && account?.kind !== "user")) return null;
  const quiet = send && others ? <ReplyPrompts source={others} /> : null;
  if (dismissed) return mode ? quiet : null;
  if (!mode) {
    if (!send) return null;
    return (
      <div className="mt-4 flex flex-col items-start gap-2">
        <AomiButton
          variant="primary"
          className="h-10 px-5"
          onClick={() => send(CONTINUE_REQUEST, "onboardingContinue")}
        >
          Continue
        </AomiButton>
        <p className="type-meta text-aomi-muted">{CONTINUE_REQUEST}</p>
        {quiet}
      </div>
    );
  }
  return (
    <>
      {benefit && <p>{benefit}</p>}
      <Invite onInvite={mode.onInvite} onDismiss={() => dismiss(true)}>
        {quiet}
      </Invite>
    </>
  );
}

export function Invite({
  onInvite,
  onDismiss,
  children,
}: {
  onInvite: Onboarding["onInvite"];
  onDismiss?: () => void;
  /** Other ways forward. */
  children?: ReactNode;
}) {
  const { openPicker } = useWalletPicker();
  const event = onDismiss ? "offered" : "exhausted";
  useEffect(() => {
    onInvite(event);
  }, [onInvite, event]);
  return (
    <div className="aui-guest-invite mt-4 flex flex-wrap items-center gap-2">
      <AomiButton
        variant="primary"
        className="h-10 px-5"
        onClick={() => {
          onInvite("started");
          openPicker(undefined);
        }}
      >
        {onDismiss ? "Sign in to continue" : "Sign in"}
      </AomiButton>
      {children}
      {onDismiss && (
        <AomiButton
          variant="ghost"
          onClick={() => {
            onInvite("dismissed");
            onDismiss();
          }}
        >
          Keep exploring
        </AomiButton>
      )}
    </div>
  );
}
