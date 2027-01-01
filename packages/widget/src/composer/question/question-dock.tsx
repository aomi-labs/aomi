"use client";

import { Notice } from "@/ui/aomi/notice";
import { createPortal } from "react-dom";
import { type ReactNode, useContext, useId, useState, useRef } from "react";
import { AnimatePresence, useIsPresent, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { isAomiError, type UserInputAction } from "@aomi-labs/client";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { formatUnits, parseUnits } from "viem";
import { shownAmount } from "@aomi-labs/client/trace";
import { WalletIcon, CaretLeftIcon } from "@/icons/ui-icons";
import { move as animate } from "@/thread/trace-motion";
import { DURATION, useIsomorphicLayoutEffect } from "@/ui/aomi/motion";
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
import { guidedRates, HELP, isHelp } from "@/frame/guided-rates";
import { GuidedChoice, GuidedKeypad } from "@/frame/guided";
import { GuidedQuestionSlot, useOnboarding } from "@/frame/onboarding";
import { guidedKeys, useChoices } from "./options";
import { QuestionField } from "./field";
import { Fold, FoldCaret } from "@/ui/aomi/fold";

export type QuestionReply = {
  value: string;
  placeholder: string;
  setText: (text: string) => void;
  isDisabled: boolean;
  /** The composer is the only way to answer: it takes the cursor, and its one
   * round button sends as soon as there is something to send. */
  typed: boolean;
  canSubmit: boolean;
  submit: () => void;
};

/** The server holds another answer, or is already going on with one. */
const isConflict = (cause: unknown) =>
  isAomiError(cause, "action_conflict") || isAomiError(cause, "session_busy");

/** A failure without a reason a person can use. */
const isUnexplained = (cause: unknown) =>
  isConflict(cause) ||
  (isAomiError(cause) &&
    (cause.code === "agent_request_failed" ||
      cause.status === 502 ||
      cause.status === 504));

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
    const motion = animate(el, {
      height: [height.current + "px", el.scrollHeight + "px"],
    });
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
  // The keypad has the page to itself until the guest asks for words.
  const [writing, setWriting] = useState(false);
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
  const helpChoice = field.options?.find(isHelp);
  const singleChoice =
    field.field_type === "select" || field.field_type === "radio";
  const help = guided && written && singleChoice && !helpChoice;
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
    const chosen =
      guided && f.options?.some((o) => o.id === selection && isHelp(o))
        ? undefined
        : selection;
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
  const last = step === fields.length - 1;
  const busy =
    sending ||
    Boolean(runtime.isStopping) ||
    runtime.actionAttempts.get(action.id)?.state === "responding";
  const invalid =
    answers[step] === undefined &&
    (field.required || Boolean(String(drafts[step] ?? "").trim()));
  // A typed answer is sent from the composer, so its question has no buttons
  // of its own between the words and the input.
  const typed = written && textField;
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
        typed,
        // An optional step of several can be passed with nothing written.
        canSubmit: typed
          ? current !== undefined || (fields.length > 1 && !field.required)
          : Boolean(replies[step]?.trim()),
        submit: () => void send(false),
      }
    : undefined;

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
      // An answered question leaves the page once the session is read again.
      if (isConflict(cause)) await runtime.refreshThread?.().catch(() => {});
      setError(
        isUnexplained(cause)
          ? "That didn’t go through. Try again."
          : cause instanceof Error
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
    singleChoice &&
    choices.length >= 2 &&
    choices.length <= 5 &&
    guidedKeys(choices);
  const amount =
    simple && q && (q.max == null || Number(q.max) > Number(q.min ?? 0))
      ? q
      : undefined;
  const pick = (value: (typeof drafts)[number]) => {
    update(value);
    if (help && replies[step] === HELP) setReplies({ ...replies, [step]: "" });
  };
  const fullPage = present && (choose || amount) && slot;
  const askForHelp = help && (
    <AomiButton
      variant="ghost"
      size={fullPage ? undefined : "sm"}
      disabled={busy}
      onClick={() => {
        update(undefined);
        setReplies({ ...replies, [step]: HELP });
      }}
    >
      {HELP}
    </AomiButton>
  );
  if (fullPage) {
    const value = typeof current === "string" ? current : "";
    const context = action.request.onboarding;
    const visual =
      context && !context.result ? guidedVisual(context) : undefined;
    const rates =
      choose &&
      !context &&
      guidedRates(choices, runtime.events ?? [], action.turn_id, Date.now());
    const problem =
      amount && amountDraft(String(drafts[step] ?? ""), amount).hint;
    const failure = error && <p role="alert">{error}</p>;
    const submit = busy ? "Sending…" : "Continue";
    const notes = (
      <>
        <QuestionContext block={context} />
        {problem && <p role="alert">{problem}</p>}
        {field.description && <p>{field.description}</p>}
        {failure}
      </>
    );
    return (
      <>
        {createPortal(
          <div className="aui-guided-form">
            {amount ? (
              <GuidedKeypad
                question={field.label}
                value={String(drafts[step] ?? "")}
                unit={amount.token}
                min={amount.min ?? "0"}
                max={amount.max ?? undefined}
                decimals={amount.decimals}
                problem={problem}
                hint={field.description}
                disabled={busy}
                canSubmit={!busy && !invalid}
                submit={submit}
                onChange={update}
                onSubmit={() => void send(false)}
              >
                <QuestionContext block={context} />
                {failure}
              </GuidedKeypad>
            ) : (
              <GuidedChoice
                visual={visual}
                question={field.label}
                choices={(choose || [])
                  .filter((o) => !rates || o.id !== helpChoice?.id)
                  .map((o) => ({
                    ...o,
                    rate: rates ? rates.get(o.id) : undefined,
                  }))}
                selected={value}
                disabled={busy}
                onPick={pick}
              >
                {notes}
              </GuidedChoice>
            )}
            <div className="aui-guided-actions flex flex-wrap justify-center gap-2">
              {rates && helpChoice && (
                <AomiButton
                  variant="ghost"
                  disabled={busy}
                  aria-pressed={value === helpChoice.id}
                  onClick={() => pick(helpChoice.id)}
                >
                  {HELP}
                </AomiButton>
              )}
              {askForHelp}
              {amount && reply && (
                <AomiButton
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setWriting(!writing);
                    // Words in a hidden box would go out with the amount.
                    reply.setText("");
                    if (writing)
                      slot
                        .querySelector<HTMLElement>('[role="group"]')
                        ?.focus();
                  }}
                >
                  {writing ? "Use the keys" : "Write instead"}
                </AomiButton>
              )}
              <AomiButton
                variant="ghost"
                disabled={busy}
                onClick={() => void send(true)}
              >
                Skip
              </AomiButton>
              {!amount && (
                <AomiButton
                  variant="primary"
                  disabled={busy || invalid}
                  onClick={() => void send(false)}
                >
                  {submit}
                </AomiButton>
              )}
            </div>
          </div>,
          fullPage,
        )}
        {(!amount || writing) &&
          composer?.(
            reply && { ...reply, typed: typed || writing, isDisabled: busy },
          )}
      </>
    );
  }
  const skip = (
    <AomiButton
      variant="ghost"
      size="sm"
      className={cn(typed && "text-aomi-muted -my-1")}
      disabled={busy}
      onClick={() => void send(true)}
    >
      {fields.length > 1 ? "Skip all" : "Skip"}
    </AomiButton>
  );

  return (
    <>
      <m.section
        aria-labelledby={heading}
        inert={!present}
        className="rounded-t-card @container overflow-hidden"
        initial={{ height: 0, opacity: 0, y: 6 }}
        animate={{ height: "auto", opacity: 1, y: 0 }}
        exit={{ height: 0, opacity: 0, y: 6 }}
        transition={{
          duration: reduced ? 0 : DURATION.slow / 1000,
          ease: [0.22, 1, 0.36, 1],
        }}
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
              className="-my-0.5 flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left"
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
              {!typed && <FoldCaret open={!collapsed} className="size-4" />}
            </button>
            {typed && (
              <>
                {skip}
                {/* The title is the control; this is the same press. */}
                <span
                  aria-hidden
                  className="cursor-pointer"
                  onClick={() => fold(!collapsed)}
                >
                  <FoldCaret open={!collapsed} className="size-4" />
                </span>
              </>
            )}
          </div>
          <Fold open={!collapsed} keep clip="-mx-3.5 px-3.5">
            {/* Rows reach past the text on both sides, so their words share the
                title's left edge. The room also keeps focus rings unclipped. */}
            <div ref={body} className="-mx-3.5 -my-1 py-1">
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
                  duration: reduced ? 0 : DURATION.slow / 1000,
                  ease: [0.22, 1, 0.36, 1],
                }}
                style={{ maxHeight: "min(34dvh, 214px)" }}
                className={cn(
                  "min-h-0 min-w-0 scroll-py-9 overflow-y-auto overscroll-contain pb-1 [scrollbar-width:none]",
                  field.description && !scope ? "mt-1" : "mt-3.5",
                  typed &&
                    !field.description &&
                    !field.options?.length &&
                    "hidden",
                )}
              >
                <div className="px-3.5">
                  {field.description && (
                    <p
                      className={cn(
                        "type-meta text-aomi-muted",
                        (!typed || field.options?.length) && "mb-3",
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
                    change={pick}
                  />
                </div>
              </m.fieldset>
              {error && <Notice className="mx-3.5 mt-2">{error}</Notice>}
              {!typed && (
                <div className="mt-3 flex items-center gap-1 px-3.5">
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
                  {askForHelp}
                  {skip}
                  <AomiButton
                    variant="primary"
                    size="sm"
                    busy={busy}
                    disabled={invalid}
                    onClick={() => void send(false)}
                  >
                    {last ? "Continue" : "Next"}
                  </AomiButton>
                </div>
              )}
            </div>
          </Fold>
        </div>
      </m.section>
      {present && composer?.(reply && { ...reply, isDisabled: busy })}
    </>
  );
}
