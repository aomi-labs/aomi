"use client";

import type {
  SessionAction as Action,
  UserInputOption,
} from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { useMemo, useState } from "react";
import { asRecord, asString, type ToolUiRendererProps } from "./types";

export function parseOptions(raw: unknown): UserInputOption[] {
  if (!Array.isArray(raw)) return [];
  const options: UserInputOption[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const option = asRecord(item);
    const id = asString(option?.id)?.trim();
    const label = asString(option?.label)?.trim();
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    options.push({
      id,
      label,
      description: asString(option?.description)?.trim() || undefined,
      badge: asString(option?.badge)?.trim() || undefined,
    });
  }
  return options;
}

export type CallIds = { callId: string; fallbackCallId?: string };

// Older results can contain either the original ID or a tool name placeholder.
export function userInputIds(wire: string, nested: unknown): CallIds {
  const ids = [wire, asString(nested)]
    .map((id) => id?.trim())
    .filter(
      (id) =>
        id &&
        id !== "ask_user" &&
        id !== "ask_options" &&
        id !== "elicit_input",
    );
  return {
    callId: ids[0] ?? "",
    fallbackCallId: ids[1] !== ids[0] ? ids[1] : undefined,
  };
}

export type InputProps<Data, Value> = ToolUiRendererProps<Data> & {
  onSubmitFallback?: (value: Value) => Promise<void> | void;
  onCancelFallback?: () => Promise<void> | void;
};

type Receipt =
  | { kind: "completed"; value: unknown }
  | { kind: "rejected"; reason: string };

export function useUserInput<Value extends Record<string, unknown>>({
  data: { callId, fallbackCallId },
  onSubmitFallback,
  onCancelFallback,
}: InputProps<CallIds, Value>) {
  const runtime = useOptionalAomiRuntime();
  const events = runtime?.events;
  const pending = runtime?.pendingActions;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [localReceipt, setLocalReceipt] = useState<Receipt>();

  const action = useMemo(() => {
    for (const id of [callId, fallbackCallId]) {
      if (!id) continue;
      const matches = (action: Action) =>
        action.request.type === "user_input" && action.request.call_id === id;
      let latest = pending?.find(matches);
      for (const event of events ?? []) {
        if (
          event.type === "action" &&
          matches(event) &&
          (!latest || event.revision >= latest.revision)
        ) {
          latest = event;
        }
      }
      if (latest) return latest;
    }
  }, [callId, fallbackCallId, events, pending]);

  let receipt = localReceipt;
  if (action && action.state !== "pending") {
    const { result, state } = action;
    receipt =
      state === "completed" && result?.status === "user_input"
        ? { kind: "completed", value: result.value }
        : {
            kind: "rejected",
            reason:
              result?.status === "rejected"
                ? result.reason
                : state === "expired"
                  ? "Prompt expired"
                  : "Dismissed",
          };
  }

  const live = action?.state === "pending" ? action : undefined;
  const canSubmit = Boolean(live || onSubmitFallback);
  const canCancel = Boolean(live || onCancelFallback);

  async function respond(value?: Value) {
    if (busy || receipt || !(value ? canSubmit : canCancel)) return;
    setBusy(true);
    setError(undefined);
    try {
      if (value) {
        if (live && runtime)
          await runtime.respondToAction(live.id, {
            status: "user_input",
            value,
          });
        else if (onSubmitFallback) await onSubmitFallback(value);
        else return;
        setLocalReceipt({ kind: "completed", value });
      } else {
        if (live && runtime)
          await runtime.rejectAction(live.id, "Cancelled by user");
        else if (onCancelFallback) await onCancelFallback();
        else return;
        setLocalReceipt({ kind: "rejected", reason: "Cancelled" });
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Couldn't send your response. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, setError, canSubmit, canCancel, receipt, respond };
}
