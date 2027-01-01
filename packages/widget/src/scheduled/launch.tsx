"use client";

import { Notice } from "@/ui/aomi/notice";
import { useCallback, useRef, useState } from "react";
import {
  type ScheduledThreadView,
  type Workflow,
  type WorkflowBinding,
  type WorkflowEntry,
  type WorkflowRun,
  type WorkflowSchedule,
  walletRef,
} from "@aomi-labs/client";
import { useAomi } from "@/account/transport";
import { FlaskIcon, LightningIcon, ShieldCheckIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { Fact, Facts } from "@/ui/aomi/fact";
import { Segmented } from "@/ui/aomi/segmented";
import { TellsYou } from "@/account/connections/alerts-row";
import { type Ask, workflowError } from "./ask";
import { useNetworkOptions } from "@/controls/network-options";
import { type ChosenToken, validDeployment } from "./assets";
import {
  ConditionProgram,
  Dialog,
  Disclosure,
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
  runKind,
  runOf,
  runTitle,
} from "./model";
import {
  asksUntilAnswered,
  PackageNames,
  repeats,
  TriggerIcon,
  whenCondition,
} from "./plan";
import { RunFields, SignerLabel } from "./run-details";
import {
  ScheduleFields,
  nextTrigger,
  useScheduleForm,
} from "./schedule-fields";
import { When } from "./when";

/** Schedules store a wallet's id, a form its address. */
const isWallet = (
  { id, row }: ReturnType<typeof useLaunchWallets>["wallets"][number],
  value: string,
) =>
  matchesWalletAddress(id, value) || walletRef(row.linkedWalletId!) === value;

export function Launch({
  workflow,
  run,
  previousRun,
  schedules,
  scheduled,
  close,
  back,
  ask,
  done,
}: {
  workflow: Workflow;
  run: WorkflowEntry;
  previousRun?: WorkflowRun;
  schedules: ScheduledThreadView[];
  scheduled: boolean;
  close: () => void;
  back: () => void;
  ask: Ask;
  done: (id: string) => void;
}) {
  const { workflows } = useAomi();
  const networks = useNetworkOptions();
  const { inputs, packages, can_trade: transactions } = run;
  const script = runKind(run) === "script";
  const name = runTitle(workflow.name, run.name, workflow);
  const scriptsCanSign = scheduled && transactions && script;
  const {
    wallets,
    signers: available,
    checking,
  } = useLaunchWallets(scriptsCanSign, run);
  const [tokens, setTokens] = useState<Record<string, ChosenToken>>({});
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const input of inputs) {
      const last = previousRun?.inputs[input.name];
      if (input.type === "split") initial[input.name] = "50";
      // The token picker needs a current deployment, including its decimals.
      if (!last || input.type === "token") continue;
      if (input.type === "wallet") {
        const wallet = wallets.find((w) => isWallet(w, last));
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
  const { frequency, date, time, day, repeat } = form;
  const [automatic, setAutomatic] = useState(false);
  const [review, setReview] = useState<WorkflowSchedule>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const chainFields = inputs.filter((i) => i.type === "chain");
  const chainKey = chainFields.length === 1 ? chainFields[0]?.name : undefined;
  const chain = chainKey ? (values[chainKey] ?? "") : undefined;
  const previous = schedules.filter(
    (t) =>
      t.workflow_id === workflow.id &&
      t.workflow_version === workflow.version &&
      runOf(workflow, t.workflow_run) === run &&
      t.kind === "condition" &&
      !!t.condition_program &&
      !!t.condition_summary &&
      // Its summary states the values it was written for.
      inputs.every(({ name, type }) => {
        if (!t.condition_program!.includes(name)) return true;
        const value = values[name];
        const last = t.inputs?.[name];
        return type === "wallet" && last
          ? wallets.some((w) => w.id === value && isWallet(w, last))
          : value === last;
      }),
  );
  const reuse = previous.find((t) => t.id === form.reuse?.id);
  // The new schedule asks as the one its condition comes from would.
  const asks =
    !automatic &&
    !!reuse &&
    scriptsCanSign &&
    asksUntilAnswered({ ...reuse, permission: "ask" });
  const sources = inputs.filter((i) => i.role === "source");
  const signers = available.filter((w) =>
    sources.every((i) => values[i.name] === w.row.address),
  );
  const [signer, setSigner] = useState("");
  const delegated = signers.find(
    (w) => w.id === review?.automatic_signer && w.id !== w.row.address,
  );
  const setInputValue = (name: string, value: string) => {
    const next = { ...values, [name]: value };
    // A symbol on the old network must not authorize its namesake on the new one.
    if (name === chainKey && value !== chain) {
      for (const field of inputs)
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
  function bindingError() {
    for (const input of inputs) {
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
    if (automatic && !signers.some((w) => w.id === signer))
      return "Choose an agent wallet with Instant enabled.";
  }
  function prepare(test = false) {
    if (busy) return;
    setError("");
    if (
      inputs.some(
        (i) => !Object.hasOwn(values, i.name) || !values[i.name].trim(),
      )
    )
      return setError("Complete each input.");
    if (
      inputs.some(
        (i) =>
          (i.type === "amount" || i.type === "number") &&
          !/^\d+(?:\.\d+)?$/.test(values[i.name]),
      )
    )
      return setError("Enter a decimal number.");
    if (inputs.some((i) => i.type === "amount" && Number(values[i.name]) <= 0))
      return setError("Enter an amount above zero.");
    const hint = issues.current.values().next().value;
    if (hint) return setError(hint);
    const issue = bindingError();
    if (issue) return setError(issue);
    const binding = {
      version: workflow.version,
      run: run.name,
      inputs: values,
      ...(automatic && { automatic_signer: signer }),
    };
    if (!scheduled) return void submit(binding, test);
    if (reuse)
      return setReview({
        ...binding,
        condition: {
          program: reuse.condition_program!,
          summary: reuse.condition_summary!,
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
    const issue = bindingError();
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
          ? await workflows.schedules.create(workflow.id, request)
          : await workflows.run(workflow.id, {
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
  const title = review ? "Review schedule" : scheduled ? "New schedule" : name;
  const primary = review
    ? automatic
      ? "Enable and save"
      : "Save schedule"
    : scheduled
      ? "Review"
      : transactions
        ? "Prepare transactions"
        : "Run report";
  return (
    <Dialog
      title={title}
      depth={review ? 2 : 1}
      description={
        scheduled
          ? name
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
          {!scheduled && script && transactions && (
            <AomiButton disabled={busy} onClick={() => prepare(true)}>
              <FlaskIcon size={15} />
              Test only
            </AomiButton>
          )}
          <AomiButton
            variant="primary"
            busy={busy}
            onClick={review ? () => void submit(review) : () => prepare()}
          >
            {primary}
          </AomiButton>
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
                <Statement detail={repeats(review.condition.recurring, asks)}>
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
              inputs={inputs}
              tokens={tokens}
              detailed
            />
            {packages.length > 0 && (
              <Fact label={packages.length === 1 ? "Package" : "Packages"}>
                <PackageNames ids={packages} />
              </Fact>
            )}
            {review.automatic_signer && (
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
                  <SignerLabel address={review.automatic_signer} />
                )}
              </Fact>
            )}
            {transactions && (
              <Fact label="Signing">
                {permissionLabel(review.automatic_signer ? "automatic" : "ask")}
              </Fact>
            )}
            <TellsYou />
          </Facts>
          {review.automatic_signer && (
            <p className="type-row flex gap-2">
              <LightningIcon className="mt-0.5 size-4 shrink-0" />
              Runs without asking. Wallet rules still apply.
            </p>
          )}
          <p className="text-aomi-muted empty:hidden">
            {review.automatic_signer
              ? "Saving enables future runs. Nothing is sent now."
              : transactions &&
                askFirst(run) + " Nothing is sent until you sign."}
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
                form={{ ...form, reuse }}
                asks={asks}
                previous={previous}
                compose={() => ask(`Run “${name}” on a condition with`)}
              />
            </section>
          )}
          {inputs.length > 0 && (
            <section
              className={cn(
                "flex flex-col gap-3",
                scheduled && "border-aomi-border border-t pt-4",
              )}
            >
              <InputFields
                scheduled={scheduled}
                onIssue={onIssue}
                inputs={inputs}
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
                  value={automatic ? "automatic" : "ask"}
                  onChange={(v) => {
                    setAutomatic(v === "automatic");
                    setError("");
                  }}
                  options={[
                    { value: "ask", label: "Ask" },
                    {
                      value: "automatic",
                      label: "Instant",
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
                    : askFirst(run)}
              </p>
            </section>
          )}
          {!scheduled &&
            !inputs.length &&
            (run.about || workflow.description) && (
              <p>{run.about || workflow.description}</p>
            )}
        </>
      )}
      {error && <Notice>{error}</Notice>}
    </Dialog>
  );
}
