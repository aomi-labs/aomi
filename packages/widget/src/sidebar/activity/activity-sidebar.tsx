"use client";

import { cn } from "@/lib/cn";
import {
  AnimatePresence,
  LazyMotion,
  domMax,
  m,
  useDragControls,
  useReducedMotion,
} from "motion/react";
import {
  lazy,
  Suspense,
  useMemo,
  useEffect,
  useLayoutEffect,
  useId,
  useState,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { CircleNotchIcon, XIcon } from "@/icons/ui-icons";
import { useAomiRuntime, type TaskRunState } from "@aomi-labs/react";
import {
  projectCommitLifecycle,
  reviewEligibility,
  type DisplayChip,
} from "@aomi-labs/client";
import { skillLabel } from "@/composer/capabilities/skill-label";
import {
  useTraceAttribution,
  type TraceAttribution,
} from "@/thread/trace-attribution";
import { ToolChipView } from "@/thread/tool-chip";
import { traceIcon } from "@/thread/trace-icons";
import { AomiButton } from "@/ui/aomi/button";
import { SectionHeader } from "@/ui/aomi/section-header";
import {
  selectActivity,
  selectPolicyChangeIds,
  selectPolicyFilings,
  selectReviewQueue,
  type ActivityTransaction,
} from "./model";
import {
  WaitingPolicyChange,
  usePolicyChanges,
  usePolicyWallets,
  WalletSignatures,
} from "./policy-changes";
import { focusRing, SaidNetwork } from "./presentation";
import { SubagentRow } from "./subagent-row";
import {
  HistoryRow,
  MORE_LINE,
  ROW_HEIGHT,
  ROW_PEEK,
  ToSignWell,
  TransactionCard,
  isToSign,
  sharedNetwork,
  transactionProgress,
} from "./transactions";
import { ReviewPageSize } from "./wallet-impact";
import { WalletReview } from "./wallet-review";
import { PHONE_QUERY, useActivityPanel } from "./activity-panel-context";
import { FoldCaret } from "@/ui/aomi/fold";
import { STATES } from "@/ui/aomi/states";

const ScheduledApproval = lazy(() =>
  import("@/commit/approval").then((module) => ({
    default: module.ScheduledApproval,
  })),
);

export function ActivitySidebar() {
  return <ActivitySidebarContent />;
}

function ActivitySidebarContent() {
  const {
    events,
    pendingActions,
    actionAttempts,
    commits = [],
    retainedEvents,
    commitController,
    currentThreadId,
    getThreadMetadata,
  } = useAomiRuntime();
  // Refs a scheduled run of this chat parked on its own hidden thread.
  const scheduled = (
    getThreadMetadata(currentThreadId)?.awaitingApproval ?? []
  ).filter((ref) => !commits.some((commit) => commit.commit_id === ref));
  const reduceMotion = useReducedMotion();
  const {
    open: panelOpen,
    setOpen: setPanelOpen,
    setWorthShowing,
  } = useActivityPanel();
  const [compact, setCompact] = useState(false);
  const [sheet, setSheet] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const layoutParent = useRef<HTMLElement | null>(null);
  useEffect(
    () => () => {
      layoutParent.current?.style.removeProperty("--activity-chat-max-width");
    },
    [],
  );
  useLayoutEffect(() => {
    const parent = anchorRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") return;
    const update = () => setCompact(parent.clientWidth < 900);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia(PHONE_QUERY);
    const update = () => setSheet(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  // A sent transaction from a turn an Edit or Rerun removed keeps its
  // steps here (not in the chat), so History still names it.
  const activity = useMemo(
    () =>
      selectActivity(
        retainedEvents?.length ? [...retainedEvents, ...events] : events,
        pendingActions,
        commits,
      ),
    [retainedEvents, events, pendingActions, commits],
  );
  // Work staged since the latest user message, callbacks included, is current.
  const turnStart = useMemo(
    () =>
      events.reduce(
        (latest, event) =>
          event.type === "message" && event.sender === "user"
            ? Math.max(latest, event.sequence)
            : latest,
        -Infinity,
      ),
    [events],
  );
  const policyChangeIds = useMemo(
    () => selectPolicyChangeIds(events),
    [events],
  );
  const policy = usePolicyChanges(policyChangeIds);
  const policyFilings = useMemo(() => selectPolicyFilings(events), [events]);
  const policyWallets = usePolicyWallets(policyFilings);
  const policySignatures = policyWallets.signing.reduce(
    (count, wallet) => count + wallet.rows.length,
    0,
  );
  const walletPendingActions = useMemo(
    () =>
      pendingActions.filter((action) => action.request.type !== "user_input"),
    [pendingActions],
  );
  const pending = walletPendingActions[0];
  // Dismiss only the review, never the wallet attempt. Keep the whole
  // group together while the controller continues watching for receipts.
  const [dismissed, setDismissed] = useState<string[]>([]);
  const queue = selectReviewQueue(commits, commitController);
  const visibleQueue = queue.filter(
    (commit) =>
      !(commit.batch?.ordered_commit_ids ?? [commit.commit_id]).some((id) =>
        dismissed.includes(id),
      ),
  );
  const pendingCommit = visibleQueue[0];
  const signing = Boolean(
    pendingCommit ||
    (pending &&
      (pending.request.type === "sign" ||
        reviewEligibility(pending.request)?.state === "eligible")),
  );
  const transactionRows = [
    ...new Map(
      [...activity.transactions, ...activity.history].map((tx) => [tx.id, tx]),
    ).values(),
  ];
  const batchKey = (tx: ActivityTransaction) =>
    tx.commit?.batch?.batch_id
      ? `commit:${tx.commit.batch.batch_id}`
      : tx.action?.id
        ? `action:${tx.action.id}`
        : undefined;
  const batchSequence = new Map<string, number>();
  for (const tx of transactionRows) {
    const key = batchKey(tx);
    if (!key) continue;
    batchSequence.set(
      key,
      Math.max(
        batchSequence.get(key) ?? 0,
        tx.sequence ?? tx.action?.sequence ?? 0,
      ),
    );
  }
  const order = (tx: ActivityTransaction) =>
    batchSequence.get(batchKey(tx) ?? "") ?? tx.sequence ?? 0;
  // Follow the same request as WalletReview. Another network can have a
  // more recent batch, even when the wallet is reviewing this one first.
  const reviewing = (tx: ActivityTransaction) =>
    pendingCommit
      ? pendingCommit.batch && tx.commit?.batch
        ? pendingCommit.batch.batch_id === tx.commit.batch.batch_id
        : pendingCommit.commit_id === tx.commit?.commit_id
      : Boolean(pending && tx.action?.id === pending.id);
  const transactions = transactionRows.sort((a, b) => {
    const active = Number(reviewing(b)) - Number(reviewing(a));
    if (active) return active;
    const recency = order(b) - order(a);
    if (recency) return recency;
    const key = batchKey(a);
    if (key && key === batchKey(b)) {
      return (
        (a.commit?.batch?.index ?? a.actionIndex ?? 0) -
        (b.commit?.batch?.index ?? b.actionIndex ?? 0)
      );
    }
    return (b.sequence ?? 0) - (a.sequence ?? 0);
  });
  // An atomic group moves together: a member shares its leader's progress.
  const progress = (tx: ActivityTransaction): ActivityTransaction => {
    const commit = tx.commit && commitController?.groupView?.(tx.commit);
    return commit && commit !== tx.commit ? { ...tx, commit } : tx;
  };
  const card = (tx: ActivityTransaction) => (
    <TransactionCard
      key={tx.id}
      transaction={tx}
      reviewing={reviewing(tx)}
      current={(tx.sequence ?? -Infinity) > turnStart}
      executing={
        Boolean(
          tx.action &&
          ["executing", "responding"].includes(
            actionAttempts.get(tx.action.id)?.state ?? "",
          ),
        ) ||
        Boolean(
          tx.commit &&
          ["preparing", "switching_chain", "awaiting_wallet"].includes(
            projectCommitLifecycle(
              tx.commit,
              commitController?.submissionPhase?.(tx.commit.commit_id),
              commitController?.recoveryRecord?.(tx.commit.commit_id),
            ).phase,
          ),
        )
      }
    />
  );
  const hasActivity = Boolean(
    activity.agents.length ||
    activity.workflows.length ||
    activity.packages.length ||
    activity.transactions.length ||
    activity.history.length ||
    walletPendingActions.length ||
    commits.length ||
    scheduled.length ||
    policy.changes.length ||
    policySignatures,
  );
  const waiting = Boolean(
    pending ||
    pendingCommit ||
    scheduled.length ||
    policy.changes.length ||
    policySignatures,
  );
  useEffect(() => {
    setWorthShowing(hasActivity, waiting);
  }, [hasActivity, waiting, setWorthShowing]);
  useEffect(() => () => setWorthShowing(false, false), [setWorthShowing]);
  // A new wallet request reopens the sheet: it holds the only sign controls.
  // Key it like WalletReview picks its request: the live commit comes first.
  const reviewKey =
    pendingCommit?.commit_id ??
    pending?.id ??
    policy.changes[0]?.id ??
    policyWallets.signing[0]?.rows[0]?.id;
  useEffect(() => {
    if (sheet && reviewKey) setPanelOpen(true);
  }, [sheet, reviewKey, setPanelOpen]);
  const showRail = hasActivity && panelOpen;
  // Still in play (the current request, or a commit not yet settled) goes in
  // To sign; everything else is History, newest first.
  const isCurrent = (tx: ActivityTransaction) =>
    (tx.sequence ?? -Infinity) > turnStart;
  // A batch (one commit batch or one wallet request) moves as one: it stays
  // in To sign until every part of it is finished.
  const liveBatches = new Set(
    transactions
      .filter((tx) => isToSign(tx, isCurrent(tx)))
      .map((tx) => batchKey(tx) ?? tx.id),
  );
  const toSign = transactions.filter((tx) =>
    liveBatches.has(batchKey(tx) ?? tx.id),
  );
  const history = transactions.filter((tx) => !toSign.includes(tx));
  const fit = usePanelFit(railRef, showRail && !sheet, toSign.length);
  const hasToSign = Boolean(toSign.length || waiting || queue.length);
  const transactionTitle = (
    signing || waiting
      ? STATES.toSign
      : toSign.some((tx) => tx.commit || tx.action)
        ? STATES.confirming
        : STATES.working
  ).label;
  // A new wallet request reopens a folded To sign.
  const [signOpen, setSignOpen] = useState(true);
  useEffect(() => {
    if (reviewKey) setSignOpen(true);
  }, [reviewKey]);
  const network = sharedNetwork(toSign);
  const transactionContent = (
    <SaidNetwork.Provider value={network.name}>
      {toSign.length > 0 && (
        <ToSignWell max={fit.sign}>
          {toSign.map((tx) => card(progress(tx)))}
        </ToSignWell>
      )}
      <WalletReview
        queue={visibleQueue}
        onDismiss={(id) => setDismissed((current) => [...current, id])}
      />
      {visibleQueue.length < queue.length && (
        <AomiButton
          variant="ghost"
          size="sm"
          className="mt-2 w-full"
          onClick={() => setDismissed([])}
        >
          Show unresolved wallet requests
        </AomiButton>
      )}
      {scheduled.length ? (
        <Suspense fallback={null}>
          <ScheduledApproval refs={scheduled} />
        </Suspense>
      ) : null}
    </SaidNetwork.Provider>
  );
  const failedHistory = history.filter((tx) => {
    const state = transactionProgress(tx);
    return !state.rejected && state.failed;
  }).length;
  const groups = (
    <>
      {activity.packages.length > 0 && (
        <Group
          title="Packages"
          count={activity.packages.length}
          summary={<PackageLogos ids={activity.packages} />}
        >
          <ActivePackages ids={activity.packages} />
        </Group>
      )}
      <RunGroup title="Workflows" runs={activity.workflows} />
      <RunGroup title="Subagents" runs={activity.agents} />
      {policy.changes.length > 0 && (
        <Group title="Review policy change" count={policy.changes.length}>
          <div className="flex flex-col gap-3">
            {policy.changes.map((change) => (
              <WaitingPolicyChange
                key={change.id}
                change={change}
                onDecided={(id) => {
                  policy.drop(id);
                  policyWallets.reload();
                }}
                onStale={policy.reload}
              />
            ))}
          </div>
        </Group>
      )}
      {policySignatures > 0 && (
        <Group title="Sign policy on chain" count={policySignatures}>
          <div className="flex flex-col gap-3">
            {policyWallets.signing.map((wallet) => (
              <WalletSignatures
                key={wallet.policies.agent_wallet_id}
                wallet={wallet.policies}
                rows={wallet.rows}
                onConfirmed={policyWallets.update}
                onStale={policyWallets.reload}
              />
            ))}
          </div>
        </Group>
      )}
      <SectionPresence show={hasToSign && !(sheet && signing)} id="to-sign">
        <Group
          title={transactionTitle}
          count={toSign.length || undefined}
          label={network.label}
          open={signOpen}
          onOpenChange={setSignOpen}
          summary={
            waiting ? (
              <span
                aria-hidden="true"
                className="bg-aomi-warning block size-1.5 rounded-full"
              />
            ) : undefined
          }
        >
          {transactionContent}
        </Group>
      </SectionPresence>
      <SectionPresence show={history.length > 0} id="history">
        <Group
          title="History"
          count={history.length}
          summary={failedHistory ? `${failedHistory} failed` : undefined}
        >
          <ShowSome
            noun="transactions"
            limit={3}
            items={history.map((tx) => (
              <m.div
                key={tx.id}
                layout="position"
                initial={reduceMotion ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={reduceMotion ? undefined : { opacity: 0, height: 0 }}
                transition={{
                  duration: reduceMotion ? 0 : 0.28,
                  ease: [0.22, 1, 0.36, 1],
                  // Arrive just after the card leaves To sign.
                  delay: reduceMotion ? 0 : 0.12,
                }}
                className="overflow-hidden"
              >
                <HistoryRow transaction={tx} />
              </m.div>
            ))}
          />
        </Group>
      </SectionPresence>
    </>
  );
  useLayoutEffect(() => {
    const parent = anchorRef.current?.parentElement;
    if (!parent) return;
    layoutParent.current = parent;
    if (compact || sheet) {
      parent.style.removeProperty("--activity-chat-max-width");
      return;
    }
    // Make room only as wide as the rail is now: 0 when it is about to slide
    // open (onUpdate then widens the room with it), full when it mounted
    // open. Jumping straight to full jerks the chat for a frame on open; a
    // closing rail keeps shrinking the room through onUpdate.
    const rail = railRef.current;
    if (!showRail && !rail) {
      parent.style.removeProperty("--activity-chat-max-width");
      return;
    }
    const progress = rail
      ? Math.max(0, Math.min(1, rail.getBoundingClientRect().width / 352))
      : 0;
    parent.style.setProperty(
      "--activity-chat-max-width",
      `calc(100% - (100cqw - 960px) * ${progress})`,
    );
  }, [showRail, compact, sheet]);
  if (sheet) {
    return (
      <>
        <span ref={anchorRef} className="hidden" aria-hidden="true" />
        <AnimatePresence initial={false}>
          {showRail && (
            <ActivitySheet
              key="activity"
              title={signing ? "Review transaction" : "Activity"}
              label={signing ? network.label : undefined}
              onClose={() => setPanelOpen(false)}
            >
              <div className="divide-aomi-border divide-y [&>section:first-child]:pt-2">
                {signing && (
                  <div className="pt-1 pb-4">{transactionContent}</div>
                )}
                {groups}
              </div>
            </ActivitySheet>
          )}
        </AnimatePresence>
      </>
    );
  }
  return (
    <>
      <span ref={anchorRef} className="hidden" aria-hidden="true" />
      <AnimatePresence initial={false}>
        {showRail && (
          <m.aside
            ref={railRef}
            onUpdate={(latest) => {
              const parent = railRef.current?.parentElement;
              if (!parent || typeof latest.width !== "number") return;
              layoutParent.current = parent;
              const progress = Math.max(0, Math.min(1, latest.width / 352));
              parent.style.setProperty(
                "--activity-chat-max-width",
                `calc(100% - (100cqw - 960px) * ${progress})`,
              );
            }}
            key="activity"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 352, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{
              duration: reduceMotion ? 0 : 0.32,
              ease: [0.22, 1, 0.36, 1],
            }}
            aria-label="Chat activity"
            onKeyDown={(event) => {
              if (event.key === "Escape" && compact) {
                setPanelOpen(false);
              }
            }}
            className={cn(
              "aui-activity-sidebar max-h-full max-w-full shrink-0 overflow-x-hidden overflow-y-auto",
              // z-30: local stacking, the compact panel above the thread.
              compact ? "absolute top-0 right-0 z-30" : "relative top-0 block",
            )}
          >
            <div className="w-[352px] max-w-[100cqw] py-4 pr-6 pl-3">
              <div className="border-aomi-border bg-aomi-raised divide-aomi-border rounded-shell divide-y border px-4">
                <ReviewPageSize.Provider value={fit.changes}>
                  {groups}
                </ReviewPageSize.Provider>
              </div>
            </div>
          </m.aside>
        )}
      </AnimatePresence>
    </>
  );
}

/**
 * Phone presentation of the activity panel: a modal sheet over the chat and
 * composer. Drag the handle down, tap the scrim, or press Escape to close.
 * It is modal: focus stays inside until it closes.
 */
function ActivitySheet({
  title,
  label,
  onClose,
  children,
}: {
  title: string;
  /** Beside the title: what all of it is on. */
  label?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const dragControls = useDragControls();
  const titleId = useId();
  const frameRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const occluded = useOccludedBottom(frameRef);
  useModalFocus(frameRef, sheetRef, onClose);
  const transition = {
    duration: reduceMotion ? 0 : 0.32,
    ease: [0.22, 1, 0.36, 1] as const,
  };
  // Own the drag and transform features: standalone consumers may not mount
  // LazyMotion, and without it the sheet would stay parked off-screen.
  return (
    <LazyMotion features={domMax}>
      <m.div
        ref={frameRef}
        /* z-30: local stacking, the panel above the thread it overlays. */
        className="absolute inset-0 z-30"
        data-testid="activity-sheet"
      >
        <m.div
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={transition}
          onClick={onClose}
          className="bg-aomi-backdrop backdrop-blur-aomi absolute inset-0"
        />
        <m.aside
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={transition}
          drag="y"
          dragControls={dragControls}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 96 || info.velocity.y > 500) onClose();
          }}
          ref={sheetRef}
          tabIndex={-1}
          onKeyDown={(event) => trapTab(event, sheetRef.current)}
          className="border-aomi-border bg-aomi-raised text-aomi-fg rounded-t-shell shadow-modal absolute inset-x-0 bottom-0 flex max-h-[calc(100%-1.5rem)] flex-col border-t outline-none"
        >
          <div
            onPointerDown={(event) => dragControls.start(event)}
            className="shrink-0 cursor-grab touch-none px-4 pt-2 pb-2 active:cursor-grabbing"
          >
            <div
              aria-hidden="true"
              className="bg-aomi-border mx-auto mb-2 h-1 w-9 rounded-full"
            />
            <div className="flex items-center justify-between gap-3">
              <h2 id={titleId} className="type-title min-w-0 flex-1 truncate">
                {title}
              </h2>
              {label}
              <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                onPointerDown={(event) => event.stopPropagation()}
                className={cn(
                  focusRing,
                  "bg-aomi-surface-2 text-aomi-muted hover:text-aomi-fg flex size-8 items-center justify-center rounded-full transition-colors",
                )}
              >
                <XIcon className="size-4" />
              </button>
            </div>
          </div>
          <div
            className="aui-activity-sidebar min-h-0 overflow-y-auto overscroll-contain px-4"
            style={{
              paddingBottom: `calc(${occluded}px + max(1rem, env(safe-area-inset-bottom)))`,
            }}
          >
            {children}
          </div>
        </m.aside>
      </m.div>
    </LazyMotion>
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Keeps Tab and Shift+Tab cycling inside the open sheet. */
function trapTab(event: KeyboardEvent<HTMLElement>, sheet: HTMLElement | null) {
  if (event.key !== "Tab" || !sheet) return;
  const focusable = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!first || !last) {
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === sheet)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * Modal focus for the sheet: focus moves in on open and back to whatever
 * opened it on close, the chat behind it is inert, and Escape closes it from
 * anywhere on the page.
 */
function useModalFocus(
  frameRef: RefObject<HTMLElement | null>,
  sheetRef: RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    sheetRef.current?.focus({ preventScroll: true });
    const frame = frameRef.current;
    const background = [...(frame?.parentElement?.children ?? [])].filter(
      (element): element is HTMLElement =>
        element !== frame && element instanceof HTMLElement && !element.inert,
    );
    for (const element of background) element.inert = true;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      for (const element of background) element.inert = false;
      // Not back into a text field: on a phone that reopens the keyboard.
      const editable =
        previous?.isContentEditable ||
        previous instanceof HTMLInputElement ||
        previous instanceof HTMLTextAreaElement;
      if (previous?.isConnected && !editable)
        previous.focus({ preventScroll: true });
    };
  }, [frameRef, sheetRef]);
}

/**
 * How far an element's bottom edge runs past the visible viewport. iOS Safari
 * sizes `100vh` layouts for its collapsed toolbar, so while the toolbar shows,
 * the bottom of the thread (and a sheet pinned to it) sits behind it.
 */
function useOccludedBottom(ref: RefObject<HTMLElement | null>) {
  const [occluded, setOccluded] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof window === "undefined") return;
    const viewport = window.visualViewport;
    const update = () => {
      const visibleBottom = viewport
        ? viewport.offsetTop + viewport.height
        : window.innerHeight;
      setOccluded(
        Math.max(
          0,
          Math.round(element.getBoundingClientRect().bottom - visibleBottom),
        ),
      );
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [ref]);
  return occluded;
}

