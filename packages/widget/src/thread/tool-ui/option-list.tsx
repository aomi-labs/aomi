"use client";

import { cn } from "@/lib/cn";
import type { Action, UserInputOption } from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { type FC, useMemo, useState } from "react";
import {
  CaretRightIcon,
  CheckCircleIcon,
  CheckIcon,
  CircleNotchIcon,
  ListChecksIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import {
  asRecord,
  asString,
  parseToolArgsRecord,
  parseToolResultRecord,
  type ParseResult,
  type ToolUiRendererProps,
} from "./types";

const PLACEHOLDER_CALL_IDS = new Set(["ask_options", "elicit_input"]);

function normalizeAuthoritativeCallId(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || PLACEHOLDER_CALL_IDS.has(trimmed)) return undefined;
  return trimmed;
}

/**
 * Resolve the durable `call_id` for a `user_input` tool part.
 *
 * Always prioritizes `part.toolCallId` (the authoritative wire tool call id
 * copied onto `ActionRequest::UserInput.call_id` by `call_consumer`), ignoring
 * literal tool-name fallbacks like `"ask_options"` / `"elicit_input"` inside
 * the nested tool result JSON. Preserves a distinct non-placeholder nested
 * `source.call_id` as a secondary historical lookup key.
 */
export function resolveUserInputCallIds(
  part: ToolCallMessagePart,
  source: Record<string, unknown>,
): { callId: string; fallbackCallId?: string } {
  const wireId = normalizeAuthoritativeCallId(part.toolCallId);
  const nestedId = normalizeAuthoritativeCallId(asString(source.call_id));
  if (wireId) {
    return {
      callId: wireId,
      fallbackCallId: nestedId && nestedId !== wireId ? nestedId : undefined,
    };
  }
  if (nestedId) {
    return { callId: nestedId };
  }
  return { callId: "" };
}

export type OptionListData = {
  callId: string;
  fallbackCallId?: string;
  prompt: string;
  multiSelect: boolean;
  options: UserInputOption[];
};

export function parseAskOptions(
  part: ToolCallMessagePart,
): ParseResult<OptionListData> {
  if (part.isError) return { success: false };
  const source = parseToolResultRecord(part) ?? parseToolArgsRecord(part);
  if (!source) return { success: false };
  const prompt = asString(source.prompt)?.trim();
  const rawOptions = Array.isArray(source.options) ? source.options : null;
  if (!prompt || !rawOptions || rawOptions.length === 0) {
    return { success: false };
  }
  const options: UserInputOption[] = [];
  const seen = new Set<string>();
  for (const raw of rawOptions) {
    const rec = asRecord(raw);
    if (!rec) continue;
    const id = asString(rec.id)?.trim();
    const label = asString(rec.label)?.trim();
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    options.push({
      id,
      label,
      description: asString(rec.description)?.trim() || undefined,
      badge: asString(rec.badge)?.trim() || undefined,
    });
  }
  if (options.length === 0) return { success: false };

  const { callId, fallbackCallId } = resolveUserInputCallIds(part, source);

  return {
    success: true,
    data: {
      callId,
      fallbackCallId,
      prompt,
      multiSelect: source.multi_select === true,
      options,
    },
  };
}

function findUserInputActionById(
  callId: string,
  events: readonly { type: string }[],
  pendingActions: readonly Action[],
): Action | undefined {
  const id = normalizeAuthoritativeCallId(callId);
  if (!id) return undefined;

  const pending = pendingActions.find(
    (action) =>
      action.request.type === "user_input" && action.request.call_id === id,
  );
  if (pending) return pending;

  let latest: Action | undefined;
  for (const event of events) {
    if (event.type !== "action") continue;
    const action = event as Action;
    if (
      action.request.type === "user_input" &&
      action.request.call_id === id
    ) {
      if (!latest || action.revision >= latest.revision) latest = action;
    }
  }
  return latest;
}

