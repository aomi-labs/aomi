"use client";

import { createContext, useContext } from "react";
import type { ThreadMessageLike } from "@assistant-ui/react";

import type {
  SessionAction as Action,
  ActionAttempt,
  ActionResult,
  CommitController,
  CommitView,
  AomiSimulateResponse,
  Event,
  TurnState,
  UserState,
} from "@aomi-labs/client";
import type {
  TransactionSafetyTransport,
  AccountTransport,
} from "@aomi-labs/client";
import type { ThreadMetadata } from "./state/thread-store";
import type {
  Notification,
  NotificationData,
} from "./contexts/notification-context";

// =============================================================================
// AomiRuntimeApi Type
// =============================================================================

export type AomiRuntimeApi = {
  commits?: readonly CommitView[];
  /** Tool steps of turns an Edit or Rerun removed that staged or made a
   * transaction that went out. The chat hides them; the activity panel
   * reads them so a sent transaction keeps its name in History. */
  retainedEvents?: readonly Event[];
  commitController?: CommitController;
  /** Shared authenticated account transport configured by the runtime. */
  account: AccountTransport;
  /** Authenticated transaction safety user controls. Optional for older custom runtimes. */
  transactionSafety?: TransactionSafetyTransport;
  /** Reload the chat list, credits, usage and profile after the account changed in place. */
  refreshAccountData?: () => void;
  /** Catch up on reports that arrived after the current turn's stream closed. */
  refreshThread?: () => Promise<void>;
  // -------------------------------------------------------------------------
  // USER API
  // -------------------------------------------------------------------------
  /** Current user state (wallet connection, address, chain, etc.) */
  user: UserState;
  /** Get current user state synchronously (useful in callbacks) */
  getUserState: () => UserState;
  /** Update user state (partial updates merged with existing state) */
  setUser: (data: Partial<UserState>) => void;
  /** Add or overwrite a value in user_state.ext */
  addExtValue: (key: string, value: unknown) => void;
  /** Remove a value from user_state.ext */
  removeExtValue: (key: string) => void;

  // -------------------------------------------------------------------------
  // THREAD API
  // -------------------------------------------------------------------------
  /** ID of the currently active thread */
  currentThreadId: string;
  /** Key that changes when thread view should remount (use for React key prop) */
  threadViewKey: number;
  /** Metadata for all threads (title, status, lastActiveAt) */
  threadMetadata: Map<string, ThreadMetadata>;
  /** True when the authenticated thread list failed to load. */
  threadListError: boolean;
  /** True while the account's chat history loads. Optional for custom runtimes. */
  threadListLoading?: boolean;
  /** True until live history confirms cached rows and URL restoration. */
  threadListRevalidating?: boolean;
  /** The open saved chat's history failed to load, even after one retry. */
  threadLoadError?: boolean;
  /** Load the open chat's history again after `threadLoadError`. */
  retryThreadLoad?: () => void;
  /** Start loading a saved chat's history before it is selected. */
  prefetchThread?: (threadId: string) => void;
  /** Whether the server has acknowledged this conversation. */
  isRemoteThread?: (threadId: string) => boolean;
  /** Get metadata for a specific thread */
  getThreadMetadata: (threadId: string) => ThreadMetadata | undefined;
  /** Create a new thread and return its ID */
  createThread: () => Promise<string>;
  /** Delete a thread by ID */
  deleteThread: (threadId: string) => Promise<void>;
  /** Rename a thread */
  renameThread: (threadId: string, title: string) => Promise<void>;
  /** Archive a thread */
  archiveThread: (threadId: string) => Promise<void>;
  /** Switch to a thread. If thread doesn't exist, creates a new one. */
  selectThread: (threadId: string) => void;

  // -------------------------------------------------------------------------
  // CHAT API
  // -------------------------------------------------------------------------
  /** Whether the assistant is currently generating a response */
  isRunning: boolean;
  /** True only before the first backend event for a submitted turn. */
  isSubmitting: boolean;
  /** The start request failed in a way that may still have been accepted. */
  isStartUncertain?: boolean;
  /** True while Stop awaits the server's acknowledgment. */
  isStopping?: boolean;
  /** Get messages for a thread (defaults to currentThreadId) */
  getMessages: (threadId?: string) => ThreadMessageLike[];
  /** Send a message to the current thread */
  sendMessage: (text: string) => Promise<void>;
  /** Cancel the current generation */
  cancelGeneration: () => void;

  // -------------------------------------------------------------------------
  // NOTIFICATION API
  // -------------------------------------------------------------------------
  /** All active notifications */
  notifications: Notification[];
  /** Show a notification. Returns the notification ID. */
  showNotification: (params: NotificationData) => string;
  /** Dismiss a notification by ID */
  dismissNotification: (id: string) => void;
  /** Clear all notifications */
  clearAllNotifications: () => void;

  // -------------------------------------------------------------------------
  // ACTION API
  // -------------------------------------------------------------------------
  /** Runtime actions of the visible conversation waiting for a client response. */
  pendingActions: Action[];
  actionAttempts: ReadonlyMap<string, ActionAttempt>;
  /** True while an Action is visible or awaiting backend acknowledgement. */
  hasBlockingActions: boolean;
  executeAction: (id: string) => Promise<void>;
  respondToAction: (id: string, result: ActionResult) => Promise<void>;
  rejectAction: (id: string, reason?: string) => Promise<void>;
  /** Simulate a batch against the current thread session context. */
  simulateBatchTransactions: (
    transactions: Array<{
      to: string;
      value?: string;
      data?: string;
      label?: string;
      chain_id?: number;
      chainId?: number;
    }>,
    options?: { from?: string; chainId?: number },
  ) => Promise<AomiSimulateResponse["result"]>;

  // -------------------------------------------------------------------------
  // EVENT STATE
  // -------------------------------------------------------------------------
  /** Ordered events of the open chat's visible conversation: the turns an
   * Edit or Rerun replaced are left out, as the chat leaves them out. */
  events: readonly Event[];
  /** Backend identity of the current turn, when known. */
  turnId?: string | null;
  /** State of the current turn, as the backend reports it. */
  turnState?: TurnState;
};

// =============================================================================
// Context
// =============================================================================

const AomiRuntimeContext = createContext<AomiRuntimeApi | null>(null);

export const AomiRuntimeApiProvider = AomiRuntimeContext.Provider;

// =============================================================================
// Hook
// =============================================================================

/**
 * Unified hook that provides access to all Aomi runtime APIs.
 *
 * This is the primary way to interact with the Aomi runtime from consumer code.
 * It combines user, thread, chat, notification, and event APIs into a single interface.
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *   const aomi = useAomiRuntime();
 *
 *   // User API
 *   const { user, setUser } = aomi;
 *
 *   // Thread API
 *   const { currentThreadId, createThread, selectThread } = aomi;
 *
 *   // Chat API
 *   const { isRunning, sendMessage, cancelGeneration } = aomi;
 *
 *   // Notification API
 *   const { showNotification } = aomi;
 *
 *   // Event state
 *   const { events, turnState } = aomi;
 * }
 * ```
 */
export function useAomiRuntime(): AomiRuntimeApi {
  const context = useContext(AomiRuntimeContext);
  if (!context) {
    throw new Error(
      "useAomiRuntime must be used within AomiRuntimeProvider. " +
        "Wrap your agent with <AomiRuntimeProvider>...</AomiRuntimeProvider>",
    );
  }
  return context;
}

/** Returns the runtime when mounted, allowing standalone registry previews. */
export function useOptionalAomiRuntime(): AomiRuntimeApi | null {
  return useContext(AomiRuntimeContext);
}
