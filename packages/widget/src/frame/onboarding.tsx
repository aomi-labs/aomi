import { createContext, useContext, useEffect } from "react";
import { useChatViewFlag, useUser } from "@aomi-labs/react";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { ReplyPromptsEnabled, ReplySendBlocked } from "@/thread/reply-prompts";

export type Onboarding = {
  headline?: string;
  suggestions: readonly {
    label: string;
    prompt: string;
    topic?: string;
    context?: string;
    source?: string;
  }[];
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

export function SignInOffer() {
  const mode = useOnboarding();
  const enabled = useContext(ReplyPromptsEnabled);
  const blocked = useContext(ReplySendBlocked);
  const [dismissed, dismiss] = useChatViewFlag("guest-invite-dismissed", false);
  if (!mode || !enabled || blocked || dismissed) return null;
  return <Invite onInvite={mode.onInvite} onDismiss={() => dismiss(true)} />;
}

export function Invite({
  onInvite,
  onDismiss,
}: {
  onInvite: Onboarding["onInvite"];
  onDismiss?: () => void;
}) {
  const { openPicker } = useWalletPicker();
  const event = onDismiss ? "offered" : "exhausted";
  useEffect(() => {
    onInvite(event);
  }, [onInvite, event]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <AomiButton
        onClick={() => {
          onInvite("started");
          openPicker();
        }}
      >
        {onDismiss ? "Sign in to continue" : "Sign in"}
      </AomiButton>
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
