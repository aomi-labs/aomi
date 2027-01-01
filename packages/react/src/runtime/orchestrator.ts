"use client";

import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useSyncExternalStore,
} from "react";

import {
  AgentApiError,
  CLIENT_TYPE_WEB_UI,
  Session as ClientSession,
  UserState as UserStateValue,
  isAomiError,
  type ActionCapabilities,
  type CommitCapabilities,
  type AgentTarget,
  type AomiClient,
  type SendOptions,
  type SessionSnapshot,
  type UserState,
  stripCapabilityHints,
} from "@aomi-labs/client";
import { useThreadContext } from "../contexts/thread-context";
import { SessionManager } from "./session-manager";
import { isGenericTitle, reconcileGeneratedThreadTitle } from "./thread-title";
import { isSending, isTurnActive, isTurnOver } from "./turn-state";

type OrchestratorOptions = {
  getUserState: () => UserState;
  getTarget: () => AgentTarget;
  getModel?: () => string | null | undefined;
  getClientId?: () => string | undefined;
  getActions?: () => ActionCapabilities | undefined;
  getCommits?: () => CommitCapabilities | undefined;
  /** The server allows a guest one open turn across all chats. */
  isGuest?: () => boolean;
  /** A new turn is about to be sent; never a steer or a send while busy. */
  onTurnStart?: (threadId: string) => void;
  onSendSuccess?: (threadId: string) => void;
  /** A turn this runtime watched has finished, failed or been stopped. */
  onTurnEnded?: (threadId: string) => void;
  /** All chats were closed because the guest behind them expired. */
  onGuestExpired?: () => void;
  onGuestRetryFailed?: (threadId: string, draft: string) => void;
  onSendError?: (threadId: string, error: unknown) => Promise<void> | void;
  /** A chat the server already has; its history must load before a Send. */
  isSavedThread?: (threadId: string) => boolean;
};

/**
 * Calls `onEnded` once each time a turn this session started or saw running
 * reaches its end. The turn shown before a send is not the one being waited
 * for, so a send that never starts reports nothing.
 */
function watchTurnEnds(onEnded: (snapshot: SessionSnapshot) => void) {
  let waiting: { previousTurn?: string } | null = null;
  return (snapshot: SessionSnapshot) => {
    if (!waiting && isSending(snapshot))
      waiting = { previousTurn: snapshot.turnId };
    else if (!waiting && isTurnActive(snapshot)) waiting = {};
    if (
      waiting &&
      snapshot.turnId &&
      snapshot.turnId !== waiting.previousTurn &&
      !isSending(snapshot) &&
      isTurnOver(snapshot)
    ) {
      waiting = null;
      onEnded(snapshot);
    }
  };
}

/** The turn only waits for the person to answer a question. */
function awaitsAnswer(session: ClientSession) {
  const { turnState, turnId } = session.getSnapshot();
  const open = session.actions
    .includingUserInput()
    .filter(
      (action) => action.turn_id === turnId && action.state === "pending",
    );
  return (
    turnState === "awaiting_action" &&
    open.length > 0 &&
    open.every((action) => action.request.type === "user_input")
  );
}

/** Stop this turn if the server agrees that it still only waits for an answer. */
async function endQuestion(
  session: ClientSession,
  turnId: string | undefined,
  allowed = () => true,
) {
  // Another tab may have answered it since; that turn is working again.
  if (
    (await session.sync()).has_more ||
    session.getSnapshot().turnId !== turnId ||
    !awaitsAnswer(session) ||
    !allowed()
  )
    return false;
  await session.interrupt();
  return true;
}