/** Find the latest durable Action matching a `user_input` call id. */
export function findUserInputAction(
  callId: string,
  events: readonly { type: string }[],
  pendingActions: readonly Action[],
  fallbackCallId?: string,
): Action | undefined {
  return (
    findUserInputActionById(callId, events, pendingActions) ??
    (fallbackCallId
      ? findUserInputActionById(fallbackCallId, events, pendingActions)
      : undefined)
  );
}

function selectedIdsFromResult(value: unknown): string[] {
  const inner =
    asRecord(value) && "selected" in (value as Record<string, unknown>)
      ? (value as Record<string, unknown>).selected
      : value;
  if (typeof inner === "string") return [inner];
  if (Array.isArray(inner)) {
    return inner.filter((item): item is string => typeof item === "string");
  }
  return [];
}

export type OptionListCardProps = ToolUiRendererProps<OptionListData> & {
  /** Optional fallback callback when rendered outside `AomiRuntimeProvider`. */
  onSubmitFallback?: (value: { selected: string | string[] }) => Promise<void> | void;
  onCancelFallback?: () => Promise<void> | void;
};

export const OptionListCard: FC<OptionListCardProps> = ({
  data,
  onSubmitFallback,
  onCancelFallback,
}) => {
  const runtime = useOptionalAomiRuntime();
  const [selected, setSelected] = useState<string[]>([]);
  const [localReceipt, setLocalReceipt] = useState<
    | { kind: "completed"; ids: string[] }
    | { kind: "rejected"; reason: string }
    | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const action = useMemo(
    () =>
      runtime
        ? findUserInputAction(
            data.callId,
            runtime.events,
            runtime.pendingActions,
            data.fallbackCallId,
          )
        : undefined,
    [data.callId, data.fallbackCallId, runtime],
  );

  const livePendingAction =
    action && action.state === "pending" && runtime ? action : undefined;
  const canSubmit = Boolean(livePendingAction || onSubmitFallback);
  const canCancel = Boolean(livePendingAction || onCancelFallback);

  // Derive durable receipt state from the backend Action if present.
  const receipt = useMemo(() => {
    if (action && action.state !== "pending") {
      if (action.state === "completed" && action.result?.status === "user_input") {
        return {
          kind: "completed" as const,
          ids: selectedIdsFromResult(action.result.value),
        };
      }
      const reason =
        action.result?.status === "rejected"
          ? action.result.reason
          : action.state === "expired"
            ? "Prompt expired"
            : "Dismissed";
      return { kind: "rejected" as const, reason };
    }
    return localReceipt;
  }, [action, localReceipt]);

  const submitChoice = async (ids: string[]) => {
    if (busy || ids.length === 0 || !canSubmit) return;
    setBusy(true);
    setError(undefined);
    const payload = { selected: data.multiSelect ? ids : ids[0] };
    try {
      if (livePendingAction && runtime) {
        await runtime.respondToAction(livePendingAction.id, {
          status: "user_input",
          value: payload,
        });
        setLocalReceipt({ kind: "completed", ids });
      } else if (onSubmitFallback) {
        await onSubmitFallback(payload);
        setLocalReceipt({ kind: "completed", ids });
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Couldn't submit your selection. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (busy || !canCancel) return;
    setBusy(true);
    setError(undefined);
    try {
      if (livePendingAction && runtime) {
        await runtime.rejectAction(livePendingAction.id, "Cancelled by user");
        setLocalReceipt({ kind: "rejected", reason: "Cancelled" });
      } else if (onCancelFallback) {
        await onCancelFallback();
        setLocalReceipt({ kind: "rejected", reason: "Cancelled" });
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Couldn't cancel prompt.",
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleMulti = (id: string) => {
    if (busy || !canSubmit) return;
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  // Locked immutable receipt once resolved.
  if (receipt) {
    const labels =
      receipt.kind === "completed"
        ? receipt.ids.map(
            (id) => data.options.find((opt) => opt.id === id)?.label ?? id,
          )
        : [];
    return (
      <div
        data-tier="1b-hitl"
        data-tool-ui="ask_options"
        data-receipt-state={receipt.kind}
        className="aui-option-list-receipt my-2 flex items-center justify-between gap-3 rounded-card border border-aomi-border bg-aomi-raised/60 px-3.5 py-2.5"
      >
        <div className="flex min-w-0 items-center gap-2">
          {receipt.kind === "completed" ? (
            <CheckCircleIcon className="size-4 shrink-0 text-aomi-success" />
          ) : (
            <XCircleIcon className="size-4 shrink-0 text-aomi-muted" />
          )}
          <span className="truncate text-aomi-muted type-meta">
            {data.prompt}
          </span>
        </div>
        <span className="shrink-0 font-medium text-aomi-fg type-meta">
          {receipt.kind === "completed"
            ? labels.join(", ") || "Selected"
            : receipt.reason}
        </span>
      </div>
    );
  }

  return (
    <div
      data-tier="1b-hitl"
      data-tool-ui="ask_options"
      data-action-bound={canSubmit || canCancel ? "true" : "false"}
      className="aui-option-list my-2 overflow-hidden rounded-card border border-aomi-border bg-aomi-surface"
    >
      <div className="flex items-center gap-2 border-b border-aomi-border bg-aomi-raised px-3.5 py-2.5">
        <ListChecksIcon className="size-4 shrink-0 text-aomi-muted" />
        <p className="font-medium text-aomi-fg type-row">{data.prompt}</p>
      </div>

      <div className="flex flex-col gap-2 p-3">
        {data.options.map((option) => {
          const isPicked = selected.includes(option.id);
          return (
            <button
              key={option.id}
              type="button"
              disabled={busy || !canSubmit}
              aria-pressed={data.multiSelect ? isPicked : undefined}
              onClick={() => {
                if (busy || !canSubmit) return;
                if (data.multiSelect) {
                  toggleMulti(option.id);
                } else {
                  setSelected([option.id]);
                  void submitChoice([option.id]);
                }
              }}
              className={cn(
                "flex w-full items-center justify-between gap-3 rounded-control border px-3 py-2.5 text-left transition-colors disabled:opacity-60",
                isPicked
                  ? "border-aomi-fg bg-aomi-raised"
                  : "border-aomi-border bg-aomi-surface hover:border-aomi-fg/40 hover:bg-aomi-raised/60",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-aomi-fg type-row">
                    {option.label}
                  </span>
                  {option.badge ? (
                    <span className="rounded-full border border-aomi-border bg-aomi-raised px-2 py-0.5 text-[10px] font-medium text-aomi-muted">
                      {option.badge}
                    </span>
                  ) : null}
                </div>
                {option.description ? (
                  <p className="mt-0.5 text-aomi-muted type-meta">
                    {option.description}
                  </p>
                ) : null}
              </div>

              <span className="shrink-0 text-aomi-muted">
                {busy && isPicked ? (
                  <CircleNotchIcon className="size-4 animate-spin" />
                ) : data.multiSelect ? (
                  <span
                    className={cn(
                      "flex size-4 items-center justify-center rounded border",
                      isPicked
                        ? "border-aomi-fg bg-aomi-fg text-aomi-bg"
                        : "border-aomi-border",
                    )}
                  >
                    {isPicked ? <CheckIcon className="size-3" /> : null}
                  </span>
                ) : (
                  <CaretRightIcon className="size-4" />
                )}
              </span>
            </button>
          );
        })}

        {error ? (
          <p role="alert" className="text-aomi-danger type-meta">
            {error}
          </p>
        ) : null}

        <div className="mt-1 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={busy || !canCancel}
            onClick={() => void handleCancel()}
            className="text-aomi-muted type-meta transition-colors hover:text-aomi-fg disabled:opacity-50"
          >
            Dismiss
          </button>
          {data.multiSelect ? (
            <AomiButton
              size="sm"
              disabled={busy || !canSubmit || selected.length === 0}
              onClick={() => void submitChoice(selected)}
            >
              {busy ? "Submitting…" : `Continue (${selected.length})`}
            </AomiButton>
          ) : null}
        </div>
      </div>
    </div>
  );
};
