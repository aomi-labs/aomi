"use client";

import { cn } from "@/lib/cn";
import type { UserInputField } from "@aomi-labs/client";
import {
  parseOptions,
  userInputIds,
  useUserInput,
  type CallIds,
  type InputProps,
} from "./use-user-input";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { type FC, type FormEvent, useState } from "react";
import {
  CheckCircleIcon,
  SlidersHorizontalIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import {
  asRecord,
  asString,
  parseToolPayload,
  type ParseResult,
} from "./types";

const FIELD_TYPES = new Set([
  "text",
  "number",
  "select",
  "multi_select",
  "radio",
  "boolean",
]);

export type ElicitationFormData = CallIds & {
  title: string;
  description?: string;
  fields: UserInputField[];
  submitLabel: string;
};

export function parseElicitInput(
  part: ToolCallMessagePart,
): ParseResult<ElicitationFormData> {
  const source = parseToolPayload(part);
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
    const options = parseOptions(rec.options);
    if (
      (fieldType === "select" ||
        fieldType === "radio" ||
        fieldType === "multi_select") &&
      options.length === 0
    ) {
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
      min: typeof rec.min === "number" ? rec.min : undefined,
      max: typeof rec.max === "number" ? rec.max : undefined,
      options: options.length > 0 ? options : undefined,
    });
  }
  if (fields.length === 0) return { success: false };

  return {
    success: true,
    data: {
      ...userInputIds(part.toolCallId, source.call_id),
      title,
      description: asString(source.description)?.trim() || undefined,
      fields,
      submitLabel: asString(source.submit_label)?.trim() || "Continue",
    },
  };
}

