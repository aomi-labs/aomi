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
  ThreadListPrimitive,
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
import { type SpawnedThreadCompletedEvent } from "@aomi-labs/client";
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
  type ThreadMessage,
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
import { AomiLogo } from "@/ui/aomi-logo";
import { requestWalletPickerOpen } from "@/wallet/picker/wallet-picker-context";
import { useFrameNavigation } from "@/frame/navigation";
import { OnboardingAmbient } from "@/frame/onboarding-ambient";
import { sceneOf } from "@/frame/onboarding-scene";
import { Stories } from "@/frame/guided/scene";
import {
  GuidedQuestionSlot,
  ExploreIdeas,
  ideaMessage,
  useOnboarding,
  type Onboarding,
} from "@/frame/onboarding";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { addressKey } from "@aomi-labs/client/trace";
import { parseToolResultRecord } from "./tool-result";
import { conversationPages } from "./conversation-pages";
import { move, useIsomorphicLayoutEffect } from "./trace-motion";
import { questionReceipt } from "@aomi-labs/client/viem";

export const Thread: FC = () => {
  const onboarding = useOnboarding();
  const runtime = useOptionalAomiRuntime();
  return (
    <ThreadBody
      key={onboarding ? "paged" : "vertical"}
      hasRuntime={Boolean(runtime)}
      canWelcome={Boolean(onboarding && !runtime?.threadLoadError)}
      isReviewingAction={Boolean(runtime?.pendingActions.length)}
    />
  );
};

