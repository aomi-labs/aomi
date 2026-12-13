import type { FC } from "react";
import type { ToolCallMessagePart } from "@assistant-ui/react";

export type ToolUiTier =
  | "1b-read"
  | "1b-hitl"
  | "2-json-render"
  | "3-artifact";

export type ParseResult<T> =
  | { success: true; data: T }
  | { success: false };

export type ToolUiRendererProps<T> = {
  part: ToolCallMessagePart;
  data: T;
};

export type ToolUiEntry<T = unknown> = {
  tier: ToolUiTier;
  parse: (part: ToolCallMessagePart) => ParseResult<T>;
  Component: FC<ToolUiRendererProps<T>>;
};

export type PromotedToolPart = {
  key: string;
  tier: ToolUiTier;
  part: ToolCallMessagePart;
  data: unknown;
  Component: FC<ToolUiRendererProps<unknown>>;
};

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/**
 * Extract an object payload from a completed tool result (handling both object
 * and JSON-string representations). Returns null when the tool is still running
 * or ended in an error payload.
 */
export function parseToolResultRecord(
  part: ToolCallMessagePart,
): Record<string, unknown> | null {
  if (part.isError) return null;
  const raw = part.result;
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("{")) return null;
    try {
      const parsed = JSON.parse(trimmed);
      const record = asRecord(parsed);
      if (!record || isErrorRecord(record)) return null;
      return record;
    } catch {
      return null;
    }
  }
  const record = asRecord(raw);
  if (!record || isErrorRecord(record)) return null;
  return record;
}

export function parseToolArgsRecord(
  part: ToolCallMessagePart,
): Record<string, unknown> | null {
  const args = asRecord(part.args);
  if (args) return args;
  if (typeof part.argsText === "string" && part.argsText.trim().startsWith("{")) {
    try {
      return asRecord(JSON.parse(part.argsText));
    } catch {
      return null;
    }
  }
  return null;
}

function isErrorRecord(record: Record<string, unknown>): boolean {
  return (
    record.is_error === true ||
    (typeof record.error === "string" && record.error.trim().length > 0)
  );
}
