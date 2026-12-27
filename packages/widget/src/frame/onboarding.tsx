import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useChatViewFlag, useUser } from "@aomi-labs/react";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { AomiButton } from "@/ui/aomi/button";
import { useRuntimeAccount } from "./runtime-account";
import { planRows, type PlanRow } from "@aomi-labs/client/trace";
import { Reply } from "@/thread/reference-preview/labels";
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

// The server independently checks guest status. This hint only selects copy.
export function OnboardingHint() {
  const { addExtValue, removeExtValue } = useUser();
  useEffect(() => {
    addExtValue("onboarding", true);
    return () => removeExtValue("onboarding");
  }, [addExtValue, removeExtValue]);
  return null;
}

/** Sent as it is. Nothing the agent wrote, such as a plan row, a question or an
 * option's label, may join a message the visitor sends as their own. */
export const QUOTE_REQUEST =
  "Look up a fresh quote for the estimate in this conversation. Read only: don’t prepare, stage, sign or submit anything. Ask me first if the asset, side, amount or venue is unclear.";

/** The reply's call to action. A guest signs in with the plan attached. Read
 * after sign-in, a reply with a plan can ask for a fresh quote. The plan is
 * still an estimate, and the visitor's answers do not confirm it. */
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
  const rows = planRows(plan, useContext(Reply)?.facts);
  const [dismissed, dismiss] = useChatViewFlag("guest-invite-dismissed", false);
  if (mode ? !enabled || blocked || dismissed : account?.kind !== "user")
    return null;
  const quiet = send && others ? <ReplyPrompts source={others} /> : null;
  if (!mode) {
    if (!send || !rows.length) return quiet;
    return (
      <div className="mt-4 flex flex-col items-start gap-2">
        <AomiButton
          variant="primary"
          className="h-10 px-5"
          onClick={() => send(QUOTE_REQUEST)}
        >
          Get a fresh quote
        </AomiButton>
        <p className="type-meta text-aomi-muted">{QUOTE_REQUEST}</p>
        {quiet}
      </div>
    );
  }
  return (
    <Invite
      onInvite={mode.onInvite}
      onDismiss={() => dismiss(true)}
      rows={rows}
    >
      {quiet}
    </Invite>
  );
}

export function Invite({
  onInvite,
  onDismiss,
  rows = [],
  children,
}: {
  onInvite: Onboarding["onInvite"];
  onDismiss?: () => void;
  rows?: PlanRow[];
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
