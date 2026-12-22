import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useChatViewFlag, useUser } from "@aomi-labs/react";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { planRows } from "@/thread/reply-plan";
import {
  ReplyPromptsEnabled,
  ReplySendBlocked,
  useReplySend,
} from "@/thread/reply-prompts";

export type OpeningLevel = "new" | "everyday" | "pro";
export type OpeningSector =
  | "holdings"
  | "spot"
  | "stables"
  | "prediction"
  | "perps"
  | "stocks_rwa"
  | "memes";
export type OpeningNewsType =
  | "decision"
  | "political"
  | "report"
  | "shock"
  | "crypto_event"
  | "attention"
  | "rate";
/** One answer. `context` is a live, sourced string such as "YES 41¢ · ticker". */
export type OpeningChoice = { id: string; label: string; context?: string };
/** A view to take. `ask` is the message sent, with `{size}` for the size label. */
export type OpeningThesis = OpeningChoice & { ask: string };
/** A card's validated spine: one view question, then one size question. */
export type OpeningTemplate = {
  id: string;
  instance: string;
  expiresAt: string;
  level: OpeningLevel;
  sector: OpeningSector;
  news: {
    type: OpeningNewsType;
    source: string;
    at: string;
    url?: string;
    frozen?: boolean;
  };
  thesis: { question: string; options: readonly OpeningThesis[] };
  size: { question: string; options: readonly OpeningChoice[] };
};

export type Onboarding = {
  headline?: string;
  suggestions: readonly {
    label: string;
    prompt: string;
    topic?: string;
    context?: string;
    source?: string;
    template?: OpeningTemplate;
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
  const enabled = useContext(ReplyPromptsEnabled);
  const blocked = useContext(ReplySendBlocked);
  const send = useReplySend();
  const [dismissed, dismiss] = useChatViewFlag("guest-invite-dismissed", false);
  if (mode ? !enabled || blocked || dismissed : !label || !send) return null;
  const alternatives = send && others ? others.split("\n") : [];
  const quiet = alternatives.map((line) => {
    const [text = "", prompt = text] = line.split("|");
    return (
      <AomiButton
        key={line}
        variant="ghost"
        className="border-aomi-border bg-aomi-bg h-10 px-4"
        onClick={() => send?.(prompt)}
      >
        {text}
      </AomiButton>
    );
  });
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
      {quiet.length ? quiet : undefined}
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
  /** Other ways forward. They replace "Keep exploring". */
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
      {onDismiss && !children && (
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
