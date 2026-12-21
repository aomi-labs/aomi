"use client";

import { useRef, useState } from "react";
import {
  type Workflow,
  type WorkflowDraft,
  type WorkflowInput,
} from "@aomi-labs/client";
import { useAomiRuntime } from "@aomi-labs/react";
import { PlusIcon, XIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { fieldClass, FormField as Field } from "@/ui/aomi/form-field";
import { PillMenu } from "@/ui/aomi/pill-dropdown";
import { Segmented } from "@/ui/aomi/segmented";
import { workflowError } from "./ask";
import { Dialog } from "./dialog";
import { FieldOptions, dependentInput, replaceInput } from "./field-options";
import { InputIcon, inputLabel, instructionParts } from "./inputs";
import { Mark } from "./mark";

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
      description:
        initial?.description || body.trim().split("\n")[0]!.slice(0, 100),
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
      leading={<Mark kind="instructions" />}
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
