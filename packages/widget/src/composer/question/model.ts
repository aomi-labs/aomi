import type { Event, UserInputAction } from "@aomi-labs/client";
import { tokenChainLabel } from "../capability-composer/tokens";
import { questionReceipt } from "@aomi-labs/client/viem";
export {
  fieldsFor,
  initialAnswer,
  amountDraft,
  answerFor,
  splitShares,
  type Field,
  type Quantity,
  type Answer,
} from "@aomi-labs/client/viem";
import type { DisplayToolPart } from "@/thread/trace-burst";
import { parseToolResultRecord } from "@/thread/tool-ui/types";

// Retain the answer in its original trace slot. Never replay a form from tool arguments.
export function questionStep(
  part: DisplayToolPart,
  turnId: string | undefined,
  events: readonly Event[],
): DisplayToolPart | null {
  const id = part.toolCallId?.startsWith("inline:")
    ? parseToolResultRecord(part)?.call_id
    : part.toolCallId;
  if (typeof id !== "string" || !id || id === part.toolName)
    return part.isError ? part : null;
  const action = events.findLast(
    (event): event is UserInputAction =>
      event.type === "action" &&
      event.turn_id === turnId &&
      event.request.type === "user_input" &&
      event.request.call_id === id,
  );
  if (!action) return part.isError ? part : null;
  if (action.state === "pending") return null;
  return { ...part, display: questionReceipt(action, tokenChainLabel) };
}
