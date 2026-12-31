import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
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
/** Where a phone keeps a result's sign-in button: above the message box, so a
 * long answer can't push it out of view. Undefined when it stays in the answer,
 * null until the place is on the page. */
export const SignInSlot = createContext<HTMLElement | null | undefined>(
  undefined,
);
/** The same place on a laptop's short window. A next step goes there only when
 * the words above leave it no room. Null everywhere else. */
export const ShortPageSlot = createContext<HTMLElement | null>(null);
export const ExploreIdeas = createContext<(() => void) | null>(null);

export type Onboarding = {
  headline?: string;
  suggestions: readonly {
    label: string;
    prompt: string;
    askView?: true;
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

/** Stories have been loading for so long that the page says so. */
const StoriesSlow = createContext(false);
const SLOW_MS = 15_000;

export function OnboardingProvider({
  onboarding,
  children,
}: {
  onboarding?: Onboarding;
  children: ReactNode;
}) {
  const [slow, setSlow] = useState(false);
  const waiting = Boolean(
    onboarding?.loading && !onboarding.suggestions.length,
  );
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [waiting]);
  return (
    <OnboardingContext.Provider value={onboarding}>
      <StoriesSlow.Provider value={slow}>{children}</StoriesSlow.Provider>
    </OnboardingContext.Provider>
  );
}

/** Why there are no stories for now. */
export function StoriesNote({ loading }: { loading?: boolean }) {
  const slow = useContext(StoriesSlow);
  if (!loading) return "Today’s stories didn’t load.";
  return slow
    ? "Today’s stories are taking a while."
    : "Reading today’s markets.";
}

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

type Check = { key: string; label: string; request: string; ready: boolean };

export function SignInOffer({
  others = "",
  check,
  continueRequest = CONTINUE_REQUEST,
}: {
  others?: string;
  check?: Check;
  continueRequest?: string;
}) {
  const mode = useOnboarding();
  const account = useRuntimeAccount();
  const enabled = useContext(ReplyPromptsEnabled);
  const blocked = useContext(ReplySendBlocked);
  const send = useReplySend();
  const [dismissed, dismiss] = useChatViewFlag("guest-invite-dismissed", false);
  const { takeLogin } = useWalletPicker();
  useEffect(() => {
    if (
      !mode &&
      account?.kind === "user" &&
      check?.ready &&
      !dismissed &&
      send &&
      takeLogin?.(check.key, account.id)
    )
      send(check.request, "onboardingContinue");
  }, [account, check, dismissed, mode, send, takeLogin]);
  if (!enabled || blocked || (!mode && account?.kind !== "user")) return null;
  const quiet = send && others ? <ReplyPrompts source={others} /> : null;
  if (dismissed) return mode ? quiet : null;
  if (!mode) {
    if (!send || (check && !check.ready)) return null;
    const request = check?.request ?? continueRequest;
    return (
      <div className="mt-4 flex flex-col items-start gap-2">
        <AomiButton
          variant="primary"
          className="h-10 px-5"
          onClick={() => send(request, "onboardingContinue")}
        >
          {check ? "Check now" : "Continue"}
        </AomiButton>
        <p className="type-meta text-aomi-muted">{request}</p>
        {quiet}
      </div>
    );
  }
  return (
    <Invite
      check={check}
      onInvite={mode.onInvite}
      onDismiss={() => dismiss(true)}
    >
      {quiet}
    </Invite>
  );
}

export function Invite({
  check,
  onInvite,
  onDismiss,
  children,
}: {
  check?: Check;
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
          openPicker(
            check
              ? {
                  purpose: { text: check.request },
                  continueKey: check.key,
                }
              : undefined,
          );
        }}
      >
        {check?.label ?? (onDismiss ? "Sign in to continue" : "Sign in")}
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
