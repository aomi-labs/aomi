"use client";

import { createPortal } from "react-dom";
import { type ReactNode, useContext, useId, useState, useRef } from "react";
import { AnimatePresence, useIsPresent, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import type { UserInputAction } from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { formatUnits, parseUnits } from "viem";
import { shownAmount } from "@aomi-labs/client/trace";
import { WalletIcon, CaretDownIcon, CaretLeftIcon } from "@/icons/ui-icons";
import {
  move as animate,
  useIsomorphicLayoutEffect,
} from "@/thread/trace-motion";
import { useScrollEdges } from "@/lib/use-scroll-edges";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import {
  amountDraft,
  answerFor,
  fieldsFor,
  initialAnswer,
} from "@aomi-labs/client/viem";
import { QuestionContext, guidedVisual } from "@/frame/guided-evidence";
import { guidedRates } from "@/frame/guided-rates";
import { GuidedChoice, GuidedAmount } from "@/frame/guided";
import { GuidedQuestionSlot, useOnboarding } from "@/frame/onboarding";
import { useChoices } from "./options";
import { QuestionField } from "./field";

const HELP = "Help me decide";

export type QuestionReply = {
  value: string;
  placeholder: string;
  setText: (text: string) => void;
  isDisabled: boolean;
  submit: () => void;
};

type Props = {
  composer?: (reply?: QuestionReply) => ReactNode;
  references?: string[];
};

export function QuestionDock({ composer, references }: Props) {
  const runtime = useOptionalAomiRuntime();
  const action = runtime?.pendingActions?.find(
    (a): a is UserInputAction => a.request?.type === "user_input",
  );
  const guided = useOnboarding();
  const question = action && (
    <Question
      key={action.id + ":" + action.revision}
      action={action}
      references={references}
      composer={composer}
    />
  );
  // Page controls live in a portal. Waiting for the dock's exit animation
  // would hold the next question behind an unmounted motion element.
  return (
    <>
      {guided ? (
        question
      ) : (
        <AnimatePresence key={runtime?.currentThreadId} mode="wait">
          {question}
        </AnimatePresence>
      )}
      {!action && composer?.()}
    </>
  );
}

function Question({
  action,
  composer,
  references,
}: Props & { action: UserInputAction }) {
  const runtime = useOptionalAomiRuntime()!;
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const heading = useId();
  const [collapsed, fold] = useState(false);
  const [{ step, direction }, move] = useState({ step: 0, direction: 1 });
  const [replies, setReplies] = useState<Record<number, string>>({});
  const [tags, setTags] = useState<Record<number, string[]>>({});
  const body = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  useIsomorphicLayoutEffect(() => {
    const el = body.current;
    if (!el || !height.current) return;
    const motion = animate(
      el,
      { height: [height.current + "px", el.scrollHeight + "px"] },
      220,
    );
    return () => motion?.cancel();
  }, [step]);
  function go(next: number) {
    height.current = body.current?.offsetHeight ?? 0;
    fold(false);
    setTags({ ...tags, [step]: references ?? [] });
    move({ step: next, direction: next > step ? 1 : -1 });
  }
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const fields = fieldsFor(action);
  const [drafts, setDrafts] = useState(() => fields.map(initialAnswer));
  const field = fields[step];
  const choices = useChoices(field);
  const scope =
    choices.length > 1 &&
    choices[0].owner &&
    choices.every((o) => o.owner === choices[0].owner)
      ? choices[0]
      : undefined;
  const ScopeIcon = scope?.WalletIcon ?? WalletIcon;
  const viewport = useScrollEdges<HTMLFieldSetElement>(!collapsed, field.name);
  const written = action.request.kind === "form";
  const guided = Boolean(useOnboarding());
  const slot = useContext(GuidedQuestionSlot);
  // A guest can always ask for help with a choice. The agent usually offers it.
  const help =
    guided &&
    written &&
    (field.field_type === "select" || field.field_type === "radio") &&
    !field.options?.some(({ id, label }) => id === "help" || label === HELP);
  const textField = field.field_type === "text";
  const update = (value: (typeof drafts)[number]) =>
    setDrafts(drafts.map((d, i) => (i === step ? value : d)));
  const answers = fields.map((f, i) => {
    const selection = answerFor(f, drafts[i]);
    const text = f.field_type === "text";
    const reply = (text ? String(selection ?? "") : replies[i])?.trim();
    const refs = i === step ? references : tags[i];
    if (!reply || (text && !refs?.length)) return selection;
    // Typed words replace a request for help.
    const chosen = guided && selection === "help" ? undefined : selection;
    return {
      reply,
      ...(!text && chosen !== undefined && { selection: chosen }),
      ...(refs?.length && { references: refs }),
    };
  });
  const q = field.field_type === "amount" && field.quantity;
  const current = answerFor(field, drafts[step]);
  const remaining =
    q && q.max && typeof current === "string"
      ? formatUnits(
          parseUnits(q.max, q.decimals) - parseUnits(current, q.decimals),
          q.decimals,
        )
      : null;
  const reply = written
    ? {
        value: textField ? String(drafts[step] ?? "") : (replies[step] ?? ""),
        placeholder: textField
          ? field.placeholder || "Write your answer…"
          : field.options?.some((o) => /^(holding|token):/.test(o.id))
            ? "Or specify another token…"
            : "Or write your own answer…",
        setText: (value: string) =>
          textField ? update(value) : setReplies({ ...replies, [step]: value }),
        submit: () => void send(false),
      }
    : undefined;
  const invalid =
    answers[step] === undefined &&
    (field.required || Boolean(String(drafts[step] ?? "").trim()));
  const last = step === fields.length - 1;
  const busy =
    sending ||
    Boolean(runtime.isStopping) ||
    runtime.actionAttempts.get(action.id)?.state === "responding";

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

  // Same drafts, validation, Help and submit path as the normal question
  // dock. Only move simple guest controls into the centre of the page.
  const simple =
    guided && slot && written && fields.length === 1 && field.required;
  const choose =
    simple &&
    (field.field_type === "select" || field.field_type === "radio") &&
    choices.length >= 2 &&
    choices.length <= 5 &&
    choices.every((o) => !o.owner && !o.chain && !o.detail && !o.Icon);
  const amount =
    simple && q && q.max && Number(q.max) > Number(q.min ?? 0) ? q : undefined;
  if (slot && present && (choose || amount)) {
    const value = typeof current === "string" ? current : "";
    const context = action.request.onboarding;
    const visual =
      context && !context.result ? guidedVisual(context) : undefined;
    const rates =
      choose &&
      !context &&
      guidedRates(choices, runtime.events ?? [], action.turn_id, Date.now());
    const pick = (id: string) => {
      update(id);
      if (help && replies[step] === HELP)
        setReplies({ ...replies, [step]: "" });
    };
    const problem =
      amount && amountDraft(String(drafts[step] ?? ""), amount).hint;
    return (
      <>
        {createPortal(
          <div className="aui-guided-form">
            {amount ? (
              <>
                <GuidedAmount
                  visual={visual}
                  question={field.label}
                  value={value}
                  unit={amount.token}
                  min={amount.min ?? "0"}
                  max={amount.max!}
                  decimals={amount.decimals}
                  disabled={busy}
                  onChange={update}
                />
                <label>
                  Exact amount ({amount.token}){" "}
                  <input
                    inputMode="decimal"
                    disabled={busy}
                    value={String(drafts[step] ?? "")}
                    onChange={(e) => update(e.target.value)}
                  />
                </label>
              </>
            ) : (
              <GuidedChoice
                visual={visual}
                question={field.label}
                choices={choices.flatMap(({ id, label, description }) =>
                  rates && id === "help"
                    ? []
                    : [
                        {
                          id,
                          label,
                          description,
                          rate: rates ? rates.get(id) : undefined,
                        },
                      ],
                )}
                selected={value}
                disabled={busy}
                onPick={pick}
              />
            )}
            <QuestionContext block={context} />
            {problem && <p role="alert">{problem}</p>}
            {field.description && <p>{field.description}</p>}
            {error && <p role="alert">{error}</p>}
            <div className="flex flex-wrap justify-center gap-2">
              {rates && choices.some((o) => o.id === "help") && (
                <AomiButton
                  variant="ghost"
                  disabled={busy}
                  aria-pressed={value === "help"}
                  onClick={() => pick("help")}
                >
                  {HELP}
                </AomiButton>
              )}
              {help && (
                <AomiButton
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    update(undefined);
                    setReplies({ ...replies, [step]: HELP });
                  }}
                >
                  {HELP}
                </AomiButton>
              )}
              <AomiButton
                variant="ghost"
                disabled={busy}
                onClick={() => void send(true)}
              >
                Skip
              </AomiButton>
              <AomiButton
                variant="primary"
                disabled={busy || invalid}
                onClick={() => void send(false)}
              >
                {busy ? "Sending…" : "Continue"}
              </AomiButton>
            </div>
          </div>,
          slot,
        )}
        {composer?.(reply && { ...reply, isDisabled: busy })}
      </>
    );
  }
  return (
    <>
      <m.section
        aria-labelledby={heading}
        inert={!present}
        className="rounded-t-card @container overflow-hidden"
        initial={{ height: 0, opacity: 0, y: 6 }}
        animate={{ height: "auto", opacity: 1, y: 0 }}
        exit={{ height: 0, opacity: 0, y: 6 }}
        transition={{ duration: reduced ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="border-aomi-border bg-aomi-bg border-b px-5 pt-[22px] pb-5">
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
            {/* Rows reach past the text on both sides, so their words share the
                title's left edge. Offset the focus-ring padding so it adds no height. */}
            <div ref={body} className="-mx-3.5 -my-1 overflow-hidden py-1">
              {scope && (
                <div
                  className={cn(
                    "type-meta text-aomi-muted mt-1 flex items-center gap-1 px-3.5",
                    step > 0 && "pl-12.5",
                  )}
                >
                  <ScopeIcon className="size-3.5" />
                  <span className="truncate">{scope.wallet}</span>
                </div>
              )}
              <m.fieldset
                ref={viewport}
                aria-labelledby={heading}
                disabled={busy}
                key={field.name}
                initial={{ x: reduced ? 0 : direction * 12, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{
                  duration: reduced ? 0 : 0.2,
                  ease: [0.22, 1, 0.36, 1],
                }}
                style={{ maxHeight: "min(34dvh, 214px)" }}
                className={cn(
                  "-mb-1 box-content min-h-0 min-w-0 scroll-py-9 overflow-y-auto overscroll-contain pb-1 [scrollbar-width:none]",
                  field.description && !scope ? "mt-1" : "mt-3.5",
                )}
              >
                <div className="px-3.5">
                  {field.description && (
                    <p
                      className={cn(
                        "type-meta text-aomi-muted mb-3",
                        // Under the title, which the back button moves over.
                        step > 0 && "pl-9",
                      )}
                    >
                      {field.description}
                    </p>
                  )}
                  {step === 0 && (
                    <QuestionContext block={action.request.onboarding} />
                  )}
                  <QuestionField
                    field={field}
                    choices={choices}
                    sharedWallet={Boolean(scope)}
                    draft={drafts[step]}
                    change={(value) => {
                      update(value);
                      // A choice replaces the request for help.
                      if (help && replies[step] === HELP)
                        setReplies({ ...replies, [step]: "" });
                    }}
                  />
                </div>
              </m.fieldset>
              {error && (
                <p
                  role="alert"
                  className="type-meta text-aomi-danger mt-2 px-3.5"
                >
                  {error}
                </p>
              )}
              <div className="mt-4 flex items-center gap-1 px-3.5">
                <span className="type-meta text-aomi-muted mr-auto min-w-0 [overflow-wrap:anywhere]">
                  {reply?.value.trim() && current === undefined ? (
                    "Message only"
                  ) : remaining && q ? (
                    <span
                      className="flex items-center gap-1"
                      title={remaining + " " + q.token}
                    >
                      <WalletIcon className="size-3.5 shrink-0" />
                      {shownAmount(remaining)} {q.token} left
                    </span>
                  ) : !field.required ? (
                    "Optional"
                  ) : field.field_type === "multi_select" ? (
                    "Select one or more"
                  ) : field.field_type === "split" ? (
                    "Choose a split"
                  ) : null}
                </span>
                {help && (
                  <AomiButton
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      update(undefined);
                      setReplies({ ...replies, [step]: HELP });
                    }}
                  >
                    {HELP}
                  </AomiButton>
                )}
                <AomiButton
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void send(true)}
                >
                  {fields.length > 1 ? "Skip all" : "Skip"}
                </AomiButton>
                <AomiButton
                  variant="primary"
                  size="sm"
                  disabled={busy || invalid}
                  onClick={() => void send(false)}
                >
                  {busy ? "Sending…" : last ? "Continue" : "Next"}
                </AomiButton>
              </div>
            </div>
          </div>
        </div>
      </m.section>
      {present && composer?.(reply && { ...reply, isDisabled: busy })}
    </>
  );
}
