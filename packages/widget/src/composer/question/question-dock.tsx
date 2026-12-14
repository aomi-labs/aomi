"use client";

import { useId, useState } from "react";
import { AnimatePresence, useIsPresent, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import type { UserInputAction } from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { ArrowRightIcon, CaretDownIcon, CaretLeftIcon } from "@/icons/ui-icons";
import { useScrollEdges } from "@/lib/use-scroll-edges";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { answerFor, fieldsFor, initialAnswer } from "./model";
import { QuestionField } from "./field";

export function QuestionDock() {
  const runtime = useOptionalAomiRuntime();
  const action = runtime?.pendingActions?.find(
    (a): a is UserInputAction => a.request?.type === "user_input",
  );
  return (
    <AnimatePresence key={runtime?.currentThreadId} mode="wait">
      {action && (
        <Question key={action.id + ":" + action.revision} action={action} />
      )}
    </AnimatePresence>
  );
}

function Question({ action }: { action: UserInputAction }) {
  const runtime = useOptionalAomiRuntime()!;
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const heading = useId();
  const [collapsed, fold] = useState(false);
  const [step, go] = useState(0);
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const fields = fieldsFor(action);
  const [drafts, setDrafts] = useState(() => fields.map(initialAnswer));
  const field = fields[step];
  const viewport = useScrollEdges<HTMLFieldSetElement>(!collapsed, field.name);
  const answers = fields.map((f, i) => answerFor(f, drafts[i]));
  const invalid =
    answers[step] === undefined &&
    (field.required || Boolean(String(drafts[step] ?? "").trim()));
  const last = step === fields.length - 1;
  const busy =
    sending || runtime.actionAttempts.get(action.id)?.state === "responding";

  async function send(skip: boolean) {
    if (!present || busy || (!skip && invalid)) return;
    setError(undefined);
    if (!skip && !last) return go(step + 1);
    setSending(true);
    try {
      if (skip) await runtime.rejectAction(action.id, "Skipped by user");
      else
        await runtime.respondToAction(action.id, {
          status: "user_input",
          value: Object.fromEntries(
            fields.flatMap((f, i) =>
              answers[i] === undefined ? [] : [[f.name, answers[i]]],
            ),
          ),
        });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Couldn’t send your response. Try again.",
      );
      setSending(false);
    }
  }

  return (
    <m.section
      aria-labelledby={heading}
      inert={!present}
      className="rounded-t-card overflow-hidden"
      initial={{ height: 0, opacity: 0, y: 6 }}
      animate={{ height: "auto", opacity: 1, y: 0 }}
      exit={{ height: 0, opacity: 0, y: 6 }}
      transition={{ duration: reduced ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="border-aomi-border bg-aomi-bg border-b px-4 py-3">
        <div className="flex items-center gap-2">
          {step > 0 && !collapsed && (
            <AomiButton
              variant="ghost"
              size="icon-sm"
              aria-label="Previous question"
              disabled={busy}
              onClick={() => {
                go(step - 1);
                setError(undefined);
              }}
            >
              <CaretLeftIcon />
            </AomiButton>
          )}
          <button
            type="button"
            aria-expanded={!collapsed}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
            onClick={() => fold(!collapsed)}
          >
            <span
              id={heading}
              aria-live="polite"
              className={cn(
                "type-section min-w-0 flex-1 break-words",
                collapsed && "truncate",
              )}
            >
              {field.label}
            </span>
            {fields.length > 1 && (
              <span className="type-meta text-aomi-muted">
                {step + 1} of {fields.length}
              </span>
            )}
            <CaretDownIcon
              className={cn(
                "text-aomi-muted duration-base ease-aomi size-4 shrink-0 transition-transform motion-reduce:transition-none",
                collapsed && "-rotate-90",
              )}
            />
          </button>
        </div>
        <div
          inert={collapsed}
          className={cn(
            "duration-base ease-aomi grid transition-[grid-template-rows,opacity] motion-reduce:transition-none",
            collapsed ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]",
          )}
        >
          <div className="overflow-hidden">
            <fieldset
              ref={viewport}
              aria-labelledby={heading}
              disabled={busy}
              key={field.name}
              className="mt-3 max-h-[min(34dvh,12rem)] min-w-0 scroll-py-9 overflow-y-auto overscroll-contain"
            >
              <div>
                {field.description && (
                  <p className="type-meta text-aomi-muted mb-2">
                    {field.description}
                  </p>
                )}
                <QuestionField
                  field={field}
                  draft={drafts[step]}
                  change={(value) =>
                    setDrafts(drafts.map((d, i) => (i === step ? value : d)))
                  }
                />
              </div>
            </fieldset>
            {error && (
              <p role="alert" className="type-meta text-aomi-danger mt-2">
                {error}
              </p>
            )}
            <div className="mt-3 flex items-center gap-1">
              <span className="type-meta text-aomi-muted mr-auto">
                {!field.required
                  ? "Optional"
                  : field.field_type === "multi_select"
                    ? "Select one or more"
                    : field.field_type === "split"
                      ? "Choose a split"
                      : null}
              </span>
              <AomiButton
                variant="ghost"
                disabled={busy}
                onClick={() => void send(true)}
              >
                {fields.length > 1 ? "Skip all" : "Skip"}
              </AomiButton>
              <AomiButton
                variant="primary"
                disabled={busy || invalid}
                onClick={() => void send(false)}
              >
                {busy ? "Sending…" : last ? "Continue" : "Next"}
                <ArrowRightIcon />
              </AomiButton>
            </div>
          </div>
        </div>
      </div>
    </m.section>
  );
}
