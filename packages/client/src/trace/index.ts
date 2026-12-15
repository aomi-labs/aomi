// @aomi-labs/client/trace: a turn's events as trace rows, without React.
// Each tool step carries the host's `display`; renderers draw it as given.

export {
  buildTraceItems,
  isFailedResult,
  isFinished,
  mergeTracePart,
  traceFromEvents,
  tracePart,
  type TraceItem,
} from "./items";
export {
  CONTEXT_STEP_TOOL,
  contextDisplay,
  contextStepDetail,
  type ContextStep,
} from "./context";
export { bridgeStatus } from "./bridge";
export { chipText, stepOutcome, type StepOutcome } from "./display";
export { readOutputDetail } from "./read-output";
export type {
  Display,
  DisplayChip,
  TracePart,
  TraceRun,
  TraceTextPart,
  TraceToolPart,
} from "./types";