/**
 * A panel section that folds to one line. Closed, `summary` stands in for
 * the content on the right of the title (logos, "2 working", a dot).
 */
const FULL = { sign: 3, changes: 4 };

/**
 * How many To sign rows (1–3) and Wallet changes rows a page (1–4) the rail
 * shows so that it fits its height without a scroll, measured: what else it
 * holds (the Packages row, the headings, the review's facts and buttons)
 * keeps its height. Wallet changes gives way first, down to two rows; then
 * To sign, down to one; then Wallet changes, down to one.
 */
function usePanelFit(
  railRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  toSign: number,
) {
  const [fit, setFit] = useState(FULL);
  useEffect(() => {
    const rail = railRef.current;
    const room = rail?.parentElement;
    if (!enabled || !rail || !room || typeof ResizeObserver === "undefined")
      return;
    const measure = () => {
      // No layout (a test DOM): nothing to fit.
      if (!room.clientHeight) return;
      const content = rail.firstElementChild as HTMLElement | null;
      const well = rail.querySelector<HTMLElement>("[data-sign-well]");
      const rows = rail.querySelector<HTMLElement>("[data-impact-rows]");
      const entries = Number(rows?.dataset.impactRows ?? 0);
      const row = rows?.firstElementChild?.getBoundingClientRect().height || 52;
      // The content's height, not the rail's: the rail stretches to the
      // room, so its own height is the room's whatever it holds.
      const spare =
        room.clientHeight -
        ((content?.offsetHeight ?? 0) -
          (well?.offsetHeight ?? 0) -
          (rows?.offsetHeight ?? 0));
      const height = (sign: number, changes: number) =>
        (well
          ? toSign > sign
            ? sign * ROW_HEIGHT + ROW_PEEK + MORE_LINE
            : toSign * ROW_HEIGHT
          : 0) +
        Math.min(changes, entries) * row;
      let { sign, changes } = FULL;
      while (height(sign, changes) > spare && (sign > 1 || changes > 1)) {
        if (changes > 2 || sign === 1) changes--;
        else sign--;
      }
      setFit((now) =>
        now.sign === sign && now.changes === changes ? now : { sign, changes },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(room);
    if (rail.firstElementChild) observer.observe(rail.firstElementChild);
    return () => observer.disconnect();
  }, [railRef, enabled, toSign]);
  return enabled ? fit : FULL;
}

function RunGroup({
  title,
  runs,
}: {
  title: "Workflows" | "Subagents";
  runs: TaskRunState[];
}) {
  if (!runs.length) return null;
  const running = runs.filter((run) => run.status === "running").length;
  return (
    <Group
      title={title}
      count={runs.length}
      summary={
        running > 0 ? (
          <span className="inline-flex items-center gap-1.5">
            <CircleNotchIcon
              className="size-3.5 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            {running} working
          </span>
        ) : undefined
      }
    >
      <ShowSome
        noun={title.toLowerCase()}
        limit={2}
        items={[...runs]
          .sort(
            (a, b) =>
              Number(b.status === "running") - Number(a.status === "running"),
          )
          .map((agent) => (
            <SubagentRow key={agent.agentId} agent={agent} />
          ))}
      />
    </Group>
  );
}

function Group({
  title,
  count,
  label,
  summary,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  children,
}: {
  title: string;
  count?: number;
  /** What everything inside shares, before the caret. */
  label?: ReactNode;
  summary?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const open = controlledOpen ?? ownOpen;
  const toggle = () => {
    if (onOpenChange) onOpenChange(!open);
    else setOwnOpen(!open);
  };

  return (
    <section className="py-3.5" aria-label={title}>
      <GroupHeader
        title={title}
        count={count}
        label={label}
        open={open}
        summary={open ? undefined : summary}
        onToggle={toggle}
      />
      <div
        aria-hidden={!open}
        inert={!open}
        data-activity-group-content={title}
        className={cn(
          "duration-base ease-aomi grid transition-[grid-template-rows,opacity] motion-reduce:transition-none",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="relative min-h-0 overflow-hidden">
          <div className="pt-2.5">{children}</div>
        </div>
      </div>
    </section>
  );
}

/**
 * A panel section's `SectionHeader`. With `onToggle`, the chevron is the
 * disclosure button and its hit area stretches over the whole header row.
 */
function GroupHeader({
  title,
  count,
  label,
  open,
  summary,
  onToggle,
  className,
}: {
  title: string;
  count?: number;
  label?: ReactNode;
  open: boolean;
  summary?: ReactNode;
  onToggle?: () => void;
  className?: string;
}) {
  const headingId = useId();
  return (
    <SectionHeader
      as="h2"
      id={headingId}
      title={title}
      count={count}
      className={cn("group/header relative", className)}
      action={
        onToggle ? (
          <>
            {summary ? (
              <span className="type-meta text-aomi-muted group-hover/header:text-aomi-fg flex min-w-0 items-center transition-colors">
                {summary}
              </span>
            ) : null}
            {label}
            <button
              type="button"
              aria-expanded={open}
              aria-labelledby={headingId}
              onClick={onToggle}
              className={cn(
                focusRing,
                "text-aomi-muted group-hover/header:text-aomi-fg rounded-control flex size-7 items-center justify-center transition-colors after:absolute after:inset-0 after:content-['']",
              )}
            >
              <FoldCaret open={!!open} className="text-current" />
            </button>
          </>
        ) : undefined
      }
    />
  );
}

/** A section that slides open when it first has something and shut when it
 * empties, instead of popping in and out of the panel. */
function SectionPresence({
  show,
  id,
  children,
}: {
  show: boolean;
  id: string;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {show && (
        <m.div
          key={id}
          initial={reduceMotion ? false : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
          transition={{
            duration: reduceMotion ? 0 : 0.3,
            ease: [0.22, 1, 0.36, 1],
          }}
          className="overflow-hidden"
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
}

/** The first `limit` rows, then "Show all N" to open the rest. */
function ShowSome({
  items,
  limit,
  noun,
}: {
  items: ReactNode[];
  limit: number;
  noun: string;
}) {
  const [all, setAll] = useState(false);
  const more = items.length > limit;
  return (
    <div className="flex flex-col">
      <AnimatePresence initial={false}>
        {all || !more ? items : items.slice(0, limit)}
      </AnimatePresence>
      {more ? (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className={cn(
            focusRing,
            "type-meta text-aomi-muted hover:text-aomi-fg rounded-control mt-1 flex w-fit items-center gap-2 py-1 transition-colors motion-reduce:transition-none",
          )}
        >
          <span aria-hidden="true">⋯</span>
          {all ? `Show fewer ${noun}` : `Show all ${items.length} ${noun}`}
        </button>
      ) : null}
    </div>
  );
}

/** An activated package as the Library names it; a built-in skill's id is
 * not a package's, so it draws the skill's own mark. */
function packageChip(
  id: string,
  { packages }: TraceAttribution,
): Extract<DisplayChip, { kind: "text" }> {
  return {
    kind: "text",
    icon: id.includes("/") ? `package:${id}` : `skill:${id}`,
    label:
      packages?.find((item) => item.id === id)?.label ??
      skillLabel({ name: id.split("/").at(-1) ?? id }),
  };
}

/** Folded Packages: each package's mark, as many as fit, then "+N". */
function PackageLogos({ ids }: { ids: string[] }) {
  const attribution = useTraceAttribution();
  const max = 7;
  return (
    <span className="flex items-center gap-1.5">
      {ids.slice(0, max).map((id) => {
        const chip = packageChip(id, attribution);
        const Glyph = traceIcon(chip.icon, attribution.packages);
        return (
          <Glyph
            key={id}
            className="size-3.5 shrink-0"
            aria-label={chip.label}
            role="img"
          />
        );
      })}
      {ids.length > max ? (
        <span className="tabular-nums">+{ids.length - max}</span>
      ) : null}
    </span>
  );
}

function ActivePackages({ ids }: { ids: string[] }) {
  const attribution = useTraceAttribution();
  return (
    <div className="flex flex-wrap gap-2">
      {ids.map((id) => (
        <ToolChipView key={id} chip={packageChip(id, attribution)} />
      ))}
    </div>
  );
}
