"use client";

import { useCallback, useRef, useState } from "react";
import {
  type ScheduledThreadView,
  type Workflow,
  type WorkflowBinding,
  type WorkflowRun,
  type WorkflowSchedule,
  walletRef,
} from "@aomi-labs/client";
import { useAomiRuntime } from "@aomi-labs/react";
import { FlaskIcon, LightningIcon, ShieldCheckIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { Fact } from "@/ui/aomi/fact";
import { Segmented } from "@/ui/aomi/segmented";
import { type Ask, workflowError } from "./ask";
import {
  type ChosenToken,
  useWorkflowNetworks,
  validDeployment,
} from "./assets";
import {
  ConditionProgram,
  Dialog,
  Disclosure,
  Facts,
  Folds,
  Plan,
  PlanStep,
  Statement,
} from "./dialog";
import { InputFields, WalletField, useLaunchWallets } from "./launch-inputs";
import { Mark } from "./mark";
import {
  askFirst,
  cadence,
  matchesWalletAddress,
  permissionLabel,
} from "./model";
import { PackageNames, repeats, TriggerIcon, whenCondition } from "./plan";
import { RunFields, SignerLabel } from "./run-details";
import {
  ScheduleFields,
  nextTrigger,
  useScheduleForm,
} from "./schedule-fields";
import { When } from "./when";

type Permission = WorkflowBinding["permission"];

export function Launch({
  workflow,
  previousRun,
  schedules,
  scheduled,
  close,
  back,
  ask,
  done,
}: {
  workflow: Workflow;
  previousRun?: WorkflowRun;
  schedules: ScheduledThreadView[];
  scheduled: boolean;
  close: () => void;
  back: () => void;
  ask: Ask;
  done: (id: string) => void;
}) {
  const { account } = useAomiRuntime();
  const networks = useWorkflowNetworks();
  const [purpose, setPurpose] = useState<"report" | "transaction">(
    workflow.intent ?? (previousRun ? "transaction" : "report"),
  );
  const transactions = purpose === "transaction";
  const scriptsCanSign =
    scheduled && transactions && workflow.kind === "script";
  const {
    wallets,
    signers: available,
    checking,
  } = useLaunchWallets(scriptsCanSign, workflow);
  const [tokens, setTokens] = useState<Record<string, ChosenToken>>({});
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const input of workflow.inputs) {
      const last = previousRun?.inputs[input.name];
      if (input.type === "split") initial[input.name] = "50";
      // The token picker needs a current deployment, including its decimals.
      if (!last || input.type === "token") continue;
      if (input.type === "wallet") {
        const wallet = wallets.find(
          (w) =>
            matchesWalletAddress(w.id, last) ||
            walletRef(w.row.linkedWalletId!) === last,
        );
        if (wallet) initial[input.name] = wallet.id;
      } else initial[input.name] = last;
    }
    return initial;
  });
  const issues = useRef(new Map<string, string>());
  const onIssue = useCallback((name: string, issue?: string) => {
    if (issue) issues.current.set(name, issue);
    else issues.current.delete(name);
  }, []);
  const launch = useRef<{ key: string; id: string }>(undefined);
  const form = useScheduleForm();
  const { frequency, date, time, day, reuse, repeat } = form;
  const [automatic, setAutomatic] = useState(false);
  const mode: Permission = !transactions
    ? "read"
    : automatic
      ? "automatic"
      : "ask";
  const [review, setReview] = useState<WorkflowSchedule>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const chainFields = workflow.inputs.filter((i) => i.type === "chain");
  const chainKey = chainFields.length === 1 ? chainFields[0]?.name : undefined;
  const chain = chainKey ? (values[chainKey] ?? "") : undefined;
  const previous = schedules.filter(
    (t) =>
      t.workflow_id === workflow.id &&
      t.workflow_version === workflow.version &&
      t.kind === "condition" &&
      !!t.condition_program &&
      !!t.condition_summary,
  );
  const sources = workflow.inputs.filter((i) => i.role === "source");
  const signers = available.filter((w) =>
    sources.every((i) => values[i.name] === w.row.address),
  );
  const [signer, setSigner] = useState("");
  const delegated = signers.find(
    (w) => w.id === review?.wallet && w.id !== w.row.address,
  );
  const setInputValue = (name: string, value: string) => {
    const next = { ...values, [name]: value };
    // A symbol on the old network must not authorize its namesake on the new one.
    if (name === chainKey && value !== chain) {
      for (const field of workflow.inputs)
        if (field.type === "token") delete next[field.name];
      setTokens({});
    }
    if (sources.some((i) => i.name === name)) {
      setAutomatic(false);
      setSigner("");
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
  function prepare(test = false) {
    if (busy) return;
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
    const hint = issues.current.values().next().value;
    if (hint) return setError(hint);
    const issue = bindingError(mode);
    if (issue) return setError(issue);
    const binding: WorkflowBinding = {
      version: workflow.version,
      inputs: values,
      ...(mode === "automatic" && { wallet: signer }),
      permission: mode,
    };
    if (!scheduled) return void submit(binding, test);
    if (reuse)
      return setReview({
        ...binding,
        condition: {
          program: reuse.condition_program!,
          summary: reuse.condition_summary!,
          packages: reuse.condition_packages ?? [],
          recurring: repeat === "Recurring",
        },
      });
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
  async function submit(
    binding: WorkflowBinding | WorkflowSchedule,
    test = false,
  ) {
    if (busy) return;
    const issue = bindingError(binding.permission);
    if (issue) return setError(issue);
    setBusy(true);
    setError("");
    try {
      // A retry of the same request must not start or schedule it twice.
      const key = JSON.stringify([binding, test]);
      if (launch.current?.key !== key)
        launch.current = { key, id: crypto.randomUUID() };
      const request = { ...binding, request_id: launch.current.id };
      const { id } =
        "condition" in request || "trigger_at" in request
          ? await account.scheduleWorkflow(workflow.id, request)
          : await account.runWorkflow(workflow.id, {
              ...request,
              ...(test && { test }),
            });
      done(id);
    } catch (e) {
      setError(workflowError(e));
    } finally {
      setBusy(false);
    }
  }
  const title = review
    ? "Review schedule"
    : scheduled
      ? "New schedule"
      : workflow.name;
  const primary = busy
    ? scheduled
      ? "Saving…"
      : "Starting…"
    : review
      ? automatic
        ? "Enable and save"
        : "Save schedule"
      : scheduled
        ? "Review"
        : transactions
          ? "Prepare transactions"
          : "Run report";
  const resetPermission = () => setAutomatic(false);
  return (
    <Dialog
      title={title}
      depth={review ? 2 : 1}
      description={
        scheduled
          ? workflow.name
          : transactions
            ? "Review in your wallet before sending"
            : "Report · No transactions"
      }
      leading={<Mark workflow={workflow} />}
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
          <span className="ml-auto flex flex-wrap justify-end gap-2">
            {!scheduled && workflow.kind === "script" && transactions && (
              <AomiButton disabled={busy} onClick={() => prepare(true)}>
                <FlaskIcon size={15} />
                Test only
              </AomiButton>
            )}
            <AomiButton
              variant="primary"
              disabled={busy}
              onClick={review ? () => void submit(review) : () => prepare()}
            >
              {primary}
            </AomiButton>
          </span>
        </>
      }
    >
      {review ? (
        <>
          <Plan>
            <PlanStep
              label="Starts"
              icon={
                <TriggerIcon kind={review.condition ? "condition" : "cron"} />
              }
            >
              {review.condition ? (
                <Statement detail={repeats(review.condition.recurring)}>
                  {whenCondition(review.condition.summary)}
                </Statement>
              ) : (
                <Statement
                  detail={
                    <>
                      First run <When at={review.trigger_at} inline />
                    </>
                  }
                >
                  {cadence({ recurrence_seconds: null, ...review }) ?? "Once"}
                </Statement>
              )}
            </PlanStep>
          </Plan>
          <Facts>
            <RunFields
              fields={review.inputs}
              inputs={workflow.inputs}
              tokens={tokens}
              detailed
            />
            {!!workflow.packages?.length && (
              <Fact
                label={workflow.packages.length === 1 ? "Package" : "Packages"}
              >
                <PackageNames ids={workflow.packages} />
              </Fact>
            )}
            {review.permission === "automatic" && review.wallet && (
              <Fact label="Signing wallet">
                {delegated ? (
                  <span
                    className="inline-flex items-center gap-1.5"
                    title={delegated.row.address}
                  >
                    {delegated.leading}
                    {delegated.label} {delegated.detail}
                  </span>
                ) : (
                  <SignerLabel address={review.wallet} />
                )}
              </Fact>
            )}
            {review.permission !== "read" && (
              <Fact label="Signing">{permissionLabel(review.permission)}</Fact>
            )}
          </Facts>
          {review.permission === "automatic" && (
            <p className="type-row flex gap-2">
              <LightningIcon className="mt-0.5 size-4 shrink-0" />
              Allow this version and inputs to run without asking when your
              agent wallet allows Instant. Wallet Rules still apply at signing.
            </p>
          )}
          <p className="text-aomi-muted">
            {review.permission === "ask"
              ? askFirst(workflow) + " Nothing is sent until you sign."
              : review.permission === "automatic"
                ? "Saving enables future runs. Nothing is sent now."
                : "Each report will appear in Runs."}
            {review.condition && " The original schedule stays unchanged."}
          </p>
          {review.condition && (
            <Folds>
              <Disclosure title="View code">
                <ConditionProgram program={review.condition.program} />
              </Disclosure>
            </Folds>
          )}
        </>
      ) : (
        <>
          {scheduled && (
            <section className="flex flex-col gap-3">
              <h3 className="font-medium">When to run</h3>
              <ScheduleFields
                form={form}
                previous={previous}
                compose={() =>
                  ask(`Run “${workflow.name}” on a condition with`)
                }
              />
            </section>
          )}
          {!workflow.intent && (
            <div className="grid gap-1.5">
              <span className="type-meta text-aomi-muted">
                How should this version run?
              </span>
              <Segmented
                label="Run purpose"
                value={purpose}
                fullWidth
                onChange={(next) => {
                  setPurpose(next);
                  resetPermission();
                  setError("");
                }}
                options={[
                  { value: "report", label: "Report" },
                  { value: "transaction", label: "Transactions" },
                ]}
              />
            </div>
          )}
          {workflow.inputs.length > 0 && (
            <section
              className={cn(
                "flex flex-col gap-3",
                scheduled && "border-aomi-border border-t pt-4",
              )}
            >
              <InputFields
                scheduled={scheduled}
                onIssue={onIssue}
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
          {scheduled && transactions && (
            <section className="border-aomi-border grid gap-2.5 border-t pt-4">
              <h3 className="font-medium">Signing</h3>
              {scriptsCanSign && (signers.length > 0 || automatic) && (
                <Segmented
                  label="Signing"
                  fullWidth
                  value={mode}
                  onChange={(v) => {
                    setAutomatic(v === "automatic");
                    setError("");
                  }}
                  options={[
                    { value: "ask", label: "Review each run" },
                    {
                      value: "automatic",
                      label: "Automatic",
                      disabled: !signers.length,
                    },
                  ]}
                />
              )}
              {automatic && (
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
              <p className="type-meta text-aomi-muted flex items-center gap-2">
                <ShieldCheckIcon size={15} />
                {checking
                  ? "Checking agent wallet access…"
                  : automatic
                    ? "Only this wallet can sign. Its rules still apply."
                    : askFirst(workflow)}
              </p>
            </section>
          )}
          {!scheduled && !workflow.inputs.length && (
            <p>
              {workflow.description ||
                (transactions
                  ? "Aomi will simulate the transactions before you review them."
                  : "Aomi will check the latest data and show the result here.")}
            </p>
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
