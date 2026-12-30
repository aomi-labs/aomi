"use client";

import { useState, type ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { fieldClass } from "./form-field";

const two = (n: number) => String(n).padStart(2, "0");

/** `8`, `830`, `8:30` and `08.30` as `08:30`; nothing for what is no time. */
function readTime(text: string): string | undefined {
  const [, hours, minutes = "0"] =
    /^(\d{1,2})(?:[:. ]?(\d{2}))?$/.exec(text.trim()) ?? [];
  if (!hours || +hours > 23 || +minutes > 59) return undefined;
  return `${two(+hours)}:${two(+minutes)}`;
}

/**
 * A time of day, in 24 hours whatever the browser's own picker would show.
 * Up and Down turn the hour or the minutes, wherever the cursor is.
 */
export function TimeField({
  value,
  onChange,
  className,
  ...props
}: {
  /** `HH:MM`. */
  value: string;
  onChange: (time: string) => void;
} & Omit<ComponentProps<"input">, "value" | "onChange" | "type">) {
  /** What is being typed, until it is left. */
  const [draft, setDraft] = useState<string>();
  return (
    <input
      {...props}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="08:30"
      maxLength={5}
      className={cn(fieldClass, "tabular-nums", className)}
      value={draft ?? value}
      onChange={(event) => {
        const text = event.target.value;
        setDraft(text);
        const time = text.length > 3 && readTime(text);
        if (time) onChange(time);
      }}
      onBlur={() => {
        const time = draft && readTime(draft);
        if (time) onChange(time);
        setDraft(undefined);
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        const now = readTime(draft ?? value);
        if (!now) return;
        event.preventDefault();
        const field = event.currentTarget;
        const at = field.selectionStart ?? 0;
        const step = (at > 2 ? 1 : 60) * (event.key === "ArrowUp" ? 1 : -1);
        const [hours, minutes] = now.split(":").map(Number);
        const next = (hours * 60 + minutes + step + 1440) % 1440;
        setDraft(undefined);
        onChange(`${two(Math.floor(next / 60))}:${two(next % 60)}`);
        requestAnimationFrame(() => field.setSelectionRange(at, at));
      }}
    />
  );
}
