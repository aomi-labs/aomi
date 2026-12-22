"use client";

import { cn } from "@/lib/cn";
import {
  ArrowDownIcon,
  ArrowsClockwiseIcon,
  ArrowsLeftRightIcon,
  ArrowUpIcon,
  BankIcon,
  CheckIcon,
  CircleNotchIcon,
  CoinsIcon,
  CopyIcon,
  CubeIcon,
  ImageIcon,
  MagnifyingGlassIcon,
  PaperPlaneTiltIcon,
  PencilSimpleIcon,
  PlugsIcon,
  PlusIcon,
  ShieldCheckIcon,
  SquareIcon,
  TrendUpIcon,
} from "@/icons/ui-icons";

import {
  ActionBarPrimitive,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
} from "@assistant-ui/react";

import type { ComponentProps, FC, FormEvent } from "react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { LazyMotion, MotionConfig, domMax } from "motion/react";
import * as m from "motion/react-m";

import { Button } from "@/ui/button";
import { AomiButton } from "@/ui/aomi/button";
import { Skeleton } from "@/ui/skeleton";
import { MarkdownText } from "./markdown-text";
import { ToolFallback } from "./tool-fallback";
import { ReplySendBlocked } from "./reply-prompts";
import { AssistantTurnParts } from "./assistant-turn-parts";
import { ReportCard } from "@/scheduled/cards";
import type { SpawnedThreadCompletedEvent } from "@aomi-labs/client";
import { workLimitNotice } from "./notice-codes";
import { expandPositions } from "@/composer/capability-composer/positions";
import { QuestionDock } from "@/composer/question/question-dock";
import { TooltipIconButton } from "./tooltip-icon-button";

import {
  useAomiDisplayCache,
  useOptionalAomiRuntime,
  useThreadContext,
  useThreadTaskRuns,
} from "@aomi-labs/react";
import { AgentIndicator } from "@/controls/agent-indicator";
import { useComposerControl } from "@/frame/aomi-frame";
import {
  copySelection,
  copyMessage,
} from "@/composer/capability-composer/clipboard";
import { AomiMark } from "@/ui/aomi-mark";
import { AssistantMessageRow } from "./assistant-message-row";
import { ActivitySidebar } from "@/sidebar/activity/activity-sidebar";
import { ModelSelect } from "@/controls/model-select";
import {
  SafetySelect,
  ThreadSafetyProvider,
  useThreadSafety,
} from "@/controls/safety-select";
import { ApiKeyInput } from "@/controls/api-key-input";
import { NetworkSelect } from "@/controls/network-select";
import { ConnectButton } from "@/wallet/connect-button";
import {
  PaymentRequiredGate,
  CreditNotice,
} from "@/controls/payment-required-gate";
import {
  CapabilityMessageText,
  useMessageCapabilityHints,
} from "./capability-message-text";
import {
  useThread,
  useComposer,
  useComposerRuntime,
  useMessage,
  useThreadRuntime,
} from "@assistant-ui/react";
import {
  CapabilityComposerProvider,
  EditCapabilityComposerProvider,
  useCapabilityComposer,
} from "@/composer/capability-composer/provider";
import { CapabilityMentionInput } from "@/composer/capability-composer/input";

import { TraceAttributionProvider } from "./trace-attribution";
import { testIds } from "@/test-ids";
import { useChatScroll } from "./use-chat-scroll";

export const Thread: FC = () => {
  const runtime = useOptionalAomiRuntime();
  return (
    <ThreadBody
      hasRuntime={Boolean(runtime)}
      isReviewingAction={Boolean(runtime?.pendingActions.length)}
    />
  );
};

// Runtime events still reach native messages and activity directly. The static
// transcript providers need only these two runtime conditions from the parent.
const ThreadBody = memo(function ThreadBody({
  hasRuntime,
  isReviewingAction,
}: {
  hasRuntime: boolean;
  isReviewingAction: boolean;
}) {
  const loading = useThread((thread) => thread.isLoading);
  const { restoring, viewportProps } = useChatScroll(
    loading,
    isReviewingAction,
  );
  const composerControl = useComposerControl();
  const controlBarProps = composerControl.controlBarProps ?? {};

  return (
    <CapabilityComposerProvider
      routing={controlBarProps.routing}
      initialAgentTag={controlBarProps.initialAgentTag}
    >
      <ThreadSafetyProvider
        enabled={composerControl.enabled && !controlBarProps.hideSafety}
      >
        <TraceAttributionProvider>
          <LazyMotion features={domMax}>
            <MotionConfig reducedMotion="user">
              <ThreadPrimitive.Root
                data-restoring={restoring || undefined}
                className="aui-root aui-thread-root bg-aomi-bg text-aomi-fg @container relative flex h-full flex-col data-[restoring]:[&_.animate-in]:animate-none"
                style={{
                  ["--thread-max-width" as string]: "45rem",
                }}
              >
                <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden @[900px]:flex-row">
                  <div className="aui-chat-column flex min-h-0 max-w-full min-w-0 flex-1 flex-col @[900px]:ml-auto @[900px]:max-w-[var(--activity-chat-max-width,100%)]">
                    <ThreadPrimitive.Viewport
                      {...viewportProps}
                      data-testid={testIds.messageList}
                      className="aui-thread-viewport relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-4 pt-2 md:px-6"
                    >
                      <Transcript />
                    </ThreadPrimitive.Viewport>
                    <ThreadGate />
                    <DockedComposer />
                  </div>
                  {hasRuntime && <ThreadActivity />}
                </div>
              </ThreadPrimitive.Root>
            </MotionConfig>
          </LazyMotion>
        </TraceAttributionProvider>
      </ThreadSafetyProvider>
    </CapabilityComposerProvider>
  );
});