// Runtime events still reach native messages and activity directly. The static
// transcript providers need only these runtime conditions from the parent.
const ThreadBody = memo(function ThreadBody({
  hasRuntime,
  canWelcome,
  isReviewingAction,
}: {
  hasRuntime: boolean;
  canWelcome: boolean;
  isReviewingAction: boolean;
}) {
  const loading = useThread((thread) => thread.isLoading);
  const onboarding = useOnboarding();
  const started = useThread((state) => state.messages.length > 0);
  const [questionSlot, setQuestionSlot] = useState<HTMLDivElement | null>(null);
  const { restoring, viewportProps } = useChatScroll(
    loading,
    isReviewingAction,
    Boolean(onboarding),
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
                  <div
                    data-light={onboarding ? (started ? "1" : "0") : undefined}
                    className={cn(
                      onboarding && "aomi-guided-page",
                      "aui-chat-column flex min-h-0 max-w-full min-w-0 flex-1 flex-col @[900px]:ml-auto @[900px]:max-w-[var(--activity-chat-max-width,100%)]",
                    )}
                  >
                    {onboarding ? (
                      <PagedTranscript
                        viewportProps={viewportProps}
                        onboarding={onboarding}
                        questionRef={setQuestionSlot}
                      />
                    ) : (
                      <ThreadPrimitive.Viewport
                        {...viewportProps}
                        data-testid={testIds.messageList}
                        className="aui-thread-viewport relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-4 pt-2 md:px-6"
                      >
                        <Transcript />
                      </ThreadPrimitive.Viewport>
                    )}
                    <ThreadGate />
                    <GuidedQuestionSlot.Provider value={questionSlot}>
                      <DockedComposer
                        includeWelcome={
                          canWelcome && !loading && !composerControl.opening
                        }
                      />
                    </GuidedQuestionSlot.Provider>
                  </div>
                  {hasRuntime && !onboarding && <ThreadActivity />}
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

// Only the visible exchange mounts. MessageById supplies the same native
// message context used by the vertical transcript (including edits and retries).
function PagedTranscript({
  viewportProps,
  onboarding,
  questionRef,
}: {
  viewportProps: ReturnType<typeof useChatScroll>["viewportProps"];
  onboarding: Onboarding;
  questionRef: (node: HTMLDivElement | null) => void;
}) {
  const { onAdvance } = onboarding;
  const { navigate: goToPage } = useFrameNavigation();
  const runtime = useOptionalAomiRuntime();
  const messages = useThread((state) => state.messages);
  const loading = useThread((state) => state.isLoading);
  const pages = useMemo(
    () => conversationPages(messages, runtime?.events ?? []),
    [messages, runtime?.events],
  );
  const latest = pages.length - 1;
  const [history, navigate] = useState<{ index: number; latest: number }>();
  if (history && history.latest !== latest) navigate(undefined);
  const index = history?.latest === latest ? history.index : latest;
  const page = pages[index]!;
  const previous = useRef({ index, latest, loading });
  const start = useRef<{ x: number; y: number } | null>(null);
  const select = (i: number) =>
    navigate({ index: Math.max(0, Math.min(i, latest)), latest });
  const viewport = viewportProps.ref;
  const exchange = useRef<HTMLDivElement>(null);
  const scroll = useRef(new Map<number, number>());

  useIsomorphicLayoutEffect(() => {
    const before = previous.current;
    previous.current = { index, latest, loading };
    if (before.index === index || loading || before.loading) return;
    if (latest > before.latest) onAdvance();
    const node = viewport.current;
    if (!node) return;
    node.scrollTop = scroll.current.get(index) ?? 0;
    const target = exchange.current ?? node;
    const animation = move(
      target,
      {
        translate: [index > before.index ? "6rem 0" : "-6rem 0", "0 0"],
        opacity: [0, 1],
      },
      520,
    );
    return () => animation?.cancel();
  }, [index, latest, loading, viewport, onAdvance]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        !["ArrowLeft", "ArrowRight"].includes(event.key)
      )
        return;
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        target.isContentEditable ||
        target.closest(
          'input, textarea, select, [role="slider"], [role="listbox"], [role="radiogroup"], [role="tablist"], [role="menu"], [role="dialog"]',
        ) ||
        document.querySelector('[aria-modal="true"], dialog[open]')
      )
        return;
      const next = index + (event.key === "ArrowLeft" ? -1 : 1);
      if (next < 0 || next > latest) return;
      event.preventDefault();
      navigate({ index: next, latest });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, latest]);

  const answer = page.answer && questionReceipt(page.answer);
  const request = page.question?.request;
  // Addresses Aomi read for this visitor. Watching them gives the forms and
  // the background the same public balances. Watching proves no ownership.
  const portfolio = useOptionalPortfolio();
  const { wallets, watch, load, tokens } = portfolio ?? {};
  const unwatched = useMemo(() => {
    const watched = new Set(
      wallets?.flatMap((wallet) => wallet.addresses.map(addressKey)),
    );
    return readAddresses(messages).find(
      (address) => !watched.has(addressKey(address)),
    );
  }, [messages, wallets]);
  useEffect(() => {
    if (unwatched) watch?.(unwatched);
  }, [unwatched, watch]);
  const reads = Boolean(wallets?.length);
  useEffect(() => {
    if (reads) load?.();
  }, [reads, load]);

  const scene = useMemo(() => {
    if (index === 0) return undefined;
    const text = (at: number) =>
      messages[at]!.content.map((part) =>
        part.type === "text" ? part.text : "",
      ).join("\n");
    const shown = pages.slice(0, index + 1);
    return sceneOf({
      said: shown.flatMap(({ answer, messages: rows }) => [
        ...(answer ? [answerText(questionReceipt(answer))] : []),
        ...rows.filter((at) => messages[at]!.role === "user").map(text),
      ]),
      reply: page.messages
        .filter((at) => messages[at]!.role === "assistant")
        .map(text)
        .join("\n"),
      held: (symbol) => tokens?.find((token) => token.symbol === symbol)?.usd,
    });
  }, [index, messages, page, pages, tokens]);
  return (
    <>
      <OnboardingAmbient index={index} scene={scene} />
      <header className="relative flex shrink-0 items-center gap-1 px-5 py-3 md:px-9 md:py-5">
        <div className="mr-auto flex items-center gap-2">
          <AomiLogo className="type-title md:type-title-page" />
          {index > 0 && (
            <AomiButton
              variant="ghost"
              size="sm"
              onClick={() => select(index - 1)}
            >
              Back
            </AomiButton>
          )}
          {index < latest && (
            <AomiButton
              variant="ghost"
              size="sm"
              onClick={() => select(latest)}
            >
              Latest
            </AomiButton>
          )}
        </div>
        <ThreadListPrimitive.New asChild>
          <AomiButton
            variant="ghost"
            data-testid={testIds.newChat}
            onClick={() => goToPage({ name: "chat" })}
          >
            New chat
          </AomiButton>
        </ThreadListPrimitive.New>
        <AomiButton
          variant="ghost"
          className="h-10 px-4"
          onClick={() => {
            onboarding.onInvite("started");
            requestWalletPickerOpen();
          }}
        >
          Sign in
        </AomiButton>
      </header>
      <ThreadPrimitive.Viewport
        {...viewportProps}
        data-testid={testIds.messageList}
        data-page={index}
        data-pages={pages.length}
        onScroll={(e) => scroll.current.set(index, e.currentTarget.scrollTop)}
        scrollToBottomOnInitialize={false}
        scrollToBottomOnThreadSwitch={false}
        className="aui-thread-viewport relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-4 pt-2 md:px-6"
        onTouchStart={(e) => {
          const touch = e.touches[0];
          const target = e.target as Element;
          start.current =
            touch &&
            e.touches.length === 1 &&
            !target.closest(
              "button, a, input, textarea, svg, canvas, pre, table, .aui-reply-flow, [role=slider], [contenteditable]",
            )
              ? { x: touch.clientX, y: touch.clientY }
              : null;
        }}
        onTouchEnd={(e) => {
          const from = start.current;
          start.current = null;
          const touch = e.changedTouches[0];
          if (!touch || !from) return;
          const dx = touch.clientX - from.x;
          if (Math.abs(dx) > Math.max(64, 2 * Math.abs(touch.clientY - from.y)))
            select(index + (dx > 0 ? -1 : 1));
        }}
      >
        {index === 0 && <ThreadWelcome />}
        {index > 0 && (
          <div className="aui-paged">
            <div className="aui-history">
              {pages
                .slice(Math.max(1, index - 3), index)
                .map((earlier, at, all) => (
                  <div
                    key={
                      earlier.messages.map((i) => messages[i]!.id).join() || at
                    }
                    className="aui-history-page"
                    data-recent={at === all.length - 1 || undefined}
                  >
                    {earlier.answer && (
                      <AnswerBubble answer={questionReceipt(earlier.answer)} />
                    )}
                    {earlier.messages.map((i) => (
                      <ThreadPrimitive.Unstable_MessageById
                        key={messages[i]!.id}
                        messageId={messages[i]!.id}
                        components={MESSAGE_COMPONENTS}
                      />
                    ))}
                  </div>
                ))}
            </div>
            <div className="aui-exchange" ref={exchange}>
              {answer && <AnswerBubble answer={answer} />}
              <ExploreIdeas.Provider
                value={
                  index === latest
                    ? () => {
                        onboarding.refresh();
                        select(0);
                      }
                    : null
                }
              >
                <FollowUpGate>
                  {page.messages.map((i) => (
                    <ThreadPrimitive.Unstable_MessageById
                      key={messages[i]!.id}
                      messageId={messages[i]!.id}
                      components={MESSAGE_COMPONENTS}
                    />
                  ))}
                </FollowUpGate>
              </ExploreIdeas.Provider>
              {request && (
                <div className="mx-auto w-full max-w-[var(--thread-max-width)] py-4">
                  <AssistantMessageRow showMark>
                    {request.kind === "form" ? request.title : request.prompt}
                  </AssistantMessageRow>
                </div>
              )}
            </div>
            {index === latest && (
              <div ref={questionRef} className="aui-question-slot" />
            )}
            <div className="aui-paged-spacer" />
          </div>
        )}
      </ThreadPrimitive.Viewport>
    </>
  );
}

