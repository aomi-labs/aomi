import type { Display } from "../agent/types";

export type { Display, DisplayChip } from "../agent/types";

/** One prose part of a turn, in transcript order. */
export type TraceTextPart = { type: "text"; text: string };

/** One tool call of a turn, the shape Assistant UI's tool-call part also has. */
export type TraceToolPart = {
  type: "tool-call";
  toolCallId: string;
  /** Present on real calls invoked within an inline code block. */
  codeCallId?: string;
  /** The parent action, shown once on a group of real calls. */
  codeTopic?: string;
  toolName: string;
  args?: unknown;
  argsText?: string;
  result?: unknown;
  /** The host is still working on it: its last word was a progress update,
   * whose result is not the call's answer. */
  running?: boolean;
  /** How a person sees the step, as the host renders it. */
  display?: Display;
};

export type TracePart = TraceTextPart | TraceToolPart;

/** A delegated agent run, as far as grouping needs it. */
export type TraceRun = { agentId: string; callId: string };
