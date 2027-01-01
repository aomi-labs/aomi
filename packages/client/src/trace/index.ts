// @aomi-labs/client/trace: a turn's events as trace rows, without React.
// Each tool step carries the host's `display`; renderers draw it as given.

export {
  buildTraceItems,
  isFailedResult,
  isFailedStep,
  scriptDisplay,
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
export {
  namedDisplay,
  stepOutcome,
  unopenedWallet,
  type StepOutcome,
} from "./display";
export { readOutputDetail } from "./read-output";
export type {
  Display,
  DisplayChip,
  TracePart,
  TraceRun,
  TraceTextPart,
  TraceToolPart,
} from "./types";
export {
  parseFlow,
  type Flow,
  type FlowDirection,
  type FlowLabel,
  type FlowNode,
  type FlowEdge,
  type FlowFailure,
  type FlowParse,
} from "./flow";
export {
  readFlow,
  type QuoteStop,
  type FlowQuote,
  type ReadFlow,
  type QuoteRoute,
  type Resolve as FlowResolve,
} from "./quote";
export {
  isChartLanguage,
  parseChart,
  shiftDecimal,
  type Chart,
  type BarChart,
  type LineChart,
  type CandleChart,
  type PieChart,
  type SeriesPoint,
  type Candle,
  type Metric,
  type Row as ChartRow,
  type Resolve as ChartResolve,
} from "./chart";
export { plainReplyLabels, type ReplyFacts } from "./labels";
export { closeFrame, replyFrame } from "./frame";
export { traceSegments, isSignatureStep, type TraceSegment } from "./segments";
export {
  parseTokenSearch,
  NATIVE,
  type TokenResult,
  type TokenDeployment,
} from "./tokens";
export { replyPrompts } from "./prompts";
export { hasWorked, leadOf, settleFailures } from "./failures";
export * from "./rows";
export * from "./amount";
export * from "./task-runs";
export { activeWorkDurationMs, phaseTimeMs } from "./duration";
export * from "./portfolio";