/** The wallets named by completed portfolio reads, oldest first. */
function readAddresses(messages: readonly ThreadMessage[]) {
  return messages.flatMap(({ content }) =>
    content.flatMap((part) => {
      if (part.type !== "tool-call" || part.toolName !== "portfolio_read")
        return [];
      const read = parseToolResultRecord(part);
      if (!read) return [];
      // Narrow reads name the wallet in the call, full reads in the result.
      const rows = Array.isArray(read.wallets) ? read.wallets : [part.args];
      return rows.flatMap((row) =>
        typeof row?.wallet === "string" ? [row.wallet as string] : [],
      );
    }),
  );
}

const answerText = (answer: ReturnType<typeof questionReceipt>) =>
  answer.details?.map(({ value }) => value).join("\n") ?? answer.title.done;

// Aomi's question, then the user's answer drawn like a typed user message.
function AnswerBubble({
  answer,
}: {
  answer: ReturnType<typeof questionReceipt>;
}) {
  const { details = [] } = answer;
  const only = details.length === 1 ? details[0] : undefined;
  return (
    <div className="mx-auto w-full max-w-[var(--thread-max-width)] py-4">
      {only && (
        <AssistantMessageRow showMark>
          <p className="type-body m-0">{only.label}</p>
        </AssistantMessageRow>
      )}
      <div className="mt-4 flex justify-end">
        <div className="aui-user-message-content bg-aomi-surface text-aomi-fg rounded-shell type-body max-w-[32rem] px-[15px] py-[11px] [overflow-wrap:anywhere]">
          {only
            ? only.value
            : details.length
              ? details.map(({ label, value }) => (
                  <div key={label}>
                    {label} {value}
                  </div>
                ))
              : answer.title.done}
        </div>
      </div>
    </div>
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

// Keep the composer mounted between pages. The vertical welcome has its own.
const DockedComposer = memo(function DockedComposer({
  includeWelcome,
}: {
  includeWelcome: boolean;
}) {
  if (includeWelcome) return <Composer />;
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
        className="aui-thread-scroll-to-bottom absolute -top-12 z-10 self-center rounded-full p-4 disabled:invisible"
      >
        <ArrowDownIcon />
      </TooltipIconButton>
    </ThreadPrimitive.ScrollToBottom>
  );
};

const ThreadWelcome: FC = () => {
  const onboarding = useOnboarding();
  const isLoading = useThread((t) => t.isLoading);
  const runtime = useOptionalAomiRuntime();
  const { welcomeTitle = "What should happen on-chain?", opening } =
    useComposerControl();

  // A saved chat on its way in shows nothing rather than a new chat.
  if (isLoading || opening) return null;
  // A saved chat whose history failed is not a new chat: no hero, no composer.
  if (runtime?.threadLoadError)
    return <ThreadLoadError onRetry={runtime.retryThreadLoad} />;

  if (onboarding)
    return (
      <section className="aui-ideas" aria-labelledby="aui-ideas-title">
        <h1 id="aui-ideas-title" className="aui-ideas-title">
          {onboarding.headline ?? "What’s on your mind this week?"}
        </h1>
        <p className="aui-ideas-note">
          {onboarding.suggestions.length > 0
            ? "Pick a story. Aomi helps you decide what to do about it."
            : "Tell Aomi what you’re thinking. It helps you decide what to do."}
        </p>
        <ThreadSuggestions />
      </section>
    );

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

// Ways in that need no news. Tapping one fills the composer so the person can
// edit it before sending.
const STARTERS: readonly string[] = [
  "What’s in my wallet?",
  "Earn on my idle USDC",
  "Is this token safe?",
];

const ThreadSuggestions: FC = () => {
  const composerRuntime = useComposerRuntime();
  const thread = useThreadRuntime();
  const { hostError } = useCapabilityComposer();
  const { sendDisabled } = useComposerControl();
  const safety = useThreadSafety();
  const onboarding = useOnboarding();
  const busy = useThread(
    (thread) => thread.isDisabled || thread.isLoading || thread.isRunning,
  );
  const sky = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const stories = onboarding?.suggestions.length ?? 0;
  if (onboarding)
    return (
      <div className="aui-ideas-deck">
        {/* Each story is one bundle of lines and one pearl. They are there from
            the first moment, whether or not today's stories have arrived. */}
        <Stories
          anchor={sky}
          active={active < stories ? active : -1}
          count={Math.max(3, stories)}
        />
        <div ref={sky} className="aui-ideas-sky" aria-hidden="true" />
        {stories > 0 && (
          <div
            key={onboarding.suggestions[0]!.prompt}
            className="aui-ideas-cards"
          >
            {onboarding.suggestions.map(
              (
                {
                  label,
                  prompt,
                  topic,
                  context,
                  source,
                  url,
                  candidateActions,
                },
                index,
              ) => (
                <div
                  key={prompt}
                  className="aui-idea"
                  onPointerEnter={() => setActive(index)}
                  onPointerLeave={() => setActive(-1)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(-1)}
                >
                  <button
                    type="button"
                    className="aui-idea-open"
                    aria-label={label}
                    disabled={
                      busy || sendDisabled || safety?.busy || Boolean(hostError)
                    }
                    onClick={async () => {
                      if (safety?.hasHeld() && !(await safety.commitHeld()))
                        return;
                      onboarding.onSuggestion?.();
                      thread.append({
                        role: "user",
                        runConfig: {
                          custom: { aomiCandidateActions: candidateActions },
                        },
                        content: [
                          {
                            type: "text",
                            text: ideaMessage({
                              label,
                              prompt,
                              context,
                              source,
                              url,
                            }),
                          },
                        ],
                      });
                    }}
                  >
                    <span className="aui-idea-text">
                      <span className="aui-idea-title">{label}</span>
                      {prompt !== label && (
                        <span className="aui-idea-prompt">{prompt}</span>
                      )}
                    </span>
                    {(context || topic) && (
                      <span className="aui-idea-figure">
                        {context ?? topic}
                      </span>
                    )}
                  </button>
                  {(source || url) && (
                    <p className="aui-idea-source">
                      {source}
                      {source && url && " · "}
                      {url && (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          aria-label={`Read the story: ${label}`}
                        >
                          {new URL(url).hostname.replace(/^www\./, "")}
                        </a>
                      )}
                    </p>
                  )}
                </div>
              ),
            )}
          </div>
        )}
        {stories === 0 && (
          <div className="aui-ideas-wait">
            <p role="status">
              {onboarding.loading
                ? "Reading today’s markets. You can ask anything meanwhile."
                : "Today’s stories didn’t load. You can still ask anything."}
            </p>
            <div role="group" aria-label="More ways to start">
              {STARTERS.map((text) => (
                <button
                  key={text}
                  type="button"
                  onClick={() => composerRuntime.setText(text)}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
        )}
        <button
          type="button"
          className="aui-ideas-refresh"
          onClick={onboarding.refresh}
          disabled={busy || onboarding.loading}
        >
          <ArrowsClockwiseIcon /> New ideas
        </button>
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
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, y: 20 }}
                  transition={{ delay: 0.05 * index }}
                  key={`suggested-action-${row.id}-${duplicate ? "duplicate" : "primary"}-${suggestedAction.label}`}
                  className="aui-thread-welcome-suggestion-display @max-xs:[&:nth-child(n+4)]:hidden @max-md:[&:nth-child(n+5)]:hidden"
                >
                  <ThreadPrimitive.Suggestion
                    prompt={suggestedAction.action}
                    send
                    asChild
                    onClick={(event) => {
                      if (sendDisabled) return event.preventDefault();
                      // A held safety level must be saved before turn one.
                      if (!safety?.hasHeld()) return;
                      event.preventDefault();
                      void safety.commitHeld().then((saved) => {
                        if (!saved) return;
                        composerRuntime.setText(suggestedAction.action);
                        composerRuntime.send();
                      });
                    }}
                  >
                    <button
                      type="button"
                      tabIndex={duplicate ? -1 : undefined}
                      className="aui-thread-welcome-suggestion text-aomi-muted hover:bg-aomi-accent-subtle hover:text-aomi-accent-strong type-control @max-md:type-meta flex h-[34px] items-center gap-2 rounded-full px-[11px] whitespace-nowrap transition-colors @max-md:gap-1 @max-md:px-2"
                      aria-label={suggestedAction.action}
                    >
                      <suggestedAction.icon className="size-4 shrink-0" />
                      {suggestedAction.label}
                    </button>
                  </ThreadPrimitive.Suggestion>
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
              className={cn(
                "aui-composer-input text-aomi-fg placeholder:text-aomi-muted type-control max-h-32 w-full resize-none overflow-x-hidden bg-transparent pt-1.5 pb-2 break-words whitespace-pre-wrap outline-none",
                // On the question's left edge while it answers one.
                reply ? "px-5" : "px-4",
              )}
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
  const onboarding = useOnboarding();
  const empty = useThread((thread) => thread.messages.length === 0);
  return (
    <div
      className={cn(
        "aui-composer-wrapper mx-auto flex w-full max-w-[var(--thread-max-width)] shrink-0 flex-col gap-4 overflow-visible px-4 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-6",
        // The guest page draws its background behind the composer.
        onboarding ? "relative" : "bg-aomi-bg",
      )}
    >
      {!onboarding && <ThreadScrollToBottom />}
      <ComposerBox
        placeholder={empty ? "Tell me in your own words…" : "Reply to Aomi…"}
      />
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
      className="text-aomi-muted hover:bg-aomi-hover flex size-8 shrink-0 items-center justify-center rounded-full transition-colors"
    >
      <PlusIcon className="size-4" />
    </button>
  );
};

const ComposerAction: FC<{ answering?: boolean }> = ({ answering }) => {
  const composerControl = useComposerControl();
  const onboarding = useOnboarding();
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
      {composerControl.enabled && !onboarding && (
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
      {(!composerControl.enabled || onboarding) && <div className="flex-1" />}

      <div className="flex shrink-0 items-center">
        {answering === undefined && (!running || followUp) && (
          <ComposerPrimitive.Send asChild>
            <Button
              type="submit"
              variant="default"
              size="icon"
              data-testid={testIds.send}
              className="aui-composer-send duration-fast mr-2 size-8 shrink-0 rounded-full p-1 transition-colors md:mr-2.5"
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
              className="aui-composer-cancel bg-aomi-surface-2 text-aomi-fg hover:bg-aomi-fill-hover mr-2 size-8 shrink-0 rounded-full transition-colors md:mr-2.5"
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
            className="aui-composer-send mr-2 size-8 shrink-0 rounded-full md:mr-2.5"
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
        className="aui-button-icon text-aomi-muted size-7 rounded-full p-0 transition-colors"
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
          className="aui-button-icon aui-user-action-edit text-aomi-muted size-7 rounded-full p-0 transition-colors"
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
                className="type-control"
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
