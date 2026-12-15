import type { ToolCallMessagePart } from "@assistant-ui/react";

import { asString, parseRecord } from "@aomi-labs/client/trace";
export {
  asRecord,
  asString,
  asFiniteNumber,
  parseRecord,
} from "@aomi-labs/client/trace";
export function parseToolResultRecord(part: ToolCallMessagePart) {
  if (part.isError) return null;
  const record = parseRecord(part.result);
  if (record?.is_error === true || asString(record?.error)?.trim()) return null;
  return record;
}
