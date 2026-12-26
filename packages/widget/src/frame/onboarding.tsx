import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useChatViewFlag, useUser } from "@aomi-labs/react";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { useRuntimeAccount } from "./runtime-account";
import { planRows } from "@/thread/reply-plan";
import {
  ReplyPrompts,
  ReplyPromptsEnabled,
  ReplySendBlocked,
  useReplySend,
} from "@/thread/reply-prompts";

export type Onboarding = {
  headline?: string;
  suggestions: readonly {
    label: string;
    prompt: string;
    topic?: string;
    context?: string;
    source?: string;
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

// The server independently checks guest status. This hint only selects copy.
export function OnboardingHint() {
  const { addExtValue, removeExtValue } = useUser();
  useEffect(() => {
    addExtValue("onboarding", true);
    return () => removeExtValue("onboarding");
  }, [addExtValue, removeExtValue]);
  return null;
}

/** The reply's call to action. A guest signs in with the plan attached. The
 * same reply, read after sign-in, sends the action as a normal message. */
export function SignInOffer({
  label,
  others = "",
  plan = "",
}: {
  label?: string;
  others?: string;
  plan?: string;
}) {
  const mode = useOnboarding();
  const account = useRuntimeAccount();
  const enabled = useContext(ReplyPromptsEnabled);
  const blocked = useContext(ReplySendBlocked);
  const send = useReplySend();
  const [dismissed, dismiss] = useChatViewFlag("guest-invite-dismissed", false);
  if (
    mode
      ? !enabled || blocked || dismissed
      : account?.kind !== "user" || !label || !send
  )
    return null;
  const quiet = send && others ? <ReplyPrompts source={others} /> : null;
  if (!mode)
    return (
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <AomiButton
          variant="primary"
          className="h-10 px-5"
          onClick={() => send?.(label!)}
        >
          {label}
        </AomiButton>
        {quiet}
      </div>
    );
  return (
    <Invite
      onInvite={mode.onInvite}
      onDismiss={() => dismiss(true)}
      label={label || undefined}
      plan={plan}
    >
      {quiet}
    </Invite>
  );
}

export function Invite({
  onInvite,
  onDismiss,
  label,
  plan = "",
  children,
}: {
  onInvite: Onboarding["onInvite"];
  onDismiss?: () => void;
  label?: string;
  plan?: string;
  /** Other ways forward. */
  children?: ReactNode;
}) {
  const { openPicker } = useWalletPicker();
  const event = onDismiss ? "offered" : "exhausted";
  useEffect(() => {
    onInvite(event);
  }, [onInvite, event]);
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <AomiButton
        variant="primary"
        className="h-10 px-5"
        onClick={() => {
          onInvite("started");
          openPicker(
            label
              ? { purpose: { text: label, plan: planRows(plan) } }
              : undefined,
          );
        }}
      >
        {label ?? (onDismiss ? "Sign in to continue" : "Sign in")}
      </AomiButton>
      {children}
      {onDismiss && (
        <button
          type="button"
          className="type-control text-aomi-muted hover:underline"
          onClick={() => {
            onInvite("dismissed");
            onDismiss();
          }}
        >
          Keep exploring
        </button>
      )}
    </div>
  );
}
