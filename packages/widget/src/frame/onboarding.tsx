import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useMessage } from "@assistant-ui/react";
import {
  useChatViewFlag,
  useOptionalAomiRuntime,
  useUser,
} from "@aomi-labs/react";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { useRuntimeAccount } from "./runtime-account";
import { planRows } from "@/thread/reply-plan";
import { reviewRequest } from "@/thread/reply-review";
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

// The server independently checks guest status. This hint only selects copy.
export function OnboardingHint() {
  const { addExtValue, removeExtValue } = useUser();
  useEffect(() => {
    addExtValue("onboarding", true);
    return () => removeExtValue("onboarding");
  }, [addExtValue, removeExtValue]);
  return null;
}

/** The reply's call to action. A guest signs in with the plan attached. Read
 * after sign-in, a plan the visitor answered questions for can ask for a fresh
 * quote. The reply never words either button or the message it sends. */
export function SignInOffer({
  others = "",
  plan = "",
}: {
  others?: string;
  plan?: string;
}) {
  const mode = useOnboarding();
  const account = useRuntimeAccount();
  const enabled = useContext(ReplyPromptsEnabled);
  const blocked = useContext(ReplySendBlocked);
  const send = useReplySend();
  const events = useOptionalAomiRuntime()?.events ?? [];
  const turnId = useMessage(
    ({ metadata }) => metadata?.custom?.aomiTurnId as string | undefined,
  );
  const [dismissed, dismiss] = useChatViewFlag("guest-invite-dismissed", false);
  if (mode ? !enabled || blocked || dismissed : account?.kind !== "user")
    return null;
  const quiet = send && others ? <ReplyPrompts source={others} /> : null;
  if (!mode) {
    const request = planRows(plan).length
      ? reviewRequest(events, turnId)
      : null;
    if (!send || !request) return quiet;
    return (
      <div className="mt-4 flex flex-col items-start gap-2">
        <AomiButton
          variant="primary"
          className="h-10 px-5"
          onClick={() => send(request)}
        >
          Get a fresh quote
        </AomiButton>
        <p className="type-meta text-aomi-muted [overflow-wrap:anywhere] whitespace-pre-line">
          {request}
        </p>
        {quiet}
      </div>
    );
  }
  return (
    <Invite
      onInvite={mode.onInvite}
      onDismiss={() => dismiss(true)}
      plan={plan}
    >
      {quiet}
    </Invite>
  );
}

export function Invite({
  onInvite,
  onDismiss,
  plan = "",
  children,
}: {
  onInvite: Onboarding["onInvite"];
  onDismiss?: () => void;
  plan?: string;
  /** Other ways forward. */
  children?: ReactNode;
}) {
  const { openPicker } = useWalletPicker();
  const rows = planRows(plan);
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
            rows.length
              ? {
                  purpose: {
                    text: "Your plan, a research estimate",
                    plan: rows,
                  },
                }
              : undefined,
          );
        }}
      >
        {rows.length
          ? "Sign in to review"
          : onDismiss
            ? "Sign in to continue"
            : "Sign in"}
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
