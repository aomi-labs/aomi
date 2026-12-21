import type { components } from "../generated/agent-v1/types";

type Schemas = components["schemas"];

export type MessageEvent = Schemas["MessageEvent"];
export type SpawnedThreadCompletedEvent = Schemas["EventMeta"] & {
  type: "spawned_thread_completed";
  child_thread_id: string;
  origin_thread_id: string;
  cron_job_id: string;
  agent: string;
  final_text: string | null;
  completed: boolean;
};
export type Event = Schemas["ConcreteEvent"] | SpawnedThreadCompletedEvent;
export type EventPage = Omit<Schemas["EventPage"], "events"> & {
  events: Event[];
};
export type CommitAdmittedEvent = Schemas["CommitAdmittedEvent"];
export type TurnStateChangedEvent = Schemas["TurnStateChangedEvent"];
export type ToolUpdateEvent = Schemas["ToolUpdateEvent"];
export type ToolCompleteEvent = Schemas["ToolCompleteEvent"];
/** How a person sees a tool step or a commit card, as the host renders it. */
export type Display = Schemas["Display"];
export type DisplayChip = Schemas["DisplayChip"];
export type TaskStartedEvent = Schemas["TaskStartedEvent"];
export type TaskPhaseEvent = Schemas["TaskPhaseEvent"];
export type TaskActivityEvent = Schemas["TaskActivityEvent"];
export type TaskCompletedEvent = Schemas["TaskCompletedEvent"];
export type TitleEvent = Schemas["TitleEvent"];
export type ContextCompactingEvent = Schemas["ContextCompactingEvent"];
export type ContextCompactedEvent = Schemas["ContextCompactedEvent"];
export type ToolOutputTrimmedEvent = Schemas["ToolOutputTrimmedEvent"];
export type ErrorEvent = Schemas["ErrorEvent"];
export type SessionAction = Schemas["Action"];
/** The original wallet-only event exposed by AgentRun and actions.all(). */
export type Action = SessionAction & { request: WalletActionRequest };
export type UserInputAction = SessionAction & {
  request: UserInputActionRequest;
};
export type ActionRequest = Schemas["ActionRequest"];
export type WalletActionRequest = Exclude<
  ActionRequest,
  { type: "user_input" }
>;
export type UserInputActionRequest = Extract<
  ActionRequest,
  { type: "user_input" }
>;
export type UserInputRequest = Schemas["UserInputRequest"];
export type UserInputOption = Schemas["UserInputOption"];
export type UserInputField = Schemas["UserInputField"];
export type ActionResult = Schemas["ActionResult"];
export type UserState = Schemas["UserState"];
export type StartTurnIntent = Schemas["StartTurnIntent"];
/** The agent a session runs as, `publisher/name`; none is `aomi/main`. */
export type AgentTarget = { agent?: string };
export type InterruptIntent = Schemas["InterruptIntent"];
export type RespondToActionIntent = Schemas["RespondToActionIntent"];
export type Session = Schemas["Session"];
export type SessionPage = Schemas["SessionPage"];
export type ErrorBody = Schemas["ErrorEnvelope"];
export type TurnState = TurnStateChangedEvent["state"];