// ThreadBody re-renders when the message count or composer control changes.
// These parts read their own state, so they skip those renders.
const ThreadGate = memo(PaymentRequiredGate);
const ThreadActivity = memo(ActivitySidebar);

function FollowUpGate({ children }: { children: React.ReactNode }) {
  const { sendDisabled, opening } = useComposerControl();
  const { hostError } = useCapabilityComposer();
  const safety = useThreadSafety();
  const blocked = Boolean(
    sendDisabled || opening || hostError || (safety?.pending && safety.busy),
  );
  return (
    <ReplySendBlocked.Provider value={blocked}>
      {children}
    </ReplySendBlocked.Provider>
  );
}

const Transcript = memo(function Transcript() {
  return (
    <>
      <ThreadPrimitive.If empty>
        <ThreadWelcome />
      </ThreadPrimitive.If>

      <FollowUpGate>
        <ThreadPrimitive.Messages components={MESSAGE_COMPONENTS} />
      </FollowUpGate>

      <ThreadPrimitive.If empty={false}>
        <div className="aui-thread-viewport-spacer min-h-36 grow" />
      </ThreadPrimitive.If>
    </>
  );
});

// The empty state carries its own hero composer (mock layout); the docked
// composer appears once a conversation exists.
const DockedComposer = memo(function DockedComposer() {
  return (
    <ThreadPrimitive.If empty={false}>
      <Composer />
    </ThreadPrimitive.If>
  );
});

const ThreadScrollToBottom: FC = () => {
  return (
    <ThreadPrimitive.ScrollToBottom asChild behavior="smooth">
      <TooltipIconButton
        tooltip="Scroll to bottom"
        variant="outline"
        /* z-10: local stacking, the button above the messages. */
        className="aui-thread-scroll-to-bottom dark:bg-background dark:hover:bg-accent absolute -top-12 z-10 self-center rounded-full p-4 disabled:invisible"
      >
        <ArrowDownIcon />
      </TooltipIconButton>
    </ThreadPrimitive.ScrollToBottom>
  );
};

const ThreadWelcome: FC = () => {
  const isLoading = useThread((t) => t.isLoading);
  const runtime = useOptionalAomiRuntime();
  const {
    welcomeTitle = "What should happen on-chain?",
    welcomeDescription,
    opening,
  } = useComposerControl();

  // A saved chat on its way in shows nothing rather than a new chat.
  if (isLoading || opening) return null;
  // A saved chat whose history failed is not a new chat: no hero, no composer.
  if (runtime?.threadLoadError)
    return <ThreadLoadError onRetry={runtime.retryThreadLoad} />;

  return (
    <div className="aui-thread-welcome-root mx-auto my-auto flex w-full max-w-[var(--thread-max-width)] flex-col items-center justify-center gap-6 px-4">
      <m.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 10 }}
        className="aui-thread-welcome-message flex flex-col items-center gap-4"
      >
        <AomiMark size={52} className="text-aomi-fg" />
        <h1 className="aui-thread-welcome-title text-aomi-fg type-display text-center">
          {welcomeTitle}
        </h1>
        {welcomeDescription && (
          <p className="aui-thread-welcome-description text-aomi-muted type-body max-w-md text-center text-balance">
            {welcomeDescription}
          </p>
        )}
      </m.div>
      <m.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 10 }}
        transition={{ delay: 0.05 }}
        className="w-full"
      >
        <ComposerBox placeholder="Ask Aomi to swap, bridge, send, or deploy…" />
      </m.div>
      <ThreadSuggestions />
    </div>
  );
};