function initialFormValues(
  fields: readonly UserInputField[],
): Record<string, string | boolean | string[]> {
  const init: Record<string, string | boolean | string[]> = Object.create(null);
  for (const field of fields) {
    if (field.field_type === "multi_select") {
      init[field.name] = [];
    } else if (field.field_type === "boolean") {
      init[field.name] = field.default_value === true;
    } else if (
      field.default_value !== undefined &&
      field.default_value !== null
    ) {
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

function formatReceiptValue(field: UserInputField, value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value))
    return value.map((id) => formatReceiptValue(field, id)).join(", ");
  const str = String(value);
  const opt = field.options?.find((o) => o.id === str);
  return opt ? opt.label : str;
}

export type ElicitationFormCardProps = InputProps<
  ElicitationFormData,
  Record<string, unknown>
>;

export const ElicitationFormCard: FC<ElicitationFormCardProps> = (props) => {
  const { data } = props;
  const { busy, error, setError, canSubmit, canCancel, receipt, respond } =
    useUserInput(props);
  const [values, setValues] = useState(() => initialFormValues(data.fields));
  const controlsDisabled = busy || !canSubmit;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (controlsDisabled) return;

    const payload: Record<string, unknown> = Object.create(null);
    for (const field of data.fields) {
      const raw = values[field.name];
      if (Array.isArray(raw)) {
        if (raw.length) payload[field.name] = raw;
        else if (field.required) {
          setError(`${field.label} is required.`);
          return;
        }
        continue;
      }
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

    void respond(payload);
  };

  if (receipt) {
    const result =
      receipt.kind === "completed" ? asRecord(receipt.value) : null;
    return (
      <div
        data-tier="1b-hitl"
        data-tool-ui="elicit_input"
        data-receipt-state={receipt.kind}
        className="aui-elicitation-receipt rounded-card border-aomi-border bg-aomi-raised my-2 border px-3.5 py-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {receipt.kind === "completed" ? (
              <CheckCircleIcon className="text-aomi-success size-4 shrink-0" />
            ) : (
              <XCircleIcon className="text-aomi-muted size-4 shrink-0" />
            )}
            <span className="text-aomi-fg type-meta font-medium">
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
              <div
                key={field.name}
                className="type-meta flex items-center gap-1.5"
              >
                <dt className="text-aomi-muted">{field.label}:</dt>
                <dd className="text-aomi-fg font-medium">
                  {formatReceiptValue(field, result?.[field.name])}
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
      onSubmit={handleSubmit}
      data-tier="1b-hitl"
      data-tool-ui="elicit_input"
      data-action-bound={canSubmit || canCancel ? "true" : "false"}
      className="aui-elicitation-form rounded-card border-aomi-border bg-aomi-surface my-2 overflow-hidden border"
    >
      <div className="border-aomi-border bg-aomi-raised border-b px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontalIcon className="text-aomi-muted size-4 shrink-0" />
          <p className="text-aomi-fg type-row font-medium">{data.title}</p>
        </div>
        {data.description ? (
          <p className="text-aomi-muted type-meta mt-0.5">{data.description}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 p-3.5">
        {data.fields.map((field) => {
          const id = `elicit-${data.callId}-${field.name}`;
          const current = values[field.name];
          const bounded =
            data.fields.length === 1 &&
            field.field_type === "number" &&
            field.min != null &&
            field.max != null;
          const update = (value: string | boolean | string[]) =>
            setValues((prev) => ({ ...prev, [field.name]: value }));
          return (
            <div key={field.name} className="flex flex-col gap-1">
              {field.field_type !== "boolean" ? (
                <label
                  htmlFor={id}
                  className="text-aomi-fg type-meta font-medium"
                >
                  {field.label}
                  {field.required ? (
                    <span className="text-aomi-danger ml-0.5">*</span>
                  ) : null}
                </label>
              ) : null}

              {field.field_type === "multi_select" && Array.isArray(current) ? (
                <div
                  role="group"
                  aria-label={field.label}
                  className="flex flex-wrap gap-2"
                >
                  {field.options?.map((opt) => (
                    <label
                      key={opt.id}
                      className="type-meta flex items-center gap-1"
                    >
                      <input
                        type="checkbox"
                        checked={current.includes(opt.id)}
                        disabled={controlsDisabled}
                        onChange={(event) =>
                          update(
                            event.target.checked
                              ? [...current, opt.id]
                              : current.filter((id) => id !== opt.id),
                          )
                        }
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              ) : field.field_type === "radio" && field.options ? (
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
                          "rounded-control type-meta inline-flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 transition-colors",
                          checked
                            ? "border-aomi-fg bg-aomi-raised text-aomi-fg font-medium"
                            : "border-aomi-border bg-aomi-surface text-aomi-muted hover:text-aomi-fg",
                        )}
                      >
                        <input
                          type="radio"
                          name={id}
                          value={opt.id}
                          checked={checked}
                          disabled={controlsDisabled}
                          onChange={() => update(opt.id)}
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
                  onChange={(event) => update(event.target.value)}
                  className="rounded-control border-aomi-border bg-aomi-surface text-aomi-fg type-meta focus:border-aomi-fg border px-2.5 py-1.5 outline-none"
                >
                  {field.options.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : field.field_type === "boolean" ? (
                <label className="text-aomi-fg type-meta inline-flex cursor-pointer items-center gap-2">
                  <input
                    id={id}
                    type="checkbox"
                    checked={Boolean(current)}
                    disabled={controlsDisabled}
                    onChange={(event) => update(event.target.checked)}
                    className="size-4 accent-current"
                  />
                  <span className="font-medium">{field.label}</span>
                </label>
              ) : (
                <input
                  id={id}
                  type={field.field_type === "number" ? "number" : "text"}
                  min={field.min}
                  max={field.max}
                  step={field.field_type === "number" ? "any" : undefined}
                  value={typeof current === "string" ? current : ""}
                  placeholder={field.placeholder}
                  disabled={controlsDisabled}
                  onChange={(event) => update(event.target.value)}
                  className="rounded-control border-aomi-border bg-aomi-surface text-aomi-fg placeholder:text-aomi-muted type-meta focus:border-aomi-fg border px-2.5 py-1.5 outline-none"
                />
              )}

              {bounded && (
                <input
                  type="range"
                  aria-label={field.label}
                  min={field.min}
                  max={field.max}
                  step="any"
                  value={
                    typeof current === "string" && current ? current : field.min
                  }
                  disabled={controlsDisabled}
                  onChange={(event) => update(event.target.value)}
                />
              )}
              {field.description ? (
                <span className="text-aomi-muted type-label">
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
            onClick={() => void respond()}
            className="text-aomi-muted type-meta hover:text-aomi-fg transition-colors disabled:opacity-50"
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
