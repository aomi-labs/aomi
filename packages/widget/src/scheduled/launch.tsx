"use client";

import { useState, type ReactNode } from "react";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import {
  shortAddress,
  tokenChainLabel,
  type Workflow,
  type WorkflowBinding,
  type ScheduledThreadView,
  type WorkflowSchedule,
} from "@aomi-labs/client";
import { agentWalletsQuery } from "@/account/account-queries";
import { walletPickerItems } from "@/composer/capability-composer/catalog";
import {
  TokenField,
  type ChosenToken,
  useWorkflowNetworks,
  validDeployment,
} from "./assets";
import {
  ChatCircleIcon,
  StackIcon,
  WalletIcon,
  EyeIcon,
  FlowArrowIcon,
  ClockIcon,
  LightningIcon,
  ShieldCheckIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { PillDropdown } from "@/ui/aomi/pill-dropdown";
import { Segmented } from "@/ui/aomi/segmented";
import { FormField as Field, fieldClass } from "@/ui/aomi/form-field";
import { EntityPicker } from "@/ui/aomi/entity-picker";
import { BrandMark } from "@/account/account-management/controls";
import {
  savedBrand,
  walletName,
} from "@/account/account-management/wallet-model";
import { inputLabel } from "./inputs";
import { useAomiWalletKit } from "@/wallet/context";
import {
  ConditionProgram,
  Dialog,
  Mark,
  workflowError,
  type Ask,
} from "./workflows";
import { localTime, permissionLabel } from "./model";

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

type Networks = ReturnType<typeof useWorkflowNetworks>;
type Permission = WorkflowBinding["permission"];

function useScheduleForm() {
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

/** Input choices and signing authorization are independent. */
function useLaunchWallets(scriptsCanSign: boolean) {
  const { account } = useAomiRuntime();
  const kit = useAomiWalletKit();
  const rows = kit.wallets.filter((w) => w.linked && w.linkedWalletId);
  const wallets = rows.flatMap((row) => {
    const [item] = walletPickerItems([row]);
    return item
      ? [
          {
            id: row.address,
            label: item.label,
            leading: (
              <BrandMark
                brand={walletName(savedBrand(row))}
                size={16}
                box={16}
              />
            ),
            detail: shortAddress(row.address),
            keywords: row.address,
            row,
          },
        ]
      : [];
  });
  const checkAccess =
    scriptsCanSign && rows.some((row) => row.kind === "agent");
  const access = useDisplayQuery({
    ...agentWalletsQuery({ account }),
    enabled: checkAccess,
    staleTime: 0,
  });
  const signers =
    !checkAccess ||
    access.isError ||
    access.isFetching ||
    access.data?.pause_all
      ? []
      : wallets.filter(
          ({ row }) =>
            row.kind === "agent" &&
            access.data?.wallets.some(
              (w) =>
                !w.paused &&
                !w.archived_at &&
                w.connections.some(
                  (c) => c.key === "portal" && c.ask_mode === "instant",
                ) &&
                w.addresses.some(
                  (a) => a.wallet_id === "w_" + row.linkedWalletId,
                ),
            ),
        );
  return { wallets, signers, checking: checkAccess && access.isFetching };
}
type Wallets = ReturnType<typeof useLaunchWallets>["wallets"];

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
  const networks = useWorkflowNetworks();
  const [tokens, setTokens] = useState<Record<string, ChosenToken>>({});
  const [values, setValues] = useState<Record<string, string>>({});
  const form = useScheduleForm();
  const { trigger, frequency, date, time, day, reuse, repeat } = form;
  const [mode, setMode] = useState<Permission>("read");
  const [review, setReview] = useState<WorkflowBinding | WorkflowSchedule>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const chainFields = workflow.inputs.filter((i) => i.type === "chain");
  const chainKey = chainFields.length === 1 ? chainFields[0]?.name : undefined;
  const chain = chainKey ? (values[chainKey] ?? "") : undefined;
  const scriptsCanSign = scheduled && workflow.kind === "script";
  const byCondition = scheduled && trigger === "Condition";
  const compose = byCondition && !reuse?.condition_program;
  const previous = schedules.filter(
    (t) =>
      t.workflow_id === workflow.id &&
      t.workflow_version === workflow.version &&
      t.kind === "condition" &&
      !!t.condition_program,
  );
  const { wallets, signers, checking } = useLaunchWallets(scriptsCanSign);
  const [signer, setSigner] = useState("");
  function composeCondition() {
    ask(
      "Compose a read-only condition in TypeScript using live reads for workflow " +
        workflow.id +
        " (version " +
        workflow.version +
        "). Ask for missing inputs and show me the program before scheduling. Run it when ",
    );
  }
  const setInputValue = (name: string, value: string) => {
    const next = { ...values, [name]: value };
    // A symbol on the old network must not authorize its namesake on the new one.
    if (name === chainKey && value !== chain) {
      for (const field of workflow.inputs)
        if (field.type === "token") delete next[field.name];
      setTokens({});
    }
    setValues(next);
    setError("");
  };
  function bindingError(permission: Permission) {
    for (const input of workflow.inputs) {
      const value = values[input.name];
      if (input.type === "chain" && !networks.some((n) => n.id === value))
        return "Choose an available network.";
      if (
        input.type === "token" &&
        (!tokens[input.name] || !validDeployment(value, networks, chain))
      )
        return "Choose a token on an available network.";
      if (input.type === "wallet" && !wallets.some((w) => w.id === value))
        return "Choose an available wallet for " + input.name + ".";
    }
    if (permission === "automatic" && !signers.some((w) => w.id === signer))
      return "Choose an agent wallet with Instant enabled.";
  }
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
    if (
      workflow.inputs.some(
        (i) => i.type === "amount" && Number(values[i.name]) <= 0,
      )
    )
      return setError("Enter an amount above zero.");
    const issue = bindingError(mode);
    if (issue) return setError(issue);
    const binding: WorkflowBinding = {
      version: workflow.version,
      inputs: values,
      ...(mode === "automatic" && { wallet: signer }),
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
          packages: reuse.condition_packages ?? [],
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
    const issue = bindingError(review.permission);
    if (issue) return setError(issue);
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
  const primary = busy ? (
    "Submitting…"
  ) : compose && !review ? (
    <>
      <ChatCircleIcon size={16} /> Ask Aomi
    </>
  ) : !review ? (
    "Review"
  ) : !scheduled ? (
    "Run now"
  ) : mode === "automatic" ? (
    "Enable and save"
  ) : (
    "Save schedule"
  );
  const resetPermission = () => setMode("read");
  return (
    <Dialog
      title={title}
      depth={review ? 2 : 1}
      description={workflow.name}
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
            {primary}
          </AomiButton>
        </>
      }
    >
      {review ? (
        <ReviewSummary
          review={review}
          wallets={wallets}
          workflow={workflow}
          frequency={frequency}
          tokens={tokens}
        />
      ) : (
        <>
          {scheduled && (
            <section className="flex flex-col gap-3">
              <h3>When to run</h3>
              <ScheduleFields
                form={form}
                previous={previous}
                resetPermission={resetPermission}
                clearError={() => setError("")}
              />
            </section>
          )}
          {!compose && (
            <>
              {workflow.inputs.length > 0 && (
                <section
                  className={cn(
                    "flex flex-col gap-3",
                    scheduled && "border-aomi-border border-t pt-4",
                  )}
                >
                  <h3>Inputs</h3>
                  <InputFields
                    workflow={workflow}
                    values={values}
                    wallets={wallets}
                    networks={networks}
                    chain={chain}
                    tokens={tokens}
                    onInput={setInputValue}
                    onToken={(name, value, symbol) => {
                      setTokens({ ...tokens, [name]: symbol });
                      setInputValue(name, value);
                    }}
                  />
                </section>
              )}
              <section
                className={cn(
                  "flex flex-col gap-3",
                  (scheduled || workflow.inputs.length > 0) &&
                    "border-aomi-border border-t pt-4",
                )}
              >
                <h3>Transactions</h3>
                <PermissionField
                  mode={mode}
                  setMode={setMode}
                  automatic={signers.length > 0}
                  scriptsCanSign={scriptsCanSign}
                  checking={checking}
                />
                {mode === "automatic" && (
                  <WalletField
                    label="Signing wallet"
                    wallets={signers}
                    value={signer}
                    onChange={(value) => {
                      setSigner(value);
                      setError("");
                    }}
                  />
                )}
              </section>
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

function walletSummary(value: string, wallets: Wallets) {
  const wallet = wallets.find((w) => w.id === value);
  return (
    <span title={value} className="inline-flex items-center gap-1.5">
      {wallet?.leading}
      {wallet?.label} {shortAddress(value)}
    </span>
  );
}

function ReviewSummary({
  review,
  wallets,
  workflow,
  frequency,
  tokens,
}: {
  review: WorkflowBinding | WorkflowSchedule;
  wallets: Wallets;
  workflow: Workflow;
  frequency: Frequency;
  tokens: Record<string, ChosenToken>;
}) {
  return (
    <>
      <div className="border-aomi-border rounded-card divide-aomi-border grid grid-cols-1 divide-y border px-3.5 [&>div]:py-3">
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
        {workflow.inputs.map((i) => {
          const value = review.inputs[i.name];
          return (
            <Pair
              key={i.name}
              name={inputLabel(i.name)}
              value={
                i.type === "token" ? (
                  <>
                    {tokens[i.name]?.symbol} ·{" "}
                    {tokenChainLabel(value.split("/")[0])}
                    <span className="type-address text-aomi-muted block font-normal">
                      {value}
                    </span>
                  </>
                ) : i.type === "wallet" ? (
                  walletSummary(value, wallets)
                ) : i.type === "chain" ? (
                  tokenChainLabel(value)
                ) : (
                  value
                )
              }
            />
          );
        })}
        {review.permission === "automatic" && review.wallet && (
          <Pair
            name="Signing wallet"
            value={walletSummary(review.wallet, wallets)}
          />
        )}
        <Pair name="Permission" value={permissionLabel(review.permission)} />
      </div>
      {review.permission === "automatic" && (
        <p className="type-row flex gap-2">
          <LightningIcon className="mt-0.5 size-4 shrink-0" />
          Allow this version and inputs to run without asking when your agent
          wallet allows Instant. Wallet Rules still apply at signing.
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
  );
}

function ScheduleFields({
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

function InputFields({
  workflow,
  values,
  wallets,
  networks,
  chain,
  tokens,
  onInput,
  onToken,
}: {
  workflow: Workflow;
  values: Record<string, string>;
  wallets: Wallets;
  networks: Networks;
  chain?: string;
  tokens: Record<string, ChosenToken>;
  onInput: (name: string, value: string) => void;
  onToken: (name: string, value: string, symbol: ChosenToken) => void;
}) {
  return (
    <div className="grid gap-3">
      {workflow.inputs.map((i) => (
        <div key={i.name} className="min-w-0">
          {i.type === "wallet" && !wallets.length ? (
            <p className="type-meta">Link a wallet to use {i.name}.</p>
          ) : i.type === "wallet" ? (
            <WalletField
              label={i.name}
              wallets={wallets}
              value={values[i.name] ?? ""}
              onChange={(v) => onInput(i.name, v)}
            />
          ) : i.type === "token" ? (
            <>
              <div className="type-meta text-aomi-muted mb-1.5">
                {inputLabel(i.name)}
              </div>
              <TokenField
                name={i.name}
                chain={chain}
                networks={networks}
                selected={tokens[i.name]}
                value={values[i.name] ?? ""}
                onChange={(v, symbol) => onToken(i.name, v, symbol)}
              />
            </>
          ) : i.type === "chain" ? (
            <>
              <div className="type-meta text-aomi-muted mb-1.5">
                {inputLabel(i.name)}
              </div>
              <EntityPicker
                name={i.name}
                label="chains"
                icon={<StackIcon size={16} />}
                placeholder="Choose network"
                options={networks}
                value={values[i.name] ?? ""}
                onChange={(v) => onInput(i.name, v)}
              />
            </>
          ) : (
            <Field label={inputLabel(i.name)}>
              <input
                className={fieldClass}
                value={values[i.name] ?? ""}
                aria-label={i.name}
                inputMode={i.type === "text" ? "text" : "decimal"}
                onChange={(e) => onInput(i.name, e.target.value)}
              />
            </Field>
          )}
        </div>
      ))}
    </div>
  );
}

function WalletField({
  label,
  wallets,
  value,
  onChange,
}: {
  label: string;
  wallets: Wallets;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="type-meta text-aomi-muted">{inputLabel(label)}</div>
      <EntityPicker
        name={label}
        label="wallets"
        options={wallets}
        icon={<WalletIcon size={16} />}
        placeholder="Choose wallet"
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

function PermissionField({
  mode,
  setMode,
  automatic,
  scriptsCanSign,
  checking,
}: {
  mode: Permission;
  setMode: (mode: Permission) => void;
  automatic: boolean;
  scriptsCanSign: boolean;
  checking: boolean;
}) {
  function hint() {
    if (mode === "ask") return "You review any action before it is sent.";
    if (checking) return "Checking agent wallet access…";
    if (scriptsCanSign && !automatic)
      return "Automatic requires an agent wallet with Instant enabled for Aomi.";
    if (mode === "automatic")
      return "Only this wallet can sign. Its Rules still apply.";
    return "No transactions will be signed.";
  }
  return (
    <>
      <Segmented
        label="Permission"
        value={mode}
        onChange={setMode}
        fullWidth
        options={[
          {
            value: "read",
            label: (
              <>
                <EyeIcon className="mr-1.5 size-4 max-sm:hidden" />
                Read only
              </>
            ),
          },
          {
            value: "ask",
            label: (
              <>
                <ShieldCheckIcon className="mr-1.5 size-4 max-sm:hidden" />
                Ask first
              </>
            ),
          },
          ...(scriptsCanSign
            ? [
                {
                  value: "automatic" as const,
                  label: (
                    <>
                      <LightningIcon className="mr-1.5 size-4 max-sm:hidden" />
                      Automatic
                    </>
                  ),
                  disabled: !automatic,
                },
              ]
            : []),
        ]}
      />
      <p className="type-meta text-aomi-muted flex items-center gap-2">
        <ShieldCheckIcon size={15} />
        {hint()}
      </p>
    </>
  );
}

export function Pair({ name, value }: { name: string; value: ReactNode }) {
  return (
    <div className="type-row flex min-w-0 items-start justify-between gap-3 [overflow-wrap:anywhere]">
      <span className="text-aomi-muted max-w-[48%] shrink-0">{name}</span>
      <span className="min-w-0 text-right font-medium">{value}</span>
    </div>
  );
}
