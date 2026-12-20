"use client";

import { useContext, useState, useRef, type ReactNode } from "react";
import {
  AomiApiError,
  type Workflow,
  type WorkflowDraft,
  type WorkflowInput,
  type ScheduledThreadView,
} from "@aomi-labs/client";
import { useAomiDisplayCache, useAomiRuntime } from "@aomi-labs/react";
import { requestCapabilityMention } from "@/composer/capability-composer/model";
import {
  ArrowUpRightIcon,
  BinocularsIcon,
  CaretRightIcon,
  ChatCircleIcon,
  CodeIcon,
  FileTextIcon,
  FlowArrowIcon,
  InfinityIcon,
  LockSimpleIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  PlusIcon,
  ShieldCheckIcon,
  SunIcon,
  TrashIcon,
  ArrowsLeftRightIcon,
  XIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { ConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { AomiButton } from "@/ui/aomi/button";
import { SheetPage } from "@/ui/aomi/sheet-stack";
import { FormField as Field, fieldClass } from "@/ui/aomi/form-field";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import {
  ActionsMenu,
  type MenuItem,
} from "@/account/account-management/controls";
import { InputIcon, inputLabel, instructionParts } from "./inputs";
import { Segmented } from "@/ui/aomi/segmented";
import { FieldOptions, replaceInput, dependentInput } from "./field-options";
import { PillMenu } from "@/ui/aomi/pill-dropdown";

import { SheetHeader } from "@/wallet/picker/sheet-parts";
import { ScheduledContext } from "./frame";

export function ConditionProgram({ program }: { program: string }) {
  return (
    <pre className="bg-aomi-surface-2 type-meta rounded-control max-h-52 overflow-auto p-3 font-mono break-words whitespace-pre-wrap">
      {program}
    </pre>
  );
}

export type Ask = (text?: string) => void;
export function useAskWorkflow() {
  const runtime = useAomiRuntime();
  const cache = useAomiDisplayCache();
  const { close } = useContext(ScheduledContext)!;
  const [failure, setFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  const ask = async (text?: string) => {
    if (busy) return;
    setBusy(true);
    setFailure(false);
    try {
      if (!cache?.client) throw new Error("Chat unavailable");
      const thread = await runtime.createThread();
      const id = "aomi/workflows";
      requestCapabilityMention(
        {
          kind: "package",
          id,
          thread,
          text,
          // The runtime reuses an unsent local chat. Keep its draft intact.
          replace: thread !== runtime.currentThreadId,
          tags: [
            {
              kind: "package",
              id,
              key: "package:" + id,
              label: "Workflows",
              searchText: id,
              Icon: FlowArrowIcon,
            },
          ],
        },
        cache.client,
      );
      // Close only once the chat has the request, so a failure stays visible.
      close();
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  };
  return { ask, busy, failure };
}

export function Dialog({
  title,
  description,
  leading,
  menu,
  depth = 0,
  children,
  actions,
  close,
}: {
  title: string;
  description: ReactNode;
  leading?: ReactNode;
  menu?: ReactNode;
  depth?: number;
  children: ReactNode;
  actions?: ReactNode;
  close: () => void;
}) {
  return (
    <SheetPage depth={depth}>
      <SheetHeader
        title={title}
        description={description}
        leading={leading}
        actions={menu}
        onClose={close}
      />
      <div className="type-row flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pt-1 pb-5">
        {children}
      </div>
      {actions && (
        <footer className="border-aomi-border mt-auto flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
          {actions}
        </footer>
      )}
    </SheetPage>
  );
}
export function workflowError(e: unknown) {
  if (e instanceof AomiApiError) {
    if (e.status === 409)
      return "This version has changed. Reopen the workflow to review it.";
    if (e.status === 403) return "You don’t have permission for this action.";
    if (e.status === 400 || e.status === 422)
      return "Check your inputs and wallet access. Reopen the workflow if its version has changed.";
  }
  return "Couldn’t complete the request. Check Runs and Scheduled before retrying.";
}

function markFor(title: string) {
  if (/brief|morning/i.test(title)) return SunIcon;
  if (/loan|protect/i.test(title)) return ShieldCheckIcon;
  if (/swap|sell|buy/i.test(title)) return ArrowsLeftRightIcon;
  if (/loop/i.test(title)) return InfinityIcon;
  if (/research/i.test(title)) return BinocularsIcon;
  return FlowArrowIcon;
}
export function Mark({
  name,
  accent = false,
}: {
  name: string;
  accent?: boolean;
}) {
  const Icon = markFor(name);
  return (
    <span
      className={cn(
        "rounded-control grid size-9 shrink-0 place-items-center",
        accent
          ? "bg-aomi-accent-subtle text-aomi-accent-strong"
          : "bg-aomi-surface-2 text-aomi-fg",
      )}
    >
      <Icon size={19} />
    </span>
  );
}

export function RemoveWorkflow({
  workflow,
  edit,
  onRemoved,
}: {
  workflow: Workflow;
  edit: MenuItem;
  onRemoved: () => void;
}) {
  const { account } = useAomiRuntime();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await account.removeWorkflow(
        workflow.id,
        workflow.version,
      );
      if (!result.removed) throw new Error();
      setOpen(false);
      onRemoved();
    } catch (error) {
      setError(
        error instanceof AomiApiError && error.status === 409
          ? "This workflow changed. Reopen it before removing it."
          : "Couldn’t remove the workflow. Refresh and try again.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ActionsMenu
        label="Workflow actions"
        items={[
          edit,
          {
            label: "Remove workflow",
            icon: TrashIcon,
            danger: true,
            onSelect: () => {
              setError("");
              setOpen(true);
            },
          },
        ]}
      />
      <ConfirmDialog
        title="Remove workflow?"
        description={
          <>
            Removing <strong className="break-words">{workflow.name}</strong>{" "}
            cancels its schedules. Past runs stay in Runs.
          </>
        }
        tone="danger"
        confirmLabel="Remove"
        busyLabel="Removing…"
        closeOnConfirm={false}
        open={open}
        onOpenChange={setOpen}
        busy={busy}
        onConfirm={remove}
      >
        {error && (
          <p role="alert" className="type-meta text-aomi-danger">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}

export function NewWorkflow({ ask, write }: { ask: Ask; write: () => void }) {
  return (
    <PillMenu
      label="New workflow"
      align="end"
      trigger={
        <>
          <PlusIcon size={14} />
          New workflow
        </>
      }
      className="bg-aomi-action-primary text-aomi-action-ink hover:bg-aomi-action-primary-hover data-[state=open]:bg-aomi-action-primary-hover h-8 gap-1.5 font-medium"
      contentClassName="w-[254px] p-1"
      onChange={(choice) => (choice === "agent" ? ask() : write())}
    >
      {(select) => (
        <>
          {[
            {
              id: "agent",
              icon: <ChatCircleIcon size={18} />,
              name: "Ask Aomi",
              hint: "Describe it in chat.",
            },
            {
              id: "write",
              icon: <PencilSimpleIcon size={18} />,
              name: "Write manually",
              hint: "Save plain-text instructions.",
            },
          ].map((o) => (
            <button
              type="button"
              key={o.id}
              onClick={() => select(o.id)}
              className="aomi-menu-row type-row flex w-full items-center gap-3 p-3 text-left"
            >
              {o.icon}
              <span>
                {o.name}
                <span className="type-meta text-aomi-muted block">
                  {o.hint}
                </span>
              </span>
            </button>
          ))}
        </>
      )}
    </PillMenu>
  );
}

const examples = [
  [
    "Loop a lending position",
    "Borrow, swap and resupply with a health floor.",
    "Script",
    "Create a private lending loop workflow. Ask me for the market, number of cycles, collateral and minimum health factor, then test the script.",
  ],
  [
    "Research a new token",
    "Compare liquidity, holders and available routes.",
    "Instructions",
    "Create a private token research workflow with token and network inputs. Compare liquidity, holders and available routes.",
  ],
  [
    "Protect a loan",
    "Prepare a repayment from available cash.",
    "Script",
    "Create a lending repayment workflow using the minimum of live debt, available cash and my repayment cap. Ask which position to use.",
  ],
];

function scheduleHint(tasks: ScheduledThreadView[]) {
  if (!tasks.length) return "On demand";
  const first = tasks[0];
  if (
    tasks.length === 1 &&
    first.recurrence_seconds === 86400 &&
    first.next_run_at
  )
    return (
      "Daily · " +
      new Date(first.next_run_at * 1000).toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      })
    );
  return tasks.length === 1 ? "1 schedule" : tasks.length + " schedules";
}

export function Saved({
  workflows,
  tasks,
  view,
  ask,
}: {
  workflows: Workflow[];
  tasks: ScheduledThreadView[];
  view: (item: Workflow) => void;
  ask: Ask;
}) {
  const [query, search] = useState<string | null>(null);
  const visible = workflows.filter((w) =>
    (w.name + " " + w.description)
      .toLowerCase()
      .includes(query?.trim().toLowerCase() ?? ""),
  );
  return (
    <>
      <h3 className="type-row font-medium">Start with a template</h3>
      <div className="grid gap-3 @2xl:grid-cols-3">
        {examples.map(([name, desc, kind, prompt]) => (
          <button
            type="button"
            key={name}
            onClick={() => ask(prompt)}
            className="border-aomi-border hover:bg-aomi-fill-hover rounded-card flex min-w-0 flex-col gap-3 border p-4 text-left"
          >
            <span className="type-meta text-aomi-muted flex w-full items-center gap-1">
              <Mark name={name} accent />
              <span className="ml-auto">{kind}</span>
              <ArrowUpRightIcon size={14} />
            </span>
            <span>
              <span className="type-row block font-medium">{name}</span>
              <span className="type-row text-aomi-muted mt-1 block">
                {desc}
              </span>
            </span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <h3 className="type-row shrink-0 font-medium">
          Your workflows{" "}
          <span className="text-aomi-muted ml-1">{workflows.length}</span>
        </h3>
        <ListSearch label="Search workflows" query={query} search={search} />
      </div>
      <div className="-mt-2">
        {visible.map((w) => (
          <button
            type="button"
            key={w.id}
            className={cn(
              ledgerTable.row,
              "text-aomi-fg type-row flex w-full items-center gap-3 px-1",
            )}
            onClick={() => view(w)}
          >
            <Mark name={w.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{w.name}</span>
              <span className="text-aomi-muted block truncate">
                {w.description?.trim() ||
                  (w.kind === "script" ? "Runs without an agent" : w.body)}
              </span>
            </span>
            <span className="text-aomi-muted hidden w-28 items-center gap-2 @2xl:flex">
              {w.kind === "script" ? (
                <>
                  <CodeIcon size={16} />
                  Script
                </>
              ) : (
                <>
                  <FileTextIcon size={16} />
                  Instructions
                </>
              )}
            </span>
            <span className="text-aomi-muted hidden w-24 items-center gap-2 @3xl:flex">
              <LockSimpleIcon size={15} />
              Private
            </span>
            <span className="text-aomi-muted hidden w-32 text-right @lg:block">
              {scheduleHint(
                tasks.filter(
                  (t) => t.workflow_id === w.id && !t.retired && !t.paused,
                ),
              )}
            </span>
            <CaretRightIcon size={14} />
          </button>
        ))}
        {!visible.length && (
          <p className="type-row text-aomi-muted font-normal">
            {workflows.length
              ? "No matching workflows."
              : "Create your first workflow or choose a template to get started."}
          </p>
        )}
      </div>
    </>
  );
}

const inputTypes: WorkflowInput["type"][] = [
  "wallet",
  "token",
  "chain",
  "amount",
  "choice",
  "split",
  "number",
  "text",
];
export function Write({
  initial,
  back,
  close,
  done,
}: {
  initial?: Workflow;
  back: () => void;
  close: () => void;
  done: (workflow: Workflow) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const editor = useRef<HTMLTextAreaElement>(null);
  const [insertAt, setInsertAt] = useState<number>();
  const [body, setBody] = useState(initial?.body ?? "");
  const [inputs, setInputs] = useState(initial?.inputs ?? []);
  const editing = useRef<{ inputs: WorkflowInput[]; body: string }>(undefined);
  function rename(index: number, name: string) {
    // Resolve against the original text so intermediate edits, including an
    // empty name or a temporary duplicate, cannot rebind another input.
    const from = editing.current ?? { inputs, body };
    const field = from.inputs[index]!;
    setInputs(replaceInput(from.inputs, index, { ...field, name }));
    setBody(
      instructionParts(from.body, from.inputs)
        .map(({ input, text }) =>
          input ? "$" + (input === field ? name : input.name) + text : text,
        )
        .join(""),
    );
    setError("");
  }
  function remove(index: number) {
    const field = inputs[index]!;
    const usedBy = dependentInput(inputs, field.name);
    if (usedBy)
      return setError(
        "Change the reference in " +
          inputLabel(usedBy.name) +
          " before removing " +
          inputLabel(field.name) +
          ".",
      );
    if (instructionParts(body, inputs).some((part) => part.input === field))
      return setError(
        "Remove $" + field.name + " from the instructions first.",
      );
    setError("");
    setInputs(inputs.filter((_, i) => i !== index));
    setInsertAt(undefined);
  }
  const [intent, setIntent] = useState<"report" | "transaction">(
    initial?.intent ?? "report",
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { account } = useAomiRuntime();
  const save = async () => {
    if (busy) return;
    if (inputs.length > 24) {
      setError("Use up to 24 inputs.");
      return;
    }
    if (
      inputs.some(
        (i, index) =>
          !i.name.trim() ||
          inputs.findIndex(
            (v) => v.name.trim().toLowerCase() === i.name.trim().toLowerCase(),
          ) !== index,
      )
    ) {
      setError("Give each input a unique name.");
      return;
    }
    for (const input of inputs) {
      if (input.asset === "")
        return setError("Choose the token for " + input.name + ".");
      if (input.name !== input.name.trim())
        return setError(
          "Remove spaces from the start or end of each input name.",
        );
      if (input.options) {
        const choices = new Set(
          input.options.map((o) => o.trim().toLowerCase()),
        );
        if (choices.has("") || choices.size !== input.options.length)
          return setError("Give each option a unique label.");
      }
    }
    setBusy(true);
    setError("");
    const fields: Omit<WorkflowDraft, "id" | "version"> = {
      name: name.trim(),
      body: body.trim(),
      description: body.trim().split("\n")[0].slice(0, 100),
      kind: "instructions",
      intent,
      inputs: inputs.map((i) =>
        i.options ? { ...i, options: i.options.map((o) => o.trim()) } : i,
      ),
    };
    const draft: WorkflowDraft = initial
      ? {
          ...fields,
          id: initial.id,
          version: initial.version,
          packages: initial.packages,
        }
      : fields;
    try {
      done(await account.saveWorkflow(draft));
    } catch (e) {
      setError(workflowError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      depth={initial ? 1 : 0}
      title={initial ? "Edit workflow" : "New workflow"}
      description="Instructions · Private"
      leading={<Mark name={name} />}
      close={close}
      actions={
        <>
          <AomiButton onClick={back}>Cancel</AomiButton>
          <AomiButton
            variant="primary"
            disabled={!name.trim() || !body.trim() || busy}
            onClick={save}
          >
            {busy ? "Saving…" : "Save"}
          </AomiButton>
        </>
      }
    >
      <Field label="Name">
        <input
          className={fieldClass}
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="Morning brief"
        />
      </Field>
      <Segmented
        label="Workflow purpose"
        value={intent}
        onChange={setIntent}
        fullWidth
        options={[
          { value: "report", label: "Report" },
          { value: "transaction", label: "Prepare transactions" },
        ]}
      />
      <Field label="Instructions">
        <textarea
          className={cn(fieldClass, "min-h-32 resize-y")}
          ref={editor}
          value={body}
          maxLength={8000}
          onChange={(e) => {
            const { value, selectionStart } = e.target;
            setBody(value);
            setInsertAt(
              inputs.length && value[selectionStart - 1] === "$"
                ? selectionStart
                : undefined,
            );
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && insertAt !== undefined) {
              e.preventDefault();
              e.stopPropagation();
              setInsertAt(undefined);
            }
          }}
          placeholder="Summarize my holdings and flag changes in debt."
        />
      </Field>
      {insertAt !== undefined && (
        <div
          className="aomi-menu-panel -mt-3 max-h-36 overflow-y-auto p-1"
          role="group"
          aria-label="Insert input"
        >
          {inputs.map(({ name, type }, i) => (
            <button
              type="button"
              className="aomi-menu-row flex w-full items-center gap-2 p-2"
              key={i}
              onClick={() => {
                const text = name.trim();
                setBody(body.slice(0, insertAt) + text + body.slice(insertAt));
                setInsertAt(undefined);
                requestAnimationFrame(() => {
                  editor.current?.focus();
                  editor.current?.setSelectionRange(
                    insertAt + text.length,
                    insertAt + text.length,
                  );
                });
              }}
            >
              <InputIcon type={type} />
              {inputLabel(name)}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between">
        <h3>
          Inputs{" "}
          <span className="type-meta text-aomi-muted">
            {inputs.length || "· Optional"}
          </span>
        </h3>
        <PillMenu
          align="end"
          trigger={
            <>
              <PlusIcon size={14} /> Add input
            </>
          }
          contentClassName="w-40 p-1"
          className="h-7"
          onChange={(type) => {
            const names = new Set(inputs.map((i) => i.name.toLowerCase()));
            let name = inputLabel(type);
            for (let i = 2; names.has(name.toLowerCase()); i++)
              name = inputLabel(type) + " " + i;
            setInputs([
              ...inputs,
              {
                name,
                type: type as WorkflowInput["type"],
                ...(type === "choice" && { options: ["Yes", "No"] }),
                ...(type === "split" && { options: ["", ""] }),
              },
            ]);
          }}
        >
          {(select) => (
            <>
              {inputTypes.map((t) => (
                <button
                  type="button"
                  key={t}
                  className="aomi-menu-row type-row flex w-full items-center gap-2.5 px-3 py-2 text-left"
                  onClick={() => select(t)}
                >
                  <InputIcon type={t} />
                  {inputLabel(t)}
                </button>
              ))}
            </>
          )}
        </PillMenu>
      </div>
      {inputs.length > 0 && (
        <div className="flex flex-col gap-2">
          {inputs.map((input, i) => (
            <div
              key={i}
              className="border-aomi-border rounded-control grid gap-2 border p-2"
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="bg-aomi-surface-2 rounded-chip grid size-7 shrink-0 place-items-center"
                  title={inputLabel(input.type)}
                >
                  <InputIcon type={input.type} />
                </span>
                <input
                  aria-label={"Input " + (i + 1) + " name"}
                  placeholder="Name this input"
                  className="rounded-chip min-w-0 flex-1 bg-transparent px-1 py-1"
                  maxLength={64}
                  value={input.name}
                  onFocus={() => {
                    editing.current = { inputs, body };
                  }}
                  onBlur={() => {
                    editing.current = undefined;
                  }}
                  onChange={(e) => rename(i, e.target.value)}
                />
                {input.name.trim().toLowerCase() !== input.type && (
                  <span className="type-meta text-aomi-muted">
                    {inputLabel(input.type)}
                  </span>
                )}
                <AomiButton
                  size="icon"
                  variant="ghost"
                  aria-label={"Remove " + input.name}
                  onClick={() => remove(i)}
                >
                  <XIcon size={14} />
                </AomiButton>
              </div>
              <FieldOptions
                field={input}
                fields={inputs}
                change={(next) => {
                  setError("");
                  setInputs(replaceInput(inputs, i, next));
                }}
              />
            </div>
          ))}
        </div>
      )}
      <p className="type-meta text-aomi-muted">
        {inputs.length > 0 && "Type $ in instructions to insert an input. "}
        Choose values when you run or schedule.{" "}
        {initial && "Existing schedules stay pinned to their current version."}
      </p>
      {error && (
        <p role="alert" className="text-aomi-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}

export function ListSearch({
  label,
  query,
  search,
}: {
  label: string;
  query: string | null;
  search: (q: string | null) => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      {query !== null && (
        <input
          className={cn(fieldClass, "h-8 max-w-48")}
          aria-label={label}
          autoFocus
          placeholder={label}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <AomiButton
        size="icon"
        aria-label={query === null ? label : "Clear search"}
        onClick={() => search(query === null ? "" : null)}
      >
        {query === null ? <MagnifyingGlassIcon /> : <XIcon />}
      </AomiButton>
    </div>
  );
}
