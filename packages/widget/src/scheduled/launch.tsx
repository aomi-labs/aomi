"use client";

import { useCallback, useRef, useState } from "react";
import {
  type ScheduledThreadView,
  type Workflow,
  type WorkflowBinding,
  type WorkflowRun,
  type WorkflowSchedule,
} from "@aomi-labs/client";
import { useAomiRuntime } from "@aomi-labs/react";
import { ChatCircleIcon, FlaskIcon, ShieldCheckIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { Segmented } from "@/ui/aomi/segmented";
import { type Ask, workflowError } from "./ask";
import {
  type ChosenToken,
  useWorkflowNetworks,
  validDeployment,
} from "./assets";
import { Dialog } from "./dialog";
import { InputFields, WalletField, useLaunchWallets } from "./launch-inputs";
import { ReviewSummary } from "./launch-review";
import { Mark } from "./mark";
import { matchesWalletAddress } from "./model";
import { sources } from "./receipt";
import {
  ScheduleFields,
  nextTrigger,
  useScheduleForm,
} from "./schedule-fields";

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
  } = useLaunchWallets(scriptsCanSign);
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
            "w_" + w.row.linkedWalletId === last,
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
  const { trigger, frequency, date, time, day, reuse, repeat } = form;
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
  const byCondition = scheduled && trigger === "Condition";
  const compose = byCondition && !reuse?.condition_program;
  const previous = schedules.filter(
    (t) =>
      t.workflow_id === workflow.id &&
      t.workflow_version === workflow.version &&
      t.kind === "condition" &&
      !!t.condition_program,
  );
  const sources = workflow.inputs.filter((i) => i.role === "source");
  const signers = available.filter((w) =>
    sources.every((i) => values[i.name] === w.id),
  );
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
      if ("condition" in binding || "trigger_at" in binding) {
        const { id } = await account.scheduleWorkflow(workflow.id, binding);
        done(id);
      } else {
        const key = JSON.stringify([workflow.id, binding, test]);
        if (launch.current?.key !== key)
          launch.current = { key, id: crypto.randomUUID() };
        const { id } = await account.runWorkflow(workflow.id, {
          ...binding,
          request_id: launch.current.id,
          ...(test && { test }),
        });
        done(id);
      }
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
  const primary = busy ? (
    scheduled ? (
      "Saving…"
    ) : (
      "Starting…"
    )
  ) : compose && !review ? (
    <>
      <ChatCircleIcon size={16} /> Ask Aomi
    </>
  ) : review ? (
    automatic ? (
      "Enable and save"
    ) : (
      "Save schedule"
    )
  ) : scheduled ? (
    "Review"
  ) : transactions ? (
    "Prepare transactions"
  ) : (
    "Run report"
  );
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
              onClick={
                review
                  ? () => void submit(review)
                  : compose
                    ? composeCondition
                    : () => prepare()
              }
            >
              {primary}
            </AomiButton>
          </span>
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
                  <h3>Signing</h3>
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
                        : "Open each reminder to prepare and review the transactions."}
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
