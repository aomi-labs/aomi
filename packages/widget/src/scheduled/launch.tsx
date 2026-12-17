"use client";

import { useState } from "react";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import {
  shortAddress,
  type Workflow,
  type WorkflowBinding,
  type ScheduledThreadView,
  type WorkflowSchedule,
} from "@aomi-labs/client";
import { agentWalletsQuery } from "@/account/account-queries";
import { walletPickerItems } from "@/composer/capability-composer/catalog";
import { TokenRowBody } from "@/composer/capability-composer/picker";
import { useTokenSearch } from "@/composer/capability-composer/tokens";
import {
  CaretDownIcon,
  FlowArrowIcon,
  ClockIcon,
  LightningIcon,
  ShieldCheckIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { PillDropdown } from "@/ui/aomi/pill-dropdown";
import { Segmented } from "@/ui/aomi/segmented";
import { AomiMark } from "@/ui/aomi-mark";
import { Popover, PopoverTrigger, PopoverContent } from "@/ui/popover";
import { useAomiWalletKit } from "@/wallet/context";
import {
  ConditionProgram,
  Dialog,
  Field,
  Mark,
  fieldClass,
  workflowError,
  type Ask,
} from "./workflows";
import { localTime } from "./model";

const selectClass = "rounded-control type-row h-10 w-full justify-between px-3";
function TokenField({
  name,
  value,
  onChange,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, query] = useState("");
  const results = useTokenSearch(open ? search : null, undefined);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(fieldClass, "flex items-center justify-between")}
        aria-label={name}
      >
        <span className="truncate">{value || "Select token"}</span>
        <CaretDownIcon size={14} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-80 max-w-[80vw] overflow-auto p-1.5"
      >
        <input
          className={fieldClass}
          value={search}
          aria-label="Search tokens"
          onChange={(e) => query(e.target.value)}
          placeholder="Search tokens"
        />
        {results.status === "loading" ? (
          <p className="type-meta p-2">Finding tokens…</p>
        ) : results.items.length ? (
          results.items.map((item) => (
            <button
              key={item.key}
              type="button"
              className="aomi-menu-row flex w-full items-center gap-1 p-2"
              onClick={() => {
                onChange(item.label);
                setOpen(false);
              }}
            >
              <TokenRowBody item={item} token={item.token!} />
            </button>
          ))
        ) : (
          <p className="type-meta text-aomi-muted p-2">
            {results.status === "failed"
              ? "Couldn’t load tokens."
              : "No matching tokens."}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

type Frequency = "Once" | "Daily" | "Weekly";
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
export function Launch({
  workflow,
  schedules,
  scheduled,
  close,
  back,
  ask,
  done,
}: {
  workflow: Workflow;
  schedules: ScheduledThreadView[];
  scheduled: boolean;
  close: () => void;
  back: () => void;
  ask: Ask;
  done: (id: string) => void;
}) {
  const { account } = useAomiRuntime();
  const kit = useAomiWalletKit();
  const [values, setValues] = useState<Record<string, string>>({});
  const [trigger, setTrigger] = useState<"Time" | "Condition">("Time");
  const [frequency, setFrequency] = useState<Frequency>("Daily");
  const [date, setDate] = useState(""),
    [time, setTime] = useState("08:00"),
    [day, setDay] = useState(1);
  const [reuse, setReuse] = useState<ScheduledThreadView>();
  const [repeat, setRepeat] = useState<"Once" | "Recurring">("Once");
  const [mode, setMode] = useState<WorkflowBinding["permission"]>("read");
  const [review, setReview] = useState<WorkflowBinding | WorkflowSchedule>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const byCondition = scheduled && trigger === "Condition";
  const compose = byCondition && !reuse?.condition_program;
  const previous = schedules.filter(
    (t) =>
      t.workflow_id === workflow.id &&
      t.workflow_version === workflow.version &&
      t.kind === "condition" &&
      !!t.condition_program,
  );
  function composeCondition() {
    ask(
      "Compose a read-only condition program using live reads for workflow " +
        workflow.id +
        " (version " +
        workflow.version +
        "). Ask for missing inputs and show me the program before scheduling. Run it when ",
    );
  }
  const rows = kit.wallets.filter((w) => w.linked && w.linkedWalletId);
  const wallets = rows.flatMap((row) => {
    const [item] = walletPickerItems([row]);
    return item
      ? [
          {
            id: row.address,
            label: item.label,
            leading: <item.Icon className="size-4" />,
            count: shortAddress(row.address),
            row,
          },
        ]
      : [];
  });
  const walletKey = workflow.inputs.find((i) => i.type === "wallet")?.name;
  const selected = wallets.find((w) => w.id === values[walletKey ?? ""]);
  const agent =
    scheduled &&
    selected?.row.kind === "agent" &&
    selected.row.capability !== "read"
      ? selected.row
      : undefined;
  const access = useDisplayQuery({
    ...agentWalletsQuery({ account }),
    enabled: !!agent,
    staleTime: 0,
  });
  const automatic =
    !!agent &&
    !access.isError &&
    !access.data?.pause_all &&
    access.data?.wallets.some(
      (w) =>
        !w.paused &&
        !w.archived_at &&
        w.addresses.some(
          (a) =>
            a.wallet_id === "w_" + agent.linkedWalletId ||
            a.address === agent.address,
        ) &&
        w.connections.some(
          (c) => c.key === "portal" && c.ask_mode === "instant",
        ),
    );
  const setInputValue = (name: string, value: string) => {
    setValues({ ...values, [name]: value });
    if (name === walletKey) setMode("read");
  };
  function prepare() {
    setError("");
    if (
      workflow.inputs.some(
        (i) => !Object.hasOwn(values, i.name) || !values[i.name].trim(),
      )
    )
      return setError("Complete each input.");
    if (
      workflow.inputs.some(
        (i) =>
          (i.type === "amount" || i.type === "number") &&
          !/^\d+(?:\.\d+)?$/.test(values[i.name]),
      )
    )
      return setError("Enter a decimal number.");
    if (walletKey && !selected) return setError("Select an available wallet.");
    if (
      workflow.inputs.some(
        (i) => i.type === "wallet" && values[i.name] !== selected?.id,
      )
    )
      return setError("Use the same wallet for all wallet inputs.");
    if (mode === "automatic" && !automatic)
      return setError("Choose an agent wallet with Instant enabled.");
    const binding: WorkflowBinding = {
      version: workflow.version,
      inputs: values,
      wallet: selected?.id,
      permission: mode,
    };
    if (!scheduled) return setReview(binding);
    if (byCondition) {
      if (!reuse?.condition_program)
        return setError("Choose a condition first.");
      return setReview({
        ...binding,
        condition: {
          program: reuse.condition_program,
          recurring: repeat === "Recurring",
        },
      });
    }
    try {
      setReview({
        ...binding,
        trigger_at: nextTrigger(frequency, date, time, day, new Date()),
        recurrence_seconds:
          frequency === "Daily"
            ? 86400
            : frequency === "Weekly"
              ? 604800
              : undefined,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function submit() {
    if (!review || busy) return;
    if (walletKey && (!selected || review.wallet !== selected.id))
      return setError("Select an available wallet.");
    if (review.permission === "automatic" && !automatic)
      return setError("The selected wallet cannot run automatically.");
    setBusy(true);
    setError("");
    try {
      const result =
        "condition" in review || "trigger_at" in review
          ? await account.scheduleWorkflow(workflow.id, review)
          : await account.runWorkflow(workflow.id, review);
      done(result.id);
    } catch (e) {
      setError(workflowError(e));
    } finally {
      setBusy(false);
    }
  }
  const title = review
    ? scheduled
      ? "Review schedule"
      : "Review run"
    : scheduled
      ? "New schedule"
      : "Run now";
  return (
    <Dialog
      title={title}
      description={workflow.name + " · v" + workflow.version}
      leading={<Mark name={workflow.name} />}
      close={close}
      actions={
        <>
          <AomiButton
            disabled={busy}
            onClick={() => {
              setError("");
              if (review) setReview(undefined);
              else back();
            }}
          >
            {review ? "Edit" : "Back"}
          </AomiButton>
          <AomiButton
            variant="primary"
            disabled={busy}
            onClick={review ? submit : compose ? composeCondition : prepare}
          >
            {busy ? (
              "Submitting…"
            ) : compose && !review ? (
              <>
                <AomiMark size={16} /> Compose with Aomi
              </>
            ) : !review ? (
              "Review"
            ) : !scheduled ? (
              "Run now"
            ) : mode === "automatic" ? (
              "Enable and save"
            ) : (
              "Save schedule"
            )}
          </AomiButton>
        </>
      }
    >
      {review ? (
        <>
          <div className="bg-aomi-surface-2 rounded-card grid gap-2 p-4">
            {"trigger_at" in review && review.trigger_at != null && (
              <>
                <Pair name="Trigger" value="Time" />
                <Pair name="Starts" value={localTime(review.trigger_at)} />
                <Pair name="Frequency" value={frequency} />
              </>
            )}
            {"condition" in review && review.condition && (
              <>
                <Pair name="Trigger" value="Condition" />
                <Pair
                  name="Frequency"
                  value={review.condition.recurring ? "Recurring" : "Once"}
                />
              </>
            )}
            {workflow.inputs.map((i) => (
              <Pair key={i.name} name={i.name} value={values[i.name]} />
            ))}
            <Pair
              name="Permission"
              value={
                review.permission === "automatic"
                  ? "Automatic"
                  : review.permission === "ask"
                    ? "Ask first"
                    : "Read only"
              }
            />
          </div>
          {review.permission === "automatic" && (
            <p className="type-row flex gap-2">
              <LightningIcon className="mt-0.5 size-4 shrink-0" />
              Allow this version and inputs to run without asking when your
              agent wallet allows Instant. Wallet Rules still apply at signing.
            </p>
          )}
          {"condition" in review && review.condition && (
            <>
              <ConditionProgram program={review.condition.program} />
              <p className="type-meta text-aomi-muted">
                This creates a separate schedule. The original schedule stays
                unchanged.
              </p>
            </>
          )}
          <p className="type-meta text-aomi-muted">
            Follow progress in Runs. Each execution is isolated from chat.
          </p>
        </>
      ) : (
        <>
          {scheduled && (
            <>
              <Segmented
                label="Run when"
                fullWidth
                value={trigger}
                onChange={(next) => {
                  setTrigger(next);
                  setMode("read");
                  setError("");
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
              {byCondition ? (
                reuse?.condition_program ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-medium">Read-only condition</span>
                      <AomiButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setReuse(undefined);
                          setMode("read");
                          setError("");
                        }}
                      >
                        Change
                      </AomiButton>
                    </div>
                    <ConditionProgram program={reuse.condition_program} />
                    <Segmented
                      label="Repeat"
                      fullWidth
                      value={repeat}
                      onChange={setRepeat}
                      options={[
                        { value: "Once", label: "Once" },
                        { value: "Recurring", label: "Recurring" },
                      ]}
                    />
                    <p className="type-meta text-aomi-muted">
                      {repeat === "Once"
                        ? "Runs the first time the check returns true."
                        : "Runs when the check first returns true. It must return false before it can trigger again."}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-aomi-muted">
                      Describe what to check in chat. Aomi can read live
                      balances, loan health or other on-chain data and show you
                      the condition before scheduling.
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
                              setReuse(t);
                              setRepeat(
                                t.condition_recurring ? "Recurring" : "Once",
                              );
                              setMode("read");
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
                            <span className="type-meta font-medium">
                              Use condition
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )
              ) : (
                <>
                  <Segmented
                    fullWidth
                    label="Repeat"
                    value={frequency}
                    onChange={setFrequency}
                    options={["Once", "Daily", "Weekly"].map((f) => ({
                      value: f as Frequency,
                      label: f,
                    }))}
                  />
                  <div className="flex gap-3">
                    {frequency === "Once" && (
                      <Field label="Date">
                        <input
                          className={fieldClass}
                          type="date"
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                        />
                      </Field>
                    )}
                    {frequency === "Weekly" && (
                      <PillDropdown
                        label="Day of week"
                        className="rounded-control mt-6 h-10"
                        value={String(day)}
                        options={days.map((label, i) => ({
                          label,
                          id: String(i),
                        }))}
                        onChange={(id) => setDay(Number(id))}
                      />
                    )}
                    <Field label="Local time">
                      <input
                        className={fieldClass}
                        type="time"
                        value={time}
                        onChange={(e) => setTime(e.target.value)}
                      />
                    </Field>
                  </div>
                  {frequency !== "Once" && (
                    <p className="type-meta text-aomi-muted">
                      Repeats every{" "}
                      {frequency === "Daily" ? "24 hours" : "7 days"}. Local
                      time may shift with daylight saving.
                    </p>
                  )}
                </>
              )}
            </>
          )}
          {!compose && (
            <>
              {" "}
              {workflow.inputs.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {workflow.inputs.map((i) => (
                    <div
                      key={i.name}
                      className={cn(
                        "min-w-0",
                        i.type === "wallet" && "sm:col-span-2",
                      )}
                    >
                      {i.type === "wallet" ? (
                        <>
                          <div className="type-meta text-aomi-muted mb-1.5">
                            {i.name}
                          </div>
                          {wallets.length ? (
                            <PillDropdown
                              label={i.name}
                              className={selectClass}
                              options={wallets}
                              value={values[i.name] ?? ""}
                              trigger={(() => {
                                const w = wallets.find(
                                  (w) => w.id === values[i.name],
                                );
                                return w ? (
                                  <span className="flex min-w-0 items-center gap-2">
                                    {w.leading}
                                    <span className="truncate">{w.label}</span>
                                    <span className="type-meta text-aomi-muted">
                                      {w.count}
                                    </span>
                                  </span>
                                ) : (
                                  "Choose wallet"
                                );
                              })()}
                              onChange={(v) => setInputValue(i.name, v)}
                            />
                          ) : (
                            <p className="type-meta">
                              Link a wallet to use this workflow.
                            </p>
                          )}
                        </>
                      ) : i.type === "token" ? (
                        <>
                          <div className="type-meta text-aomi-muted mb-1.5">
                            {i.name}
                          </div>
                          <TokenField
                            name={i.name}
                            value={values[i.name] ?? ""}
                            onChange={(v) => setInputValue(i.name, v)}
                          />
                        </>
                      ) : i.type === "chain" ? (
                        <>
                          <div className="type-meta text-aomi-muted mb-1.5">
                            {i.name}
                          </div>
                          <PillDropdown
                            label={i.name}
                            className={selectClass}
                            options={(
                              kit.supportedNetworks?.evm ??
                              kit.supportedChains ??
                              []
                            ).map((c) => ({ id: String(c.id), label: c.name }))}
                            value={values[i.name] ?? "Choose network"}
                            onChange={(v) => setInputValue(i.name, v)}
                          />
                        </>
                      ) : (
                        <Field label={i.name}>
                          <input
                            className={fieldClass}
                            value={values[i.name] ?? ""}
                            inputMode={i.type === "text" ? "text" : "decimal"}
                            onChange={(e) =>
                              setInputValue(i.name, e.target.value)
                            }
                          />
                        </Field>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {walletKey ? (
                <>
                  <Segmented
                    label="Permission"
                    value={mode}
                    onChange={setMode}
                    fullWidth
                    options={[
                      { value: "read", label: "Read only" },
                      { value: "ask", label: "Ask first" },
                      ...(scheduled
                        ? [
                            {
                              value: "automatic" as const,
                              label: "Automatic",
                              disabled: !automatic,
                            },
                          ]
                        : []),
                    ]}
                  />
                  <p className="type-meta text-aomi-muted flex items-center gap-2">
                    <ShieldCheckIcon size={15} />
                    {mode === "automatic"
                      ? "Only within live wallet Rules."
                      : mode === "ask"
                        ? "You review any action before it is sent."
                        : scheduled && !automatic
                          ? "Automatic requires an active agent wallet with Instant enabled for Aomi."
                          : "No transactions will be signed."}
                  </p>
                </>
              ) : (
                <p className="type-meta text-aomi-muted">
                  Read only. Add a wallet input to prepare transactions.
                </p>
              )}
            </>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-aomi-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}

export function Pair({ name, value }: { name: string; value: string }) {
  return (
    <div className="type-row flex items-start justify-between gap-3">
      <span className="text-aomi-muted shrink-0">{name}</span>
      <span className="min-w-0 break-words text-right font-medium">
        {value}
      </span>
    </div>
  );
}