const ThreadLoadError: FC<{ onRetry?: () => void }> = ({ onRetry }) => (
  <div className="aui-thread-load-error-root mx-auto my-auto flex w-full max-w-[var(--thread-max-width)] flex-col items-center px-4">
    <div
      role="alert"
      data-testid={testIds.threadLoadError}
      className="aui-assistant-notice aui-thread-load-error bg-aomi-surface text-aomi-fg border-aomi-border rounded-card type-row w-full max-w-sm border px-4 py-3 font-normal"
    >
      <div className="aui-assistant-notice-title mb-1 font-medium">
        Couldn&apos;t load this conversation
      </div>
      <div className="aui-assistant-notice-message text-aomi-muted leading-5">
        Check your connection and try again.
      </div>
      {onRetry && (
        <AomiButton
          size="sm"
          className="mt-3"
          data-testid={testIds.threadLoadRetry}
          onClick={onRetry}
        >
          Retry
        </AomiButton>
      )}
    </div>
  </div>
);

const SuggestionButton: FC<{
  prompt: string;
  /** The marquee's visual copy: out of the tab order. */
  hidden?: boolean;
  children: React.ReactNode;
}> = ({ prompt, hidden, children }) => {
  const composerRuntime = useComposerRuntime();
  const { sendDisabled } = useComposerControl();
  const safety = useThreadSafety();
  return (
    <ThreadPrimitive.Suggestion
      prompt={prompt}
      send
      asChild
      onClick={(event) => {
        if (sendDisabled) return event.preventDefault();
        // A held safety level must be saved before turn one.
        if (!safety?.hasHeld()) return;
        event.preventDefault();
        void safety.commitHeld().then((saved) => {
          if (!saved) return;
          composerRuntime.setText(prompt);
          composerRuntime.send();
        });
      }}
    >
      <button
        type="button"
        tabIndex={hidden ? -1 : undefined}
        className="aui-thread-welcome-suggestion text-aomi-muted hover:bg-aomi-accent-subtle hover:text-aomi-accent-strong type-control @max-md:type-meta flex h-[34px] items-center gap-2 rounded-full px-[11px] whitespace-nowrap transition-colors @max-md:gap-1 @max-md:px-2"
        aria-label={prompt}
      >
        {children}
      </button>
    </ThreadPrimitive.Suggestion>
  );
};

