"use client";

import type { UserInputAction, UserInputField } from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { useState, type FormEvent } from "react";
import { AomiButton } from "@/ui/aomi/button";
import { Input } from "@/ui/input";
import { asRecord, parseToolResultRecord } from "./types";

function receiptValue(field: UserInputField, value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value))
    return value.map((id) => receiptValue(field, id)).join(", ");
  return (
    field.options?.find((option) => option.id === value)?.label ?? String(value)
  );
}

export function UserInputCard({
  part,
  turnId,
}: {
  part: ToolCallMessagePart;
  turnId?: string;
}) {
  const runtime = useOptionalAomiRuntime();
  const [error, setError] = useState<string>();
  // Older inline results without a wire ID get an SDK-generated inline:* key.
  const callId =
    !part.toolCallId || part.toolCallId.startsWith("inline:")
      ? parseToolResultRecord(part)?.call_id
      : part.toolCallId;
  if (
    !runtime ||
    typeof callId !== "string" ||
    !callId ||
    ["ask_user", "ask_options", "elicit_input"].includes(callId)
  )
    return null;
  // Session already replaces each action with its latest revision.
  const action = runtime.events.find(
    (event): event is UserInputAction =>
      event.type === "action" &&
      (!turnId || event.turn_id === turnId) &&
      event.request.type === "user_input" &&
      event.request.call_id === callId,
  );
  if (!action) return null;
  const { request, result } = action;
  // Legacy choices used the fixed response key "selected".
  const title = request.kind === "form" ? request.title : request.prompt;
  const fields: UserInputField[] =
    request.kind === "form"
      ? request.fields
      : [
          {
            name: "selected",
            label: request.prompt,
            field_type: request.multi_select ? "multi_select" : "select",
            options: request.options,
            required: true,
          },
        ];
  if (action.state !== "pending") {
    const value = result?.status === "user_input" ? result.value : undefined;
    const values = asRecord(value);
    return (
      <div
        data-receipt-state={action.state}
        className="rounded-card border-aomi-border bg-aomi-raised type-meta my-2 border px-3.5 py-2.5"
      >
        <p className="text-aomi-fg font-medium">{title}</p>
        {result?.status === "user_input" ? (
          <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {fields.map((field) => (
              <div key={field.name} className="flex items-center gap-1.5">
                {field.label !== title && (
                  <dt className="text-aomi-muted">{field.label}:</dt>
                )}
                <dd>
                  {receiptValue(field, values ? values[field.name] : value)}
                </dd>
              </div>
            ))}
          </dl>
        ) : result?.status === "rejected" ? (
          result.reason
        ) : action.state === "expired" ? (
          "Prompt expired"
        ) : (
          "Dismissed"
        )}
      </div>
    );
  }
  const busy = runtime.actionAttempts.get(action.id)?.state === "responding";
  const direct = fields.length === 1 && fields[0].field_type === "select";

  const send = async (value?: Record<string, unknown>) => {
    if (busy) return;
    setError(undefined);
    try {
      if (value)
        await runtime.respondToAction(action.id, {
          status: "user_input",
          value,
        });
      else await runtime.rejectAction(action.id, "Cancelled by user");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Couldn't send your response. Try again.",
      );
    }
  };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (direct || busy) return;
    const data = new FormData(event.currentTarget);
    const value: Record<string, unknown> = Object.create(null);
    for (const { name, label, field_type, required } of fields) {
      const raw = String(data.get(name) ?? "");
      const text = field_type === "text" ? raw.trim() : raw;
      if (field_type === "boolean") value[name] = data.has(name);
      else if (!text) {
        if (required) return setError(`${label} is required.`);
      } else if (field_type === "multi_select") value[name] = data.getAll(name);
      else if (field_type === "number") value[name] = Number(text);
      else value[name] = text;
    }
    void send(value);
  }

  return (
    <form
      key={action.id}
      onSubmit={submit}
      data-tool-ui="ask_user"
      className="rounded-card border-aomi-border bg-aomi-surface my-2 overflow-hidden border"
    >
      <div className="border-aomi-border bg-aomi-raised border-b px-3.5 py-2.5">
        <p className="text-aomi-fg type-row font-medium">{title}</p>
        {request.kind === "form" && request.description && (
          <p className="text-aomi-muted type-meta mt-0.5">
            {request.description}
          </p>
        )}
      </div>
      <fieldset
        disabled={busy}
        className="type-meta flex min-w-0 flex-col gap-3 p-3.5"
      >
        {fields.map((field) => (
          <div key={field.name} className="flex flex-col gap-1">
            {direct ? (
              field.options?.map((option) => (
                <AomiButton
                  key={option.id}
                  className="h-auto justify-start whitespace-normal py-2 text-left"
                  onClick={() => void send({ [field.name]: option.id })}
                >
                  {option.label} {option.badge} {option.description}
                </AomiButton>
              ))
            ) : (
              <Field field={field} single={fields.length === 1} />
            )}
            {field.description && (
              <span className="text-aomi-muted type-label">
                {field.description}
              </span>
            )}
          </div>
        ))}
        {error && (
          <p role="alert" className="text-aomi-danger">
            {error}
          </p>
        )}
        <div className="flex items-center justify-between gap-2">
          <AomiButton variant="ghost" size="sm" onClick={() => void send()}>
            Cancel
          </AomiButton>
          {!direct && (
            <AomiButton type="submit" size="sm">
              {busy
                ? "Submitting…"
                : (request.kind === "form" && request.submit_label) ||
                  "Continue"}
            </AomiButton>
          )}
        </div>
      </fieldset>
    </form>
  );
}

function Field({ field, single }: { field: UserInputField; single: boolean }) {
  const { name, label, field_type, default_value, options, min, max } = field;
  const [value, setValue] = useState(String(default_value ?? ""));
  if (field_type === "boolean")
    return (
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          name={name}
          defaultChecked={default_value === true}
        />
        {label}
      </label>
    );
  if (field_type === "radio" || field_type === "multi_select")
    return (
      <fieldset className="flex flex-wrap gap-2">
        <legend className="mb-1 font-medium">{label}</legend>
        {options?.map((option, index) => (
          <label key={option.id} className="flex items-center gap-1.5">
            <input
              type={field_type === "radio" ? "radio" : "checkbox"}
              name={name}
              value={option.id}
              defaultChecked={
                field_type === "radio" &&
                (default_value == null
                  ? index === 0
                  : default_value === option.id)
              }
            />
            {option.label} {option.badge} {option.description}
          </label>
        ))}
      </fieldset>
    );
  return (
    <>
      <label className="flex flex-col gap-1">
        {label}
        {field.required && " *"}
        {field_type === "select" ? (
          <select
            name={name}
            defaultValue={value || options?.[0]?.id}
            className="rounded-control border-aomi-border bg-aomi-surface border px-2.5 py-1.5"
          >
            {options?.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        ) : (
          <Input
            name={name}
            type={field_type}
            min={min}
            max={max}
            step="any"
            value={value}
            placeholder={field.placeholder}
            onChange={(event) => setValue(event.target.value)}
          />
        )}
      </label>
      {single && field_type === "number" && min != null && max != null && (
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step="any"
          value={value || min}
          onChange={(event) => setValue(event.target.value)}
        />
      )}
    </>
  );
}