export function useRuntimeOrchestrator(
  aomiClient: AomiClient,
  options: OrchestratorOptions,
) {
  const threads = useThreadContext();
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  const clientRef = useRef(aomiClient);
  clientRef.current = aomiClient;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const managerRef = useRef<SessionManager | null>(null);
  const loaded = useRef(new Set<string>());
  const failedLoads = useRef(new Set<string>());
  const loading = useRef(new Map<string, Promise<void>>());
  const [, loadSettled] = useReducer((count: number) => count + 1, 0);
  const sessionSubscriptions = useRef(new Map<string, () => void>());

  if (!managerRef.current) {
    managerRef.current = new SessionManager(() => clientRef.current);
  }
  const sessionManager = managerRef.current;
  // Bumped whenever every chat is closed; work started before it is dropped.
  const generation = useRef(0);

  const refreshTitle = useCallback(
    (threadId: string, session: ClientSession) => {
      const titleAtRefresh =
        threadsRef.current.getThreadMetadata(threadId)?.title;
      void clientRef.current.agent.sessions
        .get(threadId)
        .then((saved) => {
          if (sessionManager.get(threadId) !== session) return;
          if (
            saved.title &&
            threadsRef.current.getThreadMetadata(threadId)?.title ===
              titleAtRefresh
          )
            threadsRef.current.updateThreadMetadata(threadId, {
              title: reconcileGeneratedThreadTitle(titleAtRefresh, saved.title),
            });
        })
        .catch((error) => console.debug("Unable to refresh chat title", error));
    },
    [sessionManager],
  );

  const getSession = useCallback(
    (threadId: string): ClientSession => {
      const runtime = optionsRef.current;
      const getUserState = () =>
        UserStateValue.withExt(
          runtime.getUserState(),
          "client_type",
          CLIENT_TYPE_WEB_UI,
        );
      const sessionOptions = {
        target: runtime.getTarget(),
        model: runtime.getModel?.(),
        clientId: runtime.getClientId?.(),
        getUserState,
        actions: runtime.getActions?.(),
        commits: runtime.getCommits?.(),
      };
      const existing = sessionManager.get(threadId);
      if (existing) {
        existing.syncRuntimeOptions(sessionOptions);
        return existing;
      }

      const session = sessionManager.getOrCreate(threadId, sessionOptions);
      let lastSeenTitle: string | undefined;
      const onSnapshot = watchTurnEnds((snapshot) => {
        optionsRef.current.onTurnEnded?.(threadId);
        if (!snapshot.title) refreshTitle(threadId, session);
      });
      sessionSubscriptions.current.set(
        threadId,
        session.subscribe(() => {
          const snapshot = session.getSnapshot();
          const metadata = threadsRef.current.getThreadMetadata(threadId);
          if (
            snapshot.pendingUserMessage &&
            metadata &&
            isGenericTitle(metadata.title)
          ) {
            // A local fallback until the server's title arrives; "New chat"
            // stays a display label, never a stored title.
            threadsRef.current.updateThreadMetadata(threadId, {
              title: stripCapabilityHints(snapshot.pendingUserMessage)
                .trim()
                .slice(0, 80),
            });
          }
          if (snapshot.title && snapshot.title !== lastSeenTitle) {
            lastSeenTitle = snapshot.title;
            threadsRef.current.updateThreadMetadata(threadId, {
              title: reconcileGeneratedThreadTitle(
                threadsRef.current.getThreadMetadata(threadId)?.title,
                snapshot.title,
              ),
            });
          }
          onSnapshot(snapshot);
          threadsRef.current.updateThreadMetadata(threadId, {
            pending: isSending(snapshot),
          });
        }),
      );
      return session;
    },
    [refreshTitle, sessionManager],
  );

  const closeSession = useCallback(
    (threadId: string) => {
      sessionSubscriptions.current.get(threadId)?.();
      sessionSubscriptions.current.delete(threadId);
      loaded.current.delete(threadId);
      failedLoads.current.delete(threadId);
      loading.current.delete(threadId);
      sessionManager.close(threadId);
    },
    [sessionManager],
  );

  const closeAllSessions = useCallback(() => {
    generation.current++;
    for (const unsubscribe of sessionSubscriptions.current.values()) {
      unsubscribe();
    }
    sessionSubscriptions.current.clear();
    loaded.current.clear();
    failedLoads.current.clear();
    loading.current.clear();
    sessionManager.closeAll();
  }, [sessionManager]);

  /** The question a guest left open in `threadId` when they signed in. */
  const guestQuestion = useRef<{ threadId: string; turnId?: string }>(
    undefined,
  );
  const markGuestQuestion = useCallback(
    (threadId?: string) => {
      const session = threadId ? sessionManager.get(threadId) : undefined;
      guestQuestion.current =
        threadId && session && awaitsAnswer(session)
          ? { threadId, turnId: session.getSnapshot().turnId }
          : undefined;
    },
    [sessionManager],
  );

  const ensureInitialState = useCallback(
    (threadId: string): Promise<void> => {
      if (loaded.current.has(threadId)) return Promise.resolve();
      const pending = loading.current.get(threadId);
      if (pending) return pending;
      const session = getSession(threadId);
      failedLoads.current.delete(threadId);
      const request = session
        .fetchCurrentState()
        .then(async () => {
          const question = guestQuestion.current;
          if (
            question?.threadId !== threadId ||
            sessionManager.get(threadId) !== session
          )
            return;
          guestQuestion.current = undefined;
          // The account didn't ask for this stop, so a failure leaves the chat as it is.
          await endQuestion(session, question.turnId).catch((error) =>
            console.debug("Unable to end the guest's question", error),
          );
        })
        .then(
          () => {
            if (sessionManager.get(threadId) === session)
              loaded.current.add(threadId);
          },
          (error: unknown) => {
            if (sessionManager.get(threadId) === session)
              failedLoads.current.add(threadId);
            throw error;
          },
        )
        .finally(() => {
          if (loading.current.get(threadId) === request) {
            loading.current.delete(threadId);
            loadSettled();
          }
        });
      loading.current.set(threadId, request);
      return request;
    },
    [getSession, sessionManager],
  );

  /** A remote chat whose history has not arrived (or failed) yet. */
  const isLoading = useCallback(
    (threadId: string) =>
      !loaded.current.has(threadId) && !failedLoads.current.has(threadId),
    [],
  );
  const isLoaded = useCallback(
    (threadId: string) => loaded.current.has(threadId),
    [],
  );
  /** The last history request for this chat failed and none is in flight. */
  const hasLoadFailed = useCallback(
    (threadId: string) =>
      failedLoads.current.has(threadId) && !loading.current.has(threadId),
    [],
  );
  /** Ask for the history again and show it loading meanwhile. */
  const retryLoad = useCallback(
    (threadId: string) => {
      const request = ensureInitialState(threadId);
      loadSettled();
      return request;
    },
    [ensureInitialState],
  );

  /** End the guest's question that waits in another chat, if there is one. */
  const leaveWaitingQuestion = useCallback(
    async (sender: ClientSession) => {
      if (!optionsRef.current.isGuest?.()) return false;
      const waiting: ClientSession[] = [];
      sessionManager.forEach((session) => {
        if (session !== sender && awaitsAnswer(session)) waiting.push(session);
      });
      const [session] = waiting;
      if (!session) return false;
      return endQuestion(session, session.getSnapshot().turnId, () =>
        Boolean(optionsRef.current.isGuest?.()),
      );
    },
    [sessionManager],
  );

  const sendOnce = useCallback(
    async (text: string, threadId: string, sendOptions?: SendOptions) => {
      // A history read already in flight (a restored chat loads before the
      // list confirms it) finishes first, so a send never lands before it.
      await loading.current.get(threadId)?.catch(() => undefined);
      // A reply into history that never arrived would read as a new chat
      // and hide the failure; the history has to load first.
      if (
        !loaded.current.has(threadId) &&
        optionsRef.current.isSavedThread?.(threadId)
      )
        throw new Error(
          "This conversation hasn't loaded yet. Load it again, then send your message.",
        );
      const session = getSession(threadId);
      const plain =
        !sendOptions?.edit &&
        !sendOptions?.regenerate &&
        !sendOptions?.onboardingContinue;
      // A plain follow-up while the turn works joins that turn.
      const { turnState, isSubmitting } = session.getSnapshot();
      if (
        plain &&
        turnState === "processing" &&
        !isSubmitting &&
        (await session.steer(text))
      )
        return;
      const before = session.getSnapshot();
      if (!isSending(before) && !isTurnActive(before))
        optionsRef.current.onTurnStart?.(threadId);
      const firstTurn = !before.turnId;
      try {
        await session.sendAsync(text, sendOptions);
      } catch (error) {
        if (
          !plain ||
          !isAomiError(error, "session_busy") ||
          !(await leaveWaitingQuestion(session).catch(() => false))
        )
          throw error;
        await session.sendAsync(text, sendOptions);
      }
      if (sessionManager.get(threadId) !== session) return;
      loaded.current.add(threadId);
      optionsRef.current.onSendSuccess?.(threadId);
      threadsRef.current.updateThreadMetadata(threadId, {
        lastActiveAt: new Date().toISOString(),
      });
      // The saved title can exist as soon as the start is accepted; read it
      // now rather than only when the first turn ends.
      if (firstTurn && !session.getSnapshot().title)
        refreshTitle(threadId, session);
    },
    [getSession, leaveWaitingQuestion, refreshTitle, sessionManager],
  );

  const reportFailure = useCallback(
    async (threadId: string, error: unknown, startedIn: number) => {
      if (startedIn === generation.current)
        await optionsRef.current.onSendError?.(threadId, error);
      throw error;
    },
    [],
  );

  const sendMessage = useCallback(
    async (text: string, threadId: string, sendOptions?: SendOptions) => {
      const startedIn = generation.current;
      try {
        await sendOnce(text, threadId, sendOptions);
        return;
      } catch (error) {
        const guestExpired =
          error instanceof AgentApiError &&
          error.isGuestIdentityChanged &&
          !sendOptions?.edit &&
          !sendOptions?.regenerate &&
          !sendOptions?.onboardingContinue &&
          startedIn === generation.current &&
          threadsRef.current.currentThreadId === threadId;
        if (!guestExpired) return reportFailure(threadId, error, startedIn);
      }
      // The new guest cannot read the old guest's chat. Send the same text
      // once more in a fresh chat; no history or actions carry over.
      const control = threadsRef.current.getThreadMetadata(threadId)?.control;
      closeAllSessions();
      optionsRef.current.onGuestExpired?.();
      const freshThreadId = threadsRef.current.resetToDefault();
      if (control)
        threadsRef.current.updateThreadMetadata(freshThreadId, { control });
      const retriedIn = generation.current;
      try {
        await sendOnce(text, freshThreadId);
      } catch (error) {
        // The original composer's restore belongs to a discarded generation.
        if (retriedIn === generation.current)
          optionsRef.current.onGuestRetryFailed?.(
            freshThreadId,
            stripCapabilityHints(text),
          );
        await reportFailure(freshThreadId, error, retriedIn);
      }
    },
    [closeAllSessions, reportFailure, sendOnce],
  );

  const cancelGeneration = useCallback(
    async (threadId: string) => {
      await sessionManager.get(threadId)?.interrupt();
    },
    [sessionManager],
  );

  const currentSession = getSession(threads.currentThreadId);
  const snapshot = useSyncExternalStore(
    currentSession.subscribe,
    currentSession.getSnapshot,
    currentSession.getSnapshot,
  );

  useEffect(() => closeAllSessions, [closeAllSessions]);

  return {
    sessionManager,
    currentSession,
    snapshot,
    getSession,
    ensureInitialState,
    markGuestQuestion,
    isLoading,
    isLoaded,
    hasLoadFailed,
    retryLoad,
    sendMessage,
    cancelGeneration,
    closeSession,
    closeAllSessions,
    aomiClientRef: clientRef,
  };
}
