import type { ToolCallMessagePart } from "@assistant-ui/react";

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

export function parseRecord(value: unknown) {
  if (typeof value !== "string") return asRecord(value);
  if (!value.trimStart().startsWith("{")) return null;
  try {
    return asRecord(JSON.parse(value));
  } catch {
    return null;
  }
}

export function parseToolResultRecord(part: ToolCallMessagePart) {
  if (part.isError) return null;
  const record = parseRecord(part.result);
  if (record?.is_error === true || asString(record?.error)?.trim()) return null;
  return record;
}
