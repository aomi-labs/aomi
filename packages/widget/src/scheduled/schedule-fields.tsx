"use client";

import { useState } from "react";
import { type ScheduledThreadView } from "@aomi-labs/client";
import { AomiButton } from "@/ui/aomi/button";
import { fieldClass, FormField as Field } from "@/ui/aomi/form-field";
import { Menu } from "@/ui/aomi/menu";
import { Segmented } from "@/ui/aomi/segmented";
import { TimeField } from "@/ui/aomi/time-field";
import { TriggerIcon, whenCondition } from "./plan";

export type Frequency = "Once" | "Daily" | "Weekly";

const days = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function nextTrigger(
  frequency: Frequency,
  date: string,
  time: string,
  day: number,
  now: Date,
) {
  if (!time || (!date && frequency === "Once"))
    throw new Error("Choose a date and time.");
  const [h, m] = time.split(":").map(Number);
  const target =
    frequency === "Once" ? new Date(date + "T" + time) : new Date(now);
  if (frequency === "Weekly")
    target.setDate(target.getDate() + ((day - target.getDay() + 7) % 7));
  target.setHours(h, m, 0, 0);
  if (frequency !== "Once" && target <= now)
    target.setDate(target.getDate() + (frequency === "Weekly" ? 7 : 1));
  if (
    !Number.isFinite(target.getTime()) ||
    target <= now ||
    target.getHours() !== h ||
    target.getMinutes() !== m
  )
    throw new Error("Choose a valid time in the future.");
  return Math.floor(target.getTime() / 1000);
}

export function useScheduleForm() {
  const [frequency, setFrequency] = useState<Frequency>("Daily");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("08:00");
  const [day, setDay] = useState(1);
  const [reuse, setReuse] = useState<ScheduledThreadView>();
  const [repeat, setRepeat] = useState<"Once" | "Recurring">("Once");
  return {
    frequency,
    setFrequency,
    date,
    setDate,
    time,
    setTime,
    day,
    setDay,
    reuse,
    setReuse,
    repeat,
    setRepeat,
  };
}

type ScheduleForm = ReturnType<typeof useScheduleForm>;

export function ScheduleFields({
  form,
  asks,
  previous,
  compose,
}: {
  form: ScheduleForm;
  /** A missed request for approval does not use up a single run. */
  asks: boolean;
  /** Conditions Aomi already wrote for this version. */
  previous: ScheduledThreadView[];
  compose: () => void;
}) {
  if (form.reuse)
    return (
      <ChosenCondition
        form={form}
        asks={asks}
        summary={form.reuse.condition_summary}
        change={() => form.setReuse(undefined)}
      />
    );
  return (
    <>
      <TimeFields form={form} />
      <div>
        {previous.map((t) => (
          <button
            type="button"
            className="aomi-menu-row -mx-2 flex w-[calc(100%+1rem)] items-center gap-2 p-2 text-left"
            key={t.id}
            onClick={() => {
              form.setReuse(t);
              form.setRepeat(t.condition_recurring ? "Recurring" : "Once");
            }}
          >
            <TriggerIcon kind="condition" />
            <span className="min-w-0 flex-1 truncate">
              {whenCondition(t.condition_summary)}
            </span>
            <span className="type-meta text-aomi-muted">Use condition</span>
          </button>
        ))}
        <button
          type="button"
          onClick={compose}
          className="type-meta text-aomi-muted hover:text-aomi-fg decoration-aomi-border inline-flex items-center gap-1 underline underline-offset-4"
        >
          Ask Aomi for a condition
        </button>
      </div>
    </>
  );
}

function ChosenCondition({
  form,
  asks,
  summary,
  change,
}: {
  form: ScheduleForm;
  asks: boolean;
  summary?: string | null;
  change: () => void;
}) {
  return (
    <>
      <div className="flex items-center gap-2">
        <TriggerIcon kind="condition" />
        <span className="min-w-0 flex-1 font-medium">
          {whenCondition(summary)}
        </span>
        <AomiButton variant="ghost" size="sm" onClick={change}>
          Use a time
        </AomiButton>
      </div>
      <Segmented
        label="Repeat"
        fullWidth
        value={form.repeat}
        onChange={form.setRepeat}
        options={[
          { value: "Once", label: asks ? "Once, until you answer" : "Once" },
          { value: "Recurring", label: "Every time" },
        ]}
      />
      <p className="type-meta text-aomi-muted">
        {asks
          ? form.repeat === "Once"
            ? "Stops after you approve or reject. A missed request doesn’t count."
            : "Keeps watching after you answer."
          : form.repeat === "Once"
            ? "Runs the first time this is true."
            : "Runs when this becomes true, then waits until it has been false again."}
      </p>
    </>
  );
}

function TimeFields({ form }: { form: ScheduleForm }) {
  const { frequency } = form;
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Repeat">
        <Menu
          label="Repeat"
          look="field"
          value={frequency}
          options={["Once", "Daily", "Weekly"].map((id) => ({
            id,
            label: id,
          }))}
          onChange={(id) => form.setFrequency(id as Frequency)}
        />
      </Field>
      <Field label="Local time">
        <TimeField value={form.time} onChange={form.setTime} />
      </Field>
      {frequency === "Once" && (
        <Field label="Date">
          <input
            className={fieldClass}
            type="date"
            value={form.date}
            onChange={(e) => form.setDate(e.target.value)}
          />
        </Field>
      )}
      {frequency === "Weekly" && (
        <Field label="Day of week">
          <Menu
            label="Day of week"
            look="field"
            value={String(form.day)}
            options={days.map((label, i) => ({ label, id: String(i) }))}
            onChange={(id) => form.setDay(Number(id))}
          />
        </Field>
      )}
    </div>
  );
}
