"use client";

import { cn } from "@/lib/cn";
import type { UserInputField, UserInputOption } from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { type FC, type FormEvent, useMemo, useState } from "react";
import {
  CheckCircleIcon,
  SlidersHorizontalIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { findUserInputAction, resolveUserInputCallIds } from "./option-list";
import {
  asRecord,
  asString,
  parseToolArgsRecord,
  parseToolResultRecord,
  type ParseResult,
  type ToolUiRendererProps,
} from "./types";

const FIELD_TYPES = new Set([
  "text",
  "number",
  "select",
  "radio",
  "boolean",
]);

export type ElicitationFormData = {
  callId: string;
  fallbackCallId?: string;
  title: string;
  description?: string;
  fields: UserInputField[];
  submitLabel: string;
};

export function parseElicitInput(
  part: ToolCallMessagePart,
): ParseResult<ElicitationFormData> {
  if (part.isError) return { success: false };
  const source = parseToolResultRecord(part) ?? parseToolArgsRecord(part);
  if (!source) return { success: false };
  const title = asString(source.title)?.trim();
  const rawFields = Array.isArray(source.fields) ? source.fields : null;
  if (!title || !rawFields || rawFields.length === 0) {
    return { success: false };
  }
  const fields: UserInputField[] = [];
  const seen = new Set<string>();
  for (const raw of rawFields) {
    const rec = asRecord(raw);
    if (!rec) continue;
    const name = asString(rec.name)?.trim();
    const label = asString(rec.label)?.trim();
    const fieldType = asString(rec.field_type)?.trim();
    if (!name || !label || !fieldType || !FIELD_TYPES.has(fieldType)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    const options: UserInputOption[] = [];
    if (Array.isArray(rec.options)) {
      for (const optRaw of rec.options) {
        const optRec = asRecord(optRaw);
        const id = asString(optRec?.id)?.trim();
        const optLabel = asString(optRec?.label)?.trim();
        if (id && optLabel) {
          options.push({
            id,
            label: optLabel,
            description: asString(optRec?.description)?.trim() || undefined,
          });
        }
      }
    }
    if ((fieldType === "select" || fieldType === "radio") && options.length === 0) {
      continue;
    }
    fields.push({
      name,
      label,
      field_type: fieldType as UserInputField["field_type"],
      required: rec.required === true,
      description: asString(rec.description)?.trim() || undefined,
      placeholder: asString(rec.placeholder)?.trim() || undefined,
      default_value: rec.default_value,
      options: options.length > 0 ? options : undefined,
    });
  }
  if (fields.length === 0) return { success: false };

  const { callId, fallbackCallId } = resolveUserInputCallIds(part, source);

  return {
    success: true,
    data: {
      callId,
      fallbackCallId,
      title,
      description: asString(source.description)?.trim() || undefined,
      fields,
      submitLabel: asString(source.submit_label)?.trim() || "Continue",
    },
  };
}

function initialFormValues(
  fields: readonly UserInputField[],
): Record<string, string | boolean> {
  const init: Record<string, string | boolean> = {};
  for (const field of fields) {
    if (field.field_type === "boolean") {
      init[field.name] = field.default_value === true;
    } else if (field.default_value !== undefined && field.default_value !== null) {
      init[field.name] = String(field.default_value);
    } else if (
      (field.field_type === "radio" || field.field_type === "select") &&
      field.options?.[0]
    ) {
      init[field.name] = field.options[0].id;
    } else {
      init[field.name] = "";
    }
  }
  return init;
}

function formatReceiptValue(
  field: UserInputField,
  value: unknown,
): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const str = String(value);
  const opt = field.options?.find((o) => o.id === str);
  return opt ? opt.label : str;
}

export type ElicitationFormCardProps = ToolUiRendererProps<ElicitationFormData> & {
  onSubmitFallback?: (values: Record<string, unknown>) => Promise<void> | void;
  onCancelFallback?: () => Promise<void> | void;
};

export const ElicitationFormCard: FC<ElicitationFormCardProps> = ({
  data,
  onSubmitFallback,
  onCancelFallback,
}) => {
  const runtime = useOptionalAomiRuntime();
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    initialFormValues(data.fields),
  );
  const [localReceipt, setLocalReceipt] = useState<
    | { kind: "completed"; values: Record<string, unknown> }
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
  const controlsDisabled = busy || !canSubmit;

  const receipt = useMemo(() => {
    if (action && action.state !== "pending") {
      if (action.state === "completed" && action.result?.status === "user_input") {
        return {
          kind: "completed" as const,
          values: asRecord(action.result.value) ?? {},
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

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !canSubmit) return;
    setError(undefined);

    const payload: Record<string, unknown> = {};
    for (const field of data.fields) {
      const raw = values[field.name];
      if (field.field_type === "boolean") {
        payload[field.name] = Boolean(raw);
        continue;
      }
      const text = typeof raw === "string" ? raw.trim() : "";
      if (field.required && !text) {
        setError(`${field.label} is required.`);
        return;
      }
      if (!text) continue;
      if (field.field_type === "number") {
        const parsed = Number(text);
        if (!Number.isFinite(parsed)) {
          setError(`${field.label} must be a valid number.`);
          return;
        }
        payload[field.name] = parsed;
      } else {
        payload[field.name] = text;
      }
    }

    setBusy(true);
    try {
      if (livePendingAction && runtime) {
        await runtime.respondToAction(livePendingAction.id, {
          status: "user_input",
          value: payload,
        });
        setLocalReceipt({ kind: "completed", values: payload });
      } else if (onSubmitFallback) {
        await onSubmitFallback(payload);
        setLocalReceipt({ kind: "completed", values: payload });
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Couldn't submit form. Try again.",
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
        caught instanceof Error ? caught.message : "Couldn't cancel form.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (receipt) {
    return (
      <div
        data-tier="1b-hitl"
        data-tool-ui="elicit_input"
        data-receipt-state={receipt.kind}
        className="aui-elicitation-receipt my-2 rounded-card border border-aomi-border bg-aomi-raised/60 px-3.5 py-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {receipt.kind === "completed" ? (
              <CheckCircleIcon className="size-4 shrink-0 text-aomi-success" />
            ) : (
              <XCircleIcon className="size-4 shrink-0 text-aomi-muted" />
            )}
            <span className="font-medium text-aomi-fg type-meta">
              {data.title}
            </span>
          </div>
          {receipt.kind === "rejected" ? (
            <span className="text-aomi-muted type-meta">{receipt.reason}</span>
          ) : null}
        </div>
        {receipt.kind === "completed" ? (
          <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {data.fields.map((field) => (
              <div key={field.name} className="flex items-center gap-1.5 type-meta">
                <dt className="text-aomi-muted">{field.label}:</dt>
                <dd className="font-medium text-aomi-fg">
                  {formatReceiptValue(field, receipt.values[field.name])}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      data-tier="1b-hitl"
      data-tool-ui="elicit_input"
      data-action-bound={canSubmit || canCancel ? "true" : "false"}
      className="aui-elicitation-form my-2 overflow-hidden rounded-card border border-aomi-border bg-aomi-surface"
    >
      <div className="border-b border-aomi-border bg-aomi-raised px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontalIcon className="size-4 shrink-0 text-aomi-muted" />
          <p className="font-medium text-aomi-fg type-row">{data.title}</p>
        </div>
        {data.description ? (
          <p className="mt-0.5 text-aomi-muted type-meta">{data.description}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 p-3.5">
        {data.fields.map((field) => {
          const id = `elicit-${data.callId}-${field.name}`;
          const current = values[field.name];
          return (
            <div key={field.name} className="flex flex-col gap-1">
              {field.field_type !== "boolean" ? (
                <label
                  htmlFor={id}
                  className="font-medium text-aomi-fg type-meta"
                >
                  {field.label}
                  {field.required ? (
                    <span className="ml-0.5 text-aomi-danger">*</span>
                  ) : null}
                </label>
              ) : null}

              {field.field_type === "radio" && field.options ? (
                <div
                  role="radiogroup"
                  aria-label={field.label}
                  className="flex flex-wrap gap-2"
                >
                  {field.options.map((opt) => {
                    const checked = current === opt.id;
                    return (
                      <label
                        key={opt.id}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-control border px-2.5 py-1.5 type-meta transition-colors",
                          checked
                            ? "border-aomi-fg bg-aomi-raised font-medium text-aomi-fg"
                            : "border-aomi-border bg-aomi-surface text-aomi-muted hover:text-aomi-fg",
                        )}
                      >
                        <input
                          type="radio"
                          name={id}
                          value={opt.id}
                          checked={checked}
                          disabled={controlsDisabled}
                          onChange={() =>
                            setValues((prev) => ({
                              ...prev,
                              [field.name]: opt.id,
                            }))
                          }
                          className="accent-current"
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              ) : field.field_type === "select" && field.options ? (
                <select
                  id={id}
                  value={typeof current === "string" ? current : ""}
                  disabled={controlsDisabled}
                  onChange={(event) =>
                    setValues((prev) => ({
                      ...prev,
                      [field.name]: event.target.value,
                    }))
                  }
                  className="rounded-control border border-aomi-border bg-aomi-surface px-2.5 py-1.5 text-aomi-fg type-meta outline-none focus:border-aomi-fg"
                >
                  {field.options.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : field.field_type === "boolean" ? (
                <label className="inline-flex cursor-pointer items-center gap-2 text-aomi-fg type-meta">
                  <input
                    id={id}
                    type="checkbox"
                    checked={Boolean(current)}
                    disabled={controlsDisabled}
                    onChange={(event) =>
                      setValues((prev) => ({
                        ...prev,
                        [field.name]: event.target.checked,
                      }))
                    }
                    className="size-4 accent-current"
                  />
                  <span className="font-medium">{field.label}</span>
                </label>
              ) : (
                <input
                  id={id}
                  type={field.field_type === "number" ? "number" : "text"}
                  step={field.field_type === "number" ? "any" : undefined}
                  value={typeof current === "string" ? current : ""}
                  placeholder={field.placeholder}
                  disabled={controlsDisabled}
                  onChange={(event) =>
                    setValues((prev) => ({
                      ...prev,
                      [field.name]: event.target.value,
                    }))
                  }
                  className="rounded-control border border-aomi-border bg-aomi-surface px-2.5 py-1.5 text-aomi-fg placeholder:text-aomi-muted type-meta outline-none focus:border-aomi-fg"
                />
              )}

              {field.description ? (
                <span className="text-aomi-muted text-[11px]">
                  {field.description}
                </span>
              ) : null}
            </div>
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
            Cancel
          </button>
          <AomiButton type="submit" size="sm" disabled={controlsDisabled}>
            {busy ? "Submitting…" : data.submitLabel}
          </AomiButton>
        </div>
      </div>
    </form>
  );
};