const ThreadSuggestions: FC = () => {
  const { welcomeSuggestions } = useComposerControl();
  // A host's own prompts stay still and all visible, on any width.
  if (welcomeSuggestions)
    return (
      <div className="mx-auto flex w-full max-w-[620px] flex-wrap justify-center gap-2 pb-4">
        {welcomeSuggestions.map(({ label, prompt }) => (
          <div key={prompt} className="border-aomi-border rounded-full border">
            <SuggestionButton prompt={prompt}>{label}</SuggestionButton>
          </div>
        ))}
      </div>
    );
  const suggestionRows = [
    {
      id: "primary",
      actions: [
        {
          label: "Swap 0.5 ETH to USDC",
          action: "Swap 0.5 ETH to USDC at the best rate",
          icon: ArrowsLeftRightIcon,
        },
        {
          label: "Bridge USDC to Base",
          action: "Bridge 100 USDC from Ethereum to Base",
          icon: PlugsIcon,
        },
        {
          label: "Check my portfolio",
          action: "Show my wallet balances and positions",
          icon: CoinsIcon,
        },
        {
          label: "Deploy an ERC-20 token",
          action: "Deploy an ERC-20 token",
          icon: CubeIcon,
        },
        {
          label: "Find the best ETH yield",
          action: "Find the highest available yield for staking ETH",
          icon: TrendUpIcon,
        },
      ],
    },
    {
      id: "secondary",
      actions: [
        {
          label: "Send 0.01 ETH",
          action: "Help me send 0.01 ETH to another wallet",
          icon: PaperPlaneTiltIcon,
        },
        {
          label: "Supply USDC to Aave",
          action: "Supply 100 USDC to Aave on the best supported network",
          icon: BankIcon,
        },
        {
          label: "Review token approvals",
          action: "Show and review my active token approvals",
          icon: ShieldCheckIcon,
        },
        {
          label: "Create an NFT collection",
          action: "Create and deploy an NFT collection",
          icon: ImageIcon,
        },
        {
          label: "Track a transaction",
          action: "Help me look up an on-chain transaction by hash",
          icon: MagnifyingGlassIcon,
        },
      ],
    },
  ];

  return (
    <div className="aui-thread-welcome-suggestions w-full overflow-visible pb-4">
      {suggestionRows.map((row, rowIndex) => (
        <div
          key={row.id}
          className={cn(
            "aui-thread-welcome-suggestions-track w-full",
            rowIndex === 1 &&
              "aui-thread-welcome-suggestions-track-secondary hidden",
          )}
        >
          {[false, true].map((duplicate) => (
            <div
              key={duplicate ? "duplicate" : "primary"}
              className={cn(
                "aui-thread-welcome-suggestions-group mx-auto flex w-full max-w-[620px] flex-wrap justify-center gap-x-3 gap-y-1.5 @max-md:gap-1",
                duplicate && "aui-thread-welcome-suggestions-duplicate hidden",
              )}
              aria-hidden={duplicate || undefined}
            >
              {row.actions.map((suggestedAction, index) => (
                <m.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 20 }}
                  transition={{ delay: 0.05 * index }}
                  key={`suggested-action-${row.id}-${duplicate ? "duplicate" : "primary"}-${suggestedAction.label}`}
                  className="aui-thread-welcome-suggestion-display @max-xs:[&:nth-child(n+4)]:hidden @max-md:[&:nth-child(n+5)]:hidden"
                >
                  <SuggestionButton
                    prompt={suggestedAction.action}
                    hidden={duplicate}
                  >
                    <suggestedAction.icon className="size-4 shrink-0" />
                    {suggestedAction.label}
                  </SuggestionButton>
                </m.div>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

/**
 * The composer input box, shared between the centered hero (empty thread) and
 * the bottom dock (active thread). Same runtime composer either way — only the
 * placement and placeholder differ.
 */
const ComposerBox: FC<{ placeholder: string }> = ({ placeholder }) => {
  const { prepareSubmit, mentions } = useCapabilityComposer();
  const { sendDisabled } = useComposerControl();
  const safety = useThreadSafety();
  const committing = useRef(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    if (sendDisabled) return event.preventDefault();
    prepareSubmit(event);
    if (event.defaultPrevented || !safety?.hasHeld()) return;
    // Save a new chat's held safety level first so turn one runs under it.
    event.preventDefault();
    // Another Enter during that save waits for it; only the first resubmits.
    if (committing.current) return;
    committing.current = true;
    const form = event.currentTarget;
    void safety.commitHeld().then((saved) => {
      committing.current = false;
      if (saved) form.requestSubmit();
    });
  };
  return (
    <div className="border-aomi-border bg-aomi-well rounded-card shadow-lift duration-base ease-aomi focus-within:shadow-popover relative flex w-full flex-col border transition-shadow">
      <QuestionDock
        references={
          mentions?.length
            ? expandPositions(mentions).map((m) => m.kind + ":" + m.id)
            : undefined
        }
        composer={(reply) => (
          <ComposerPrimitive.Root
            onSubmit={
              reply
                ? (event) => {
                    event.preventDefault();
                    reply.submit();
                  }
                : submit
            }
            data-testid={testIds.composer}
            className="aui-composer-root relative flex w-full flex-col pt-3"
          >
            <ComposerInput
              reply={reply}
              placeholder={reply?.placeholder ?? placeholder}
              className="aui-composer-input text-aomi-fg placeholder:text-aomi-muted type-control max-h-32 w-full resize-none overflow-x-hidden bg-transparent px-4 pt-1.5 pb-2 break-words whitespace-pre-wrap outline-none"
            />
            <ComposerAction answering={reply && Boolean(reply.value.trim())} />
            <ComposerSafetyStatus />
          </ComposerPrimitive.Root>
        )}
      />
    </div>
  );
};

// The send button follows text, running and safety state on every turn; the
// controls beside it read their own state, so those renders skip them.
const ComposerControls = memo(function ComposerControls({
  hideNetwork,
  hideModel,
  hideSafety,
  hideWallet,
  hideApiKey,
  agent,
}: {
  hideNetwork: boolean;
  hideModel: boolean;
  hideSafety: boolean;
  hideWallet: boolean;
  hideApiKey: boolean;
  agent?: ComponentProps<typeof AgentIndicator>["agent"];
}) {
  return (
    <div className="aui-composer-action-scroll ml-1 flex min-w-0 flex-1 items-center gap-0 overflow-x-auto md:ml-2">
      {!hideNetwork && <NetworkSelect />}
      <CapabilityPickerButton />
      {!hideModel && <ModelSelect />}
      {!hideSafety && <SafetySelect />}
      <AgentIndicator agent={agent} />
      {!hideWallet && <ConnectButton />}
      {!hideApiKey && <ApiKeyInput />}
    </div>
  );
});

const ComposerInput = memo(CapabilityMentionInput);

/** Pending save of a held safety level, or why the first send was blocked. */
const ComposerSafetyStatus: FC = () => {
  const safety = useThreadSafety();
  if (!safety || safety.started) return null;
  if (safety.pending && safety.busy)
    return (
      <p role="status" className="text-aomi-muted type-meta px-4 pb-3">
        Setting this chat&apos;s safety level…
      </p>
    );
  if (safety.pending && safety.error)
    return (
      <p
        role="alert"
        className="text-aomi-danger type-meta px-4 pb-3 break-words"
      >
        {safety.error}
      </p>
    );
  return null;
};

const Composer: FC = () => {
  return (
    <div className="aui-composer-wrapper bg-aomi-bg mx-auto flex w-full max-w-[var(--thread-max-width)] shrink-0 flex-col gap-4 overflow-visible px-4 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-6">
      <ThreadScrollToBottom />
      <ComposerBox placeholder="Reply to Aomi…" />
    </div>
  );
};

const CapabilityPickerButton: FC = () => {
  const { hintsEnabled, openCapabilityPicker, allowAgentMentions } =
    useCapabilityComposer();
  if (!hintsEnabled) return null;
  const label = allowAgentMentions
    ? "Add an agent, package, chain or wallet"
    : "Add a package, chain or wallet";

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={openCapabilityPicker}
      className="text-aomi-muted hover:bg-aomi-hover hover:text-aomi-fg rounded-control flex size-8 shrink-0 items-center justify-center transition-colors"
    >
      <PlusIcon className="size-4" />
    </button>
  );
};

const ComposerAction: FC<{ answering?: boolean }> = ({ answering }) => {
  const composerControl = useComposerControl();
  const aomiRuntime = useOptionalAomiRuntime();
  const controlBarProps = composerControl.controlBarProps ?? {};
  const hideModel = controlBarProps.hideModel ?? false;
  const hideSafety = controlBarProps.hideSafety ?? false;
  const hideApiKey = controlBarProps.hideApiKey ?? false;
  const hideWallet = controlBarProps.hideWallet ?? true;
  const hideNetwork = controlBarProps.hideNetwork ?? false;
  const { hostError, selectedAgent } = useCapabilityComposer();
  const safety = useThreadSafety();
  const committingSafety = Boolean(safety?.pending && safety.busy);
  const running = useThread((thread) => thread.isRunning);
  const hasText = useComposer((composer) => Boolean(composer.text.trim()));
  // Typed text while the turn works sends a follow-up into that turn.
  const followUp =
    answering === undefined &&
    running &&
    hasText &&
    aomiRuntime?.turnState === "processing" &&
    !aomiRuntime.isSubmitting;

  return (
    <div className="aui-composer-action-wrapper relative mx-1 mt-2 mb-3 flex min-h-[38px] items-center gap-1">
      {/* Inline controls — horizontally scrollable on mobile */}
      {composerControl.enabled && (
        <ComposerControls
          hideNetwork={hideNetwork}
          hideModel={hideModel}
          hideSafety={hideSafety}
          hideWallet={hideWallet}
          hideApiKey={hideApiKey}
          agent={selectedAgent ?? undefined}
        />
      )}

      {/* Spacer — only when no inline controls */}
      {!composerControl.enabled && <div className="flex-1" />}

      <div className="flex shrink-0 items-center">
        {answering === undefined && (!running || followUp) && (
          <ComposerPrimitive.Send asChild>
            <Button
              type="submit"
              variant="default"
              size="icon"
              data-testid={testIds.send}
              className="aui-composer-send duration-fast mr-2 size-8 shrink-0 rounded-full bg-(--aomi-g4) p-1 text-(--aomi-paper) transition-colors hover:bg-(--aomi-g4-hover) md:mr-2.5"
              aria-label="Send message"
              // Focus stays in the input. Send swaps this button for Stop, and
              // removing the focused element restyles the page inside the click.
              onMouseDown={(event) => event.preventDefault()}
              disabled={
                Boolean(hostError) ||
                committingSafety ||
                Boolean(composerControl.sendDisabled)
              }
              title={hostError ?? undefined}
            >
              <ArrowUpIcon className="aui-composer-send-icon size-4" />
            </Button>
          </ComposerPrimitive.Send>
        )}

        {running && !followUp && (
          <ComposerPrimitive.Cancel asChild>
            <Button
              type="button"
              variant="default"
              size="icon"
              data-testid={testIds.stop}
              className={cn(
                "aui-composer-cancel mr-2 size-8 shrink-0 rounded-full transition-colors md:mr-2.5",
                answering
                  ? "bg-aomi-surface-2 text-aomi-fg hover:bg-aomi-hover"
                  : "bg-(--aomi-g4) text-(--aomi-paper) hover:bg-(--aomi-g4-hover)",
              )}
              aria-label={
                aomiRuntime?.isStopping
                  ? "Stopping generation"
                  : "Stop generating"
              }
              aria-busy={Boolean(aomiRuntime?.isStopping)}
              disabled={Boolean(aomiRuntime?.isStopping)}
              onClick={
                aomiRuntime
                  ? (event) => {
                      event.preventDefault();
                      aomiRuntime.cancelGeneration();
                    }
                  : undefined
              }
            >
              {aomiRuntime?.isStopping ? (
                <CircleNotchIcon className="size-4 animate-spin motion-reduce:animate-none" />
              ) : (
                <SquareIcon
                  weight="fill"
                  className="aui-composer-cancel-icon size-3"
                />
              )}
            </Button>
          </ComposerPrimitive.Cancel>
        )}
        {answering && (
          <Button
            type="submit"
            variant="default"
            size="icon"
            aria-label="Submit answer"
            disabled={Boolean(aomiRuntime?.isStopping)}
            className="aui-composer-send mr-2 size-8 shrink-0 rounded-full bg-(--aomi-g4) text-(--aomi-paper) hover:bg-(--aomi-g4-hover) md:mr-2.5"
          >
            <ArrowUpIcon className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
};

const MessageError: FC = () => {
  return (
    <MessagePrimitive.Error>
      <ErrorPrimitive.Root className="aui-message-error-root border-destructive bg-destructive/10 text-destructive dark:bg-destructive/5 rounded-control type-row mt-2 border p-3 font-normal dark:text-red-200">
        <ErrorPrimitive.Message className="aui-message-error-message line-clamp-2" />
      </ErrorPrimitive.Root>
    </MessagePrimitive.Error>
  );
};

const AssistantMessage: FC = () => {
  const taskRuns = useThreadTaskRuns();
  // One "Working" row from the send on; its clock starts once the backend
  // accepts the turn.
  const runtime = useOptionalAomiRuntime();
  // Only an empty, running last message can show a send in flight. Others
  // get constant props, so a send does not re-render the transcript.
  const awaiting = useMessage(
    (state) =>
      state.isLast &&
      state.content.length === 0 &&
      state.status?.type === "running",
  );
  const hasLiveTaskRun =
    awaiting && Object.values(taskRuns).some((run) => run.status === "running");
  const isSending =
    awaiting && Boolean(runtime?.isSubmitting || runtime?.isStartUncertain);
  return (
    <AssistantMessageBody
      hasLiveTaskRun={hasLiveTaskRun}
      isSending={isSending}
    />
  );
};

const AssistantMessageBody = memo(function AssistantMessageBody({
  hasLiveTaskRun,
  isSending,
}: {
  hasLiveTaskRun: boolean;
  isSending: boolean;
}) {
  const isEmpty = useMessage((state) => state.content.length === 0);
  const isRunning = useMessage((state) => state.status?.type === "running");
  const isLast = useMessage((state) => state.isLast);
  const notice = useMessage((state) => state.metadata?.custom) as
    | {
        aomiReport?: SpawnedThreadCompletedEvent;
        aomiNoticeKind?: string;
        aomiNoticeTitle?: string;
        aomiNoticeCode?: string;
      }
    | undefined;
  const noticeKind = notice?.aomiNoticeKind;
  const isNotice = noticeKind === "payment_required" || noticeKind === "error";
  // The work limit pauses a turn; it did not fail.
  const pause =
    noticeKind === "error" ? workLimitNotice(notice?.aomiNoticeCode) : null;
  const isBeingSent =
    isEmpty && isRunning && isLast && isSending && !hasLiveTaskRun;
  const showFinishedEmptyMessage = isEmpty && !isRunning;
  // The same element skips the trace and markdown when this body re-renders
  // for its own flags (the last-message one flips on every send); the parts
  // read their own message and runtime state.
  const turnParts = useMemo(
    () => <AssistantTurnParts sending={isBeingSent} />,
    [isBeingSent],
  );

  if (notice?.aomiReport) {
    return (
      <MessagePrimitive.Root className="mx-auto w-full max-w-[var(--thread-max-width)] py-4">
        <AssistantMessageRow showMark>
          <ReportCard report={notice.aomiReport} />
        </AssistantMessageRow>
      </MessagePrimitive.Root>
    );
  }
  // Billing is a status of the preceding work. It has no author, timestamp
  // or message actions. Older notices stay readable without a stale CTA.
  if (isNotice && (noticeKind === "payment_required" || pause?.billing)) {
    return (
      <MessagePrimitive.Root asChild>
        <div
          data-testid={testIds.notice}
          className="mx-auto w-full max-w-[var(--thread-max-width)] pb-4 md:pl-[38px]"
        >
          {noticeKind === "payment_required" || pause?.billing === "credits" ? (
            <CreditNotice active={isLast} />
          ) : (
            <span className="type-control text-aomi-muted" role="status">
              {pause?.detail}
            </span>
          )}
        </div>
      </MessagePrimitive.Root>
    );
  }
  return (
    <MessagePrimitive.Root asChild>
      <div
        className={cn(
          "aui-assistant-message-root animate-in fade-in duration-slow ease-aomi relative mx-auto w-full max-w-[var(--thread-max-width)]",
          showFinishedEmptyMessage ? "-mt-3 py-0" : "py-4",
        )}
        data-role="assistant"
        data-testid={testIds.assistantMessage}
      >
        <AssistantMessageRow showMark={!showFinishedEmptyMessage}>
          <div className="aui-assistant-message-col min-w-0 flex-1">
            {!showFinishedEmptyMessage && isNotice && (
              <div
                data-testid={testIds.notice}
                className={cn(
                  "aui-assistant-notice bg-aomi-surface text-aomi-fg rounded-card type-row border px-4 py-3 font-normal",
                  pause
                    ? "aui-assistant-notice-paused border-aomi-border"
                    : "aui-assistant-notice-error border-destructive/40",
                )}
              >
                <div className="aui-assistant-notice-title mb-1 font-medium">
                  {pause?.title ?? notice?.aomiNoticeTitle ?? "Error"}
                </div>
                <div className="aui-assistant-notice-message text-aomi-muted leading-5">
                  {pause?.detail ?? (
                    <MessagePrimitive.Parts
                      components={{
                        Text: MarkdownText,
                        tools: { Fallback: ToolFallback },
                      }}
                    />
                  )}
                </div>
                {pause && isLast && <ContinueAfterPause />}
              </div>
            )}

            {!showFinishedEmptyMessage && !isNotice && (
              <div className="aui-assistant-message-content text-aomi-fg type-body break-words">
                {isBeingSent && (
                  <span
                    role="status"
                    aria-label="Waiting for response"
                    className="sr-only"
                  />
                )}
                {turnParts}
                <MessageError />
              </div>
            )}

            {!isBeingSent && (
              <div
                className={cn(
                  "aui-assistant-message-footer flex",
                  showFinishedEmptyMessage ? "mt-0" : "mt-2",
                )}
              >
                <AssistantActionBar />
              </div>
            )}
          </div>
        </AssistantMessageRow>
      </div>
    </MessagePrimitive.Root>
  );
});

/** Sends the follow-up that picks a paused turn back up. */
const ContinueAfterPause: FC = () => {
  const thread = useThreadRuntime();
  const running = useThread((state) => state.isRunning);
  const { sendDisabled } = useComposerControl();
  return (
    <AomiButton
      size="sm"
      className="mt-3"
      disabled={running || sendDisabled}
      data-testid={testIds.continueAfterPause}
      onClick={() =>
        thread.append({
          role: "user",
          content: [{ type: "text", text: "Continue" }],
        })
      }
    >
      Continue
    </AomiButton>
  );
};

function useTouchActions() {
  const [touchActions, setTouchActions] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(hover: none), (pointer: coarse)");
    const update = () => setTouchActions(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return touchActions;
}

const AssistantActionBar: FC = () => {
  const touchActions = useTouchActions();
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide={touchActions ? "never" : "not-last"}
      autohideFloat="single-branch"
      className="aui-assistant-action-bar-root animate-in fade-in text-aomi-muted data-floating:rounded-control data-floating:bg-aomi-raised duration-slow -ml-1 flex items-center gap-3.5 pt-0.5 data-floating:absolute data-floating:border data-floating:p-1 motion-reduce:animate-none"
    >
      <ActionBarPrimitive.Copy asChild>
        <Button
          variant="ghost"
          size="icon"
          className="aui-button-icon hover:text-aomi-fg size-5 p-0 transition-colors hover:bg-transparent"
          aria-label="Copy"
        >
          <MessagePrimitive.If copied>
            <CheckIcon className="size-4" />
          </MessagePrimitive.If>
          <MessagePrimitive.If copied={false}>
            <CopyIcon className="size-4" />
          </MessagePrimitive.If>
        </Button>
      </ActionBarPrimitive.Copy>
      <ActionBarPrimitive.Reload asChild>
        <Button
          variant="ghost"
          size="icon"
          className="aui-button-icon hover:text-aomi-fg size-5 p-0 transition-colors hover:bg-transparent"
          aria-label="Rerun"
          data-testid={testIds.rerun}
        >
          <ArrowsClockwiseIcon className="size-4" />
        </Button>
      </ActionBarPrimitive.Reload>
      <MessageTime />
    </ActionBarPrimitive.Root>
  );
};

const MessageTime: FC = () => {
  const at = useMessage((state) => state.createdAt)?.getTime();
  if (!at) return null;
  return (
    <time
      dateTime={new Date(at).toISOString()}
      className="type-meta tabular-nums"
      suppressHydrationWarning
    >
      {new Date(at).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })}
    </time>
  );
};

const UserMessage: FC = () => {
  const content = useRef<HTMLDivElement>(null);
  const scope = useAomiDisplayCache()?.scope;
  const isEmpty = useMessage((state) => state.content.length === 0);
  const sendFailure = useMessage((state) => {
    const custom = state.metadata?.custom as
      | { aomiSendStatus?: string; aomiSendError?: string }
      | undefined;
    return custom?.aomiSendStatus === "failed"
      ? (custom.aomiSendError ?? "Message failed to send")
      : null;
  });

  return (
    <MessagePrimitive.Root asChild>
      <div
        className="aui-user-message-root animate-in fade-in slide-in-from-bottom-1 duration-fast ease-aomi mx-auto grid w-full max-w-[var(--thread-max-width)] auto-rows-auto grid-cols-[minmax(28px,1fr)_minmax(0,auto)] gap-y-2 px-2 py-4 first:mt-3 last:mb-5 md:grid-cols-[minmax(72px,1fr)_minmax(0,auto)] [&:where(>*)]:col-start-2"
        data-role="user"
        data-testid={testIds.userMessage}
      >
        <div className="aui-user-message-content-wrapper relative col-start-2 max-w-[32rem] min-w-0 justify-self-end">
          <div
            ref={content}
            onCopy={(event) => copySelection(event, scope)}
            className="aui-user-message-content bg-aomi-surface text-aomi-fg rounded-shell type-body px-[15px] py-[11px] [overflow-wrap:anywhere]"
          >
            {isEmpty ? (
              <Skeleton className="aui-user-message-content-skeleton h-4 w-28 rounded-full" />
            ) : (
              <MessagePrimitive.Parts
                components={{ Text: CapabilityMessageText }}
              />
            )}
          </div>
          {!isEmpty && (
            <div className="aui-user-action-bar-wrapper absolute top-1/2 left-0 -translate-x-full -translate-y-1/2 pr-2">
              <UserActionBar
                copy={() => copyMessage(content.current!, scope)}
              />
            </div>
          )}
        </div>

        {sendFailure && (
          <p
            role="alert"
            className="aui-user-message-error text-destructive type-meta col-start-2 max-w-[32rem] justify-self-end"
          >
            Message wasn&apos;t sent. {sendFailure}
          </p>
        )}
      </div>
    </MessagePrimitive.Root>
  );
};

const UserActionBar: FC<{ copy: () => Promise<void> }> = ({ copy }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timeout);
  }, [copied]);
  const touchActions = useTouchActions();
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      autohide={touchActions ? "never" : "always"}
      className="aui-user-action-bar-root flex flex-col items-end"
    >
      <Button
        variant="ghost"
        size="icon"
        className="aui-button-icon text-aomi-muted hover:text-aomi-fg rounded-control size-7 p-0 transition-colors hover:bg-transparent"
        aria-label={copied ? "Copied" : "Copy message"}
        onClick={() =>
          void copy().then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {copied ? (
          <CheckIcon className="size-3.5" />
        ) : (
          <CopyIcon className="size-3.5" />
        )}
      </Button>
      <ActionBarPrimitive.Edit asChild>
        <Button
          variant="ghost"
          size="icon"
          className="aui-button-icon aui-user-action-edit text-aomi-muted hover:text-aomi-fg rounded-control size-7 p-0 transition-colors hover:bg-transparent"
          aria-label="Edit"
          data-testid={testIds.editMessage}
        >
          <PencilSimpleIcon className="size-3.5" />
        </Button>
      </ActionBarPrimitive.Edit>
    </ActionBarPrimitive.Root>
  );
};

const EditComposer: FC = () => {
  const originalHints = useMessageCapabilityHints();
  return (
    <div className="aui-edit-composer-wrapper mx-auto flex w-full max-w-[var(--thread-max-width)] flex-col gap-4 px-2 first:mt-4">
      <EditCapabilityComposerProvider>
        <ComposerPrimitive.Root className="aui-edit-composer-root border-aomi-border bg-aomi-surface-2 rounded-card ml-auto flex w-full max-w-7/8 flex-col border pt-3">
          <CapabilityMentionInput
            placeholder=""
            ariaLabel="Edit message"
            originalHints={originalHints}
            testId={testIds.editComposerInput}
            className="aui-edit-composer-input text-aomi-fg placeholder:text-aomi-muted type-control min-h-[60px] w-full resize-none bg-transparent px-4 pt-1.5 pb-2 break-words whitespace-pre-wrap outline-none"
            autoFocus
          />

          <div className="aui-edit-composer-footer mx-3 mb-3 flex items-center gap-2 self-end">
            <ComposerPrimitive.Cancel asChild>
              <Button
                variant="ghost"
                size="sm"
                className="text-aomi-muted hover:text-aomi-fg type-control rounded-full hover:bg-transparent"
                aria-label="Cancel edit"
              >
                Cancel
              </Button>
            </ComposerPrimitive.Cancel>
            <ComposerPrimitive.Send asChild>
              <Button
                size="sm"
                className="bg-aomi-fg text-aomi-bg hover:bg-aomi-fg type-control rounded-full transition-opacity hover:opacity-90"
                aria-label="Save and resend"
              >
                Save and resend
              </Button>
            </ComposerPrimitive.Send>
          </div>
        </ComposerPrimitive.Root>
      </EditCapabilityComposerProvider>
    </div>
  );
};

// After the message components: module constants evaluate in order.
const MESSAGE_COMPONENTS = { UserMessage, EditComposer, AssistantMessage };
