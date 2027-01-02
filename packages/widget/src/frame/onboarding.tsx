import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useChatViewFlag, useUser } from "@aomi-labs/react";
import { useWalletPicker } from "@/wallet/picker/wallet-picker-context";
import { useAomiWalletKit } from "@/wallet/context";
import { AomiButton } from "@/ui/aomi/button";
import {
  ClaudeMark,
  CursorMark,
  GrokMark,
  OpenAIMark,
} from "@/wallet/wallet-brands";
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
export const ExploreIdeas = createContext<(() => void) | null>(null);

/** How an agent reaches Aomi: a connection, or one prompt. */
export type AgentRoute = "mcp" | "skill";

export type Onboarding = {
  headline?: string;
  suggestions: readonly {
    label: string;
    prompt: string;
    askView?: true;
    /** Stands in for `context` on the card. A tap never sends it. */
    topic?: string;
    context?: string;
    source?: string;
    /** The story behind the label. */
    url?: string;
  }[];
  /** Ideas are still being researched. The composer works meanwhile. */
  loading?: boolean;
  /** The stories didn't load. Suggestions can still hold the host's own
   * questions. */
  failed?: boolean;
  /** That takes so long that the page says so. */
  slow?: boolean;
  /** A line from the host, in the copyright line's place while it is set. */
  notice?: ReactNode;
  refresh: () => void;
  onAdvance: () => void;
  onSuggestion?: () => void;
  onInvite: (event: "offered" | "dismissed" | "started" | "exhausted") => void;
  /** What a guest does in "Use Aomi in your agent". Only ids from our own
   * list, never their question. */
  onAgentSetup?: (
    event: "opened" | "app" | "route" | "action",
    choice: { agent: string; route: AgentRoute },
  ) => void;
};

export const OnboardingContext = createContext<Onboarding | undefined>(
  undefined,
);
export const useOnboarding = () => useContext(OnboardingContext);

export const hasStories = ({ suggestions, loading, failed }: Onboarding) =>
  suggestions.length > 0 && !loading && !failed;

/** Why there are no stories for now. */
export function StoriesNote({ loading, slow }: Onboarding) {
  if (!loading) return "Today’s stories didn’t load.";
  return slow
    ? "Today’s stories are taking a while."
    : "Reading today’s markets.";
}

/** What tapping an idea sends: its question, then the story and figure on its
 * card. A headline without a link is no story, so it stays behind. */
export function ideaMessage({
  label,
  prompt,
  context,
  source,
  url,
}: Onboarding["suggestions"][number]) {
  const story = url
    ? [label !== prompt && `“${label}”`, url].filter(Boolean)
    : [];
  const figure = context ? [context, source].filter(Boolean) : [];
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

/** The Solana wallet button stands in for the answer's own primary button. */
export const SolanaWalletAsked = createContext(false);

/** An answer with a Solana quote. A signed-in person without a Solana wallet
 * connects one, then refreshes the quote. Connecting sends nothing. */
export function SolanaQuoteAnswer({ children }: { children: ReactNode }) {
  const guest = useOnboarding();
  const account = useRuntimeAccount();
  const { accountStatus, wallets } = useAomiWalletKit();
  const { openPicker } = useWalletPicker();
  const enabled = useContext(ReplyPromptsEnabled);
  const send = useReplySend();
  const [asked, setAsked] = useState(false);
  const ready =
    enabled && !guest && account?.kind === "user" && accountStatus === "ready";
  // Agent and Privy wallets count, here or not. One whose signature was turned
  // down is connected but not the account's.
  const missing = !wallets.some(
    ({ family, state }) => family === "svm" && state !== "unlinked",
  );
  if (ready && missing && !asked) setAsked(true);
  return (
    <SolanaWalletAsked.Provider value={asked}>
      {children}
      {asked && ready && (missing || send) && (
        <AomiButton
          variant="primary"
          className="mt-4 h-10 px-5"
          onClick={() =>
            missing
              ? openPicker()
              : send?.(CONTINUE_REQUEST, "onboardingContinue")
          }
        >
          {missing ? "Connect a Solana wallet" : "Continue"}
        </AomiButton>
      )}
    </SolanaWalletAsked.Provider>
  );
}

type Check = { key: string; label: string; request: string; ready: boolean };

// Only a guest who asks for it loads the drawer.
const loadAgentSetup = () => import("./agent-setup");
const AgentSetup = lazy(loadAgentSetup);
const ignore = () => {};

/** Another way forward from an answer: the same question in the guest's own
 * agent. */
function UseInAgent() {
  const onEvent = useOnboarding()?.onAgentSetup ?? ignore;
  const [open, setOpen] = useState<boolean>();
  const preload = () => void loadAgentSetup().catch(ignore);
  return (
    <Dialog.Root
      open={Boolean(open)}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) onEvent("opened", { agent: "claude", route: "mcp" });
      }}
    >
      <Dialog.Trigger
        className="aui-use-in-agent type-control"
        onPointerEnter={preload}
        onFocus={preload}
        // A second tap while the drawer loads doesn't call it off.
        onClick={(event) => open && event.preventDefault()}
      >
        <span aria-hidden>
          {[ClaudeMark, OpenAIMark, CursorMark, GrokMark].map((Mark, i) => (
            <span key={i}>
              <Mark size={12.5} />
            </span>
          ))}
        </span>
        Use Aomi in your agent
      </Dialog.Trigger>
      {open !== undefined && (
        <Suspense>
          <AgentSetup onEvent={onEvent} />
        </Suspense>
      )}
    </Dialog.Root>
  );
}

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
  const walletAsked = useContext(SolanaWalletAsked);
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
  if (walletAsked) return quiet;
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
        {quiet}
      </div>
    );
  }
  return (
    <Invite
      check={check}
      inAgent={!check}
      onInvite={mode.onInvite}
      onDismiss={() => dismiss(true)}
    >
      {quiet}
    </Invite>
  );
}

export function Invite({
  exhausted,
  check,
  inAgent,
  onInvite,
  onDismiss,
  children,
}: {
  /** The guest has used up the free allowance. */
  exhausted?: boolean;
  check?: Check;
  /** It follows an answer, so the question can go on in their own agent. */
  inAgent?: boolean;
  onInvite: Onboarding["onInvite"];
  onDismiss?: () => void;
  /** Other ways forward. */
  children?: ReactNode;
}) {
  const { openPicker } = useWalletPicker();
  const event = exhausted ? "exhausted" : "offered";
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
          openPicker({ chooseSignIn: true, continueKey: check?.key });
        }}
      >
        {check?.label ?? (exhausted ? "Sign in" : "Sign up to continue")}
      </AomiButton>
      {inAgent && <UseInAgent />}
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
