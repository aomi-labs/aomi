import type {
  Action,
  AgentTarget,
  Event,
  EventPage,
  MessageEvent,
  TurnState,
} from "../agent/types";
import type { ActionAttempt, ActionCapabilities } from "../actions";
import type { UserState } from "../user-state";
import type { CommitView, CommitCapabilities } from "../commits";
import type { AomiActiveWallet } from "../account/wallets";

/**
 * Replace the conversation from a durable message and continue it as a normal
 * turn. `edit` is a user message key; `regenerate` reruns the user message
 * before an assistant message key.
 */
export type SendOptions = {
  /** Request a read-only Portal continuation for this turn only. */
  onboardingContinue?: true;
  /** Enabled publisher/name packages to activate before the turn's first model request. */
  packages?: readonly string[];
  regenerate?: string;
  edit?: string;
  /** Private agent credential for this message only; sent as a header, never in the intent. */
  apiKey?: string;
};

export type SendResult = {
  messages: readonly MessageEvent[];
  title?: string;
};

export type SessionSnapshot = Readonly<{
  sessionId: string;
  cursor?: string;
  turnId?: string;
  turnState?: TurnState;
  /** In session history only, pre-stream legacy messages have stable negative
   * sequences. Stream positions, event IDs, cursors and wire pages stay raw. */
  events: readonly Event[];
  messages: readonly MessageEvent[];
  /** Provisional display only; never advances the durable cursor. */
  liveMessages?: readonly MessageEvent[];
  actions: readonly Action[];
  commits: readonly CommitView[];
  title?: string;
  /** The thread's active wallet id per family (`w_<id>`), once the backend reports one. */
  activeWallet?: AomiActiveWallet;
  isStreaming: boolean;
  isSubmitting: boolean;
  /** True while Stop waits for the server to confirm it. */
  isStopping?: boolean;
  /** The backend may or may not have accepted the send; Stop can check and retry the same request. */
  isStartUncertain?: boolean;
  /** Scoped Stop ACK; the durable terminal event may arrive in a later page. */
  stoppedTurnId?: string;
  /** Scoped terminal ACKs retained until their ordered history catches up. */
  terminalTurns?: readonly Readonly<{
    turnId: string;
    state: "complete" | "failed" | "interrupted";
  }>[];
  /**
   * Optimistic echo of the outbound message for the in-flight turn. Set the
   * moment `send`/`sendAsync` is called and cleared when the server's own
   * user message event arrives (which can trail the start response by a
   * page or two). Render this so the just-sent message never disappears.
   */
  pendingUserMessage?: string;
  /** User message key that `pendingUserMessage` replaces (Edit or Rerun). */
  pendingReplacesMessageKey?: string;
  /** Follow-ups sent with `steer` that the running turn has not taken yet. */
  pendingSteers?: readonly string[];
  actionAttempts: ReadonlyMap<string, ActionAttempt>;
  /** Per-turn browser-clock durations; receipt is distinct from rendering. */
  timing?: Readonly<{
    startedAt: number;
    acknowledgedMs?: number;
    firstTextReceivedMs?: number;
  }>;
  error?: unknown;
}>;

export type SessionOptions = {
  /** Server-side wallet pin. Distinct from the initial wallet_pick default. */
  agentWalletId?: string;
  /** External address for unsigned transaction handoff. */
  sender?: string;
  signal?: AbortSignal;
  commits?: CommitCapabilities;
  sessionId?: string;
  /** Typed execution target. Omission is Auto. */
  target?: AgentTarget;
  model?: string | null;
  getUserState?: () => UserState | undefined;
  /** Explicit account funding lane for inference execution. */
  clientId?: string;
  logger?: { debug: (...args: unknown[]) => void };
  actions?: ActionCapabilities;
};

export type SessionRuntimeOptions = {
  commits?: CommitCapabilities;
  target?: AgentTarget;
  model?: string | null;
  clientId?: string;
  getUserState?: () => UserState | undefined;
  actions?: ActionCapabilities;
};

export type { Action, Event, EventPage, TurnState };
