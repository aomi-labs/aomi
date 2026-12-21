"use client";

import { useState } from "react";
import { type ScheduledThreadView } from "@aomi-labs/client";
import { ClockIcon, FlowArrowIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { fieldClass, FormField as Field } from "@/ui/aomi/form-field";
import { PillDropdown } from "@/ui/aomi/pill-dropdown";
import { Segmented } from "@/ui/aomi/segmented";
import { ConditionProgram } from "./dialog";
import { localTime } from "./model";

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
  const [trigger, setTrigger] = useState<"Time" | "Condition">("Time");
  const [frequency, setFrequency] = useState<Frequency>("Daily");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("08:00");
  const [day, setDay] = useState(1);
  const [reuse, setReuse] = useState<ScheduledThreadView>();
  const [repeat, setRepeat] = useState<"Once" | "Recurring">("Once");
  return {
    trigger,
    setTrigger,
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
  previous,
  resetPermission,
  clearError,
}: {
  form: ScheduleForm;
  previous: ScheduledThreadView[];
  resetPermission: () => void;
  clearError: () => void;
}) {
  return (
    <>
      <Segmented
        label="Run when"
        fullWidth
        value={form.trigger}
        onChange={(next) => {
          form.setTrigger(next);
          resetPermission();
          clearError();
        }}
        options={[
          {
            value: "Time",
            label: (
              <>
                <ClockIcon className="mr-1.5 size-4" />
                Time
              </>
            ),
          },
          {
            value: "Condition",
            label: (
              <>
                <FlowArrowIcon className="mr-1.5 size-4" />
                Condition
              </>
            ),
          },
        ]}
      />
      {form.trigger === "Time" ? (
        <TimeFields form={form} />
      ) : form.reuse?.condition_program ? (
        <ChosenCondition
          form={form}
          program={form.reuse.condition_program}
          change={() => {
            form.setReuse(undefined);
            resetPermission();
            clearError();
          }}
        />
      ) : (
        <>
          <p className="text-aomi-muted">
            Describe what to check in chat. Aomi can read live balances, loan
            health or other on-chain data and show you the condition before
            scheduling.
          </p>
          {!!previous.length && (
            <div>
              <h4 className="type-meta text-aomi-muted mb-1">
                Reuse a condition from this version
              </h4>
              {previous.map((t) => (
                <button
                  type="button"
                  className="aomi-menu-row flex w-full items-center gap-2 p-2 text-left"
                  key={t.id}
                  onClick={() => {
                    form.setReuse(t);
                    form.setRepeat(
                      t.condition_recurring ? "Recurring" : "Once",
                    );
                    resetPermission();
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {t.condition_summary || t.condition_program}
                    </span>
                    <span className="type-meta text-aomi-muted">
                      {localTime(t.created_at)}
                    </span>
                  </span>
                  <span className="type-meta font-medium">Use condition</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

function ChosenCondition({
  form,
  program,
  change,
}: {
  form: ScheduleForm;
  program: string;
  change: () => void;
}) {
  return (
    <>
      <div className="flex items-center justify-between">
        <span className="font-medium">Read-only condition</span>
        <AomiButton variant="ghost" size="sm" onClick={change}>
          Change
        </AomiButton>
      </div>
      <ConditionProgram program={program} />
      <Segmented
        label="Repeat"
        fullWidth
        value={form.repeat}
        onChange={form.setRepeat}
        options={[
          { value: "Once", label: "Once" },
          { value: "Recurring", label: "Recurring" },
        ]}
      />
      <p className="type-meta text-aomi-muted">
        {form.repeat === "Once"
          ? "Runs the first time the check returns true."
          : "Runs when the check first returns true. It must return false before it can trigger again."}
      </p>
    </>
  );
}

function TimeFields({ form }: { form: ScheduleForm }) {
  const { frequency } = form;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Repeat">
          <PillDropdown
            label="Repeat"
            className="rounded-control h-10 w-full justify-between px-3"
            value={frequency}
            options={["Once", "Daily", "Weekly"].map((id) => ({
              id,
              label: id,
            }))}
            onChange={(id) => form.setFrequency(id as Frequency)}
          />
        </Field>
        <Field label="Local time">
          <input
            className={fieldClass}
            type="time"
            value={form.time}
            onChange={(e) => form.setTime(e.target.value)}
          />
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
            <PillDropdown
              label="Day of week"
              className="rounded-control h-10 w-full justify-between px-3"
              value={String(form.day)}
              options={days.map((label, i) => ({ label, id: String(i) }))}
              onChange={(id) => form.setDay(Number(id))}
            />
          </Field>
        )}
      </div>
      {frequency !== "Once" && (
        <p className="type-meta text-aomi-muted">
          Repeats every {frequency === "Daily" ? "24 hours" : "7 days"}. Local
          time may shift with daylight saving.
        </p>
      )}
    </>
  );
}
