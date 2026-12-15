"use client";

import type {
  UserInputAction,
  UserInputField,
  UserInputOption,
} from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { useState, type FormEvent } from "react";
import { CaretRightIcon, CheckCircleIcon, XCircleIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { listGroupClass } from "@/ui/aomi/list-group";
import { Tag } from "@/ui/aomi/status-pill";
import { Switch } from "@/ui/aomi/switch";
import { Input } from "@/ui/input";
import { pickRow, ToolCard } from "./tool-card";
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
    const answered = result?.status === "user_input";
    const value = answered ? result.value : undefined;
    const values = asRecord(value);
    return (
      <div
        data-receipt-state={action.state}
        className={cn(
          listGroupClass,
          "type-meta my-2 grid gap-2.5 px-5 py-3.5",
        )}
      >
        <p className="flex items-center gap-2">
          {answered ? (
            <CheckCircleIcon className="text-aomi-success size-4" />
          ) : (
            <XCircleIcon className="text-aomi-muted size-4" />
          )}
          <span className="text-aomi-muted flex-1">{title}</span>
          {answered
            ? "Answered"
            : result?.status === "rejected"
              ? result.reason
              : action.state === "expired"
                ? "Prompt expired"
                : "Dismissed"}
        </p>
        {answered && (
          <dl className="grid gap-1.5">
            {fields.map((field) => (
              <div key={field.name} className="flex justify-between gap-4">
                <dt className="text-aomi-muted">
                  {field.label === title ? "Answer" : field.label}
                </dt>
                <dd className="type-row text-right">
                  {receiptValue(field, values ? values[field.name] : value)}
                </dd>
              </div>
            ))}
          </dl>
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
    <form key={action.id} onSubmit={submit} data-tool-ui="ask_user">
      <fieldset disabled={busy} className="contents">
        <ToolCard
          title={title}
          description={request.kind === "form" && request.description}
          footer={
            <>
              <AomiButton variant="ghost" onClick={() => void send()}>
                Cancel
              </AomiButton>
              {!direct && (
                <AomiButton type="submit" variant="primary">
                  {busy
                    ? "Submitting…"
                    : (request.kind === "form" && request.submit_label) ||
                      "Continue"}
                  <CaretRightIcon />
                </AomiButton>
              )}
            </>
          }
        >
          <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-4 px-5 pb-4">
            {fields.map((field) =>
              direct ? (
                <div key={field.name} className={rowList}>
                  {field.options?.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={pickRow}
                      onClick={() => void send({ [field.name]: option.id })}
                    >
                      <OptionText option={option} />
                      <CaretRightIcon className="text-aomi-muted size-4" />
                    </button>
                  ))}
                </div>
              ) : (
                <div
                  key={field.name}
                  className="flex flex-col gap-1.5 has-[[role=switch]]:col-span-full has-[[type=range]]:col-span-full has-[fieldset]:col-span-full"
                >
                  <Field field={field} single={fields.length === 1} />
                  {field.description && (
                    <span className="text-aomi-muted">{field.description}</span>
                  )}
                </div>
              ),
            )}
            {error && (
              <p role="alert" className="text-aomi-danger col-span-full">
                {error}
              </p>
            )}
          </div>
        </ToolCard>
      </fieldset>
    </form>
  );
}

const rowList = "col-span-full -mx-3.5 grid gap-0.5";

function OptionText({ option }: { option: UserInputOption }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-[var(--aomi-caption-gap)]">
        <span className="type-row text-aomi-fg">{option.label}</span>
        {option.description && (
          <span className="text-aomi-muted">{option.description}</span>
        )}
      </span>
      {option.badge && <Tag>{option.badge}</Tag>}
    </>
  );
}

function Field({ field, single }: { field: UserInputField; single: boolean }) {
  const { name, label, field_type, default_value, options, min, max } = field;
  const [value, setValue] = useState(String(default_value ?? ""));
  const [on, setOn] = useState(default_value === true);
  if (field_type === "boolean")
    return (
      <label className="flex items-center justify-between gap-3">
        {label}
        <Switch checked={on} onCheckedChange={setOn} />
        {on && <input type="hidden" name={name} value="on" />}
      </label>
    );
  if (field_type === "radio" || field_type === "multi_select")
    return (
      <fieldset className={rowList}>
        <legend
          className={cn("text-aomi-muted mb-1.5 px-3.5", single && "sr-only")}
        >
          {label}
        </legend>
        {options?.map((option, index) => (
          <label key={option.id} className={pickRow}>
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
              className="accent-aomi-fg size-4 shrink-0"
            />
            <OptionText option={option} />
          </label>
        ))}
      </fieldset>
    );
  if (single && field_type === "number" && min != null && max != null)
    return (
      <>
        <label className="flex items-baseline gap-2">
          <span className="sr-only">{label}</span>
          <input
            name={name}
            type="number"
            min={min}
            max={max}
            step="any"
            value={value}
            placeholder={field.placeholder ?? String(min)}
            onChange={(event) => setValue(event.target.value)}
            className="type-amount rounded-control focus-visible:ring-aomi-ring w-full bg-transparent outline-none focus-visible:ring-2"
          />
        </label>
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step="any"
          value={value || min}
          onChange={(event) => setValue(event.target.value)}
          className="accent-aomi-fg w-full"
        />
        <div className="text-aomi-muted flex justify-between tabular-nums">
          <span>{min}</span>
          <span>{max} max</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[0.25, 0.5, 0.75, 1].map((share) => {
            const preset = String(
              Number(Math.max(min, max * share).toPrecision(6)),
            );
            return (
              <AomiButton
                key={share}
                size="sm"
                variant={value === preset ? "primary" : "secondary"}
                onClick={() => setValue(preset)}
              >
                {share === 1 ? "Max" : `${share * 100}%`}
              </AomiButton>
            );
          })}
        </div>
      </>
    );
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-aomi-muted">
        {label}
        {field.required && " *"}
      </span>
      {field_type === "select" ? (
        <select
          name={name}
          defaultValue={value || options?.[0]?.id}
          className="rounded-control border-aomi-border bg-aomi-raised h-9 border px-3"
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
          defaultValue={value}
          placeholder={field.placeholder}
        />
      )}
    </label>
  );
}
