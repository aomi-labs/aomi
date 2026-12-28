"use client";

import { Notice } from "@/ui/aomi/notice";
import { useRef, useState } from "react";
import {
  type Workflow,
  type WorkflowDraft,
  type WorkflowEntry,
  type WorkflowInput,
} from "@aomi-labs/client";
import { useAomiRuntime } from "@aomi-labs/react";
import { PlusIcon, XIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { fieldClass, FormField as Field } from "@/ui/aomi/form-field";
import { Menu, MenuRow } from "@/ui/aomi/menu";
import { Segmented } from "@/ui/aomi/segmented";
import { workflowError } from "./ask";
import { Dialog } from "./dialog";
import {
  FieldOptions,
  dependentInput,
  hasSetting,
  replaceInput,
} from "./field-options";
import { InputIcon, inputLabel, instructionParts } from "./inputs";
import { Mark } from "./mark";
import { runName, runText } from "./model";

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
  /** The instructions run to edit. Everything else in its workflow stays. */
  initial?: { item: Workflow; run: WorkflowEntry };
  back: () => void;
  close: () => void;
  done: (workflow: Workflow) => void;
}) {
  const [name, setName] = useState(initial?.item.name ?? "");
  const editor = useRef<HTMLTextAreaElement>(null);
  const [insertAt, setInsertAt] = useState<number>();
  const [body, setBody] = useState(
    initial ? runText(initial.item, initial.run) : "",
  );
  const [inputs, setInputs] = useState(initial?.run.inputs ?? []);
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
  const [trades, setTrades] = useState(initial?.run.can_trade ?? false);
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
    const text = body.trim();
    const run = {
      ...(initial?.run ?? {
        name: "main",
        file: "main.md",
        about: "",
        packages: [],
      }),
      can_trade: trades,
      inputs: inputs.map((i) =>
        i.options ? { ...i, options: i.options.map((o) => o.trim()) } : i,
      ),
    };
    const file = { path: run.file, text };
    const { item } = initial ?? {};
    const draft: WorkflowDraft = {
      name: name.trim(),
      description: item?.description || text.split("\n")[0]!.slice(0, 100),
      files: item
        ? item.files.map((f) => (f.path === file.path ? file : f))
        : [file],
      runs: (item?.runs ?? [run]).map((r) => ({
        ...(r.name === run.name ? run : r),
        digests: undefined,
      })),
    };
    try {
      done(
        await account.saveWorkflow(
          item ? { ...draft, id: item.id, version: item.version } : draft,
        ),
      );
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
      description={
        ((initial && runName(initial.run.name, initial.item)) ??
          "Instructions") + " · Private"
      }
      leading={<Mark kind="instructions" />}
      close={close}
      actions={
        <>
          <AomiButton onClick={back}>Cancel</AomiButton>
          <AomiButton
            variant="primary"
            busy={busy}
            disabled={!name.trim() || !body.trim()}
            onClick={save}
          >
            Save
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
        value={trades ? "transaction" : "report"}
        onChange={(value) => setTrades(value === "transaction")}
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
          className="aomi-menu-panel -mt-3 max-h-36 overflow-y-auto p-1.5"
          role="group"
          aria-label="Insert input"
        >
          {inputs.map(({ name, type }, i) => (
            <MenuRow
              key={i}
              label={inputLabel(name)}
              leading={<InputIcon type={type} />}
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
            />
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
        <Menu
          label="Add input"
          align="end"
          options={inputTypes.map((type) => ({
            id: type,
            label: inputLabel(type),
            leading: <InputIcon type={type} />,
          }))}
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
          <AomiButton size="sm">
            <PlusIcon />
            Add input
          </AomiButton>
        </Menu>
      </div>
      {inputs.length > 0 && (
        <div className="flex flex-col gap-3">
          {inputs.map((input, i) => (
            <div
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2"
            >
              <div
                className={cn(
                  "relative",
                  !hasSetting(input, inputs) && "col-span-2",
                )}
              >
                <span
                  className="text-aomi-muted absolute inset-y-0 left-3 grid place-items-center"
                  title={inputLabel(input.type)}
                >
                  <InputIcon type={input.type} />
                </span>
                <input
                  aria-label={"Input " + (i + 1) + " name"}
                  placeholder="Name this input"
                  className={cn(fieldClass, "pl-9")}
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
              </div>
              <FieldOptions
                field={input}
                fields={inputs}
                change={(next) => {
                  setError("");
                  setInputs(replaceInput(inputs, i, next));
                }}
              />
              <AomiButton
                size="icon"
                variant="ghost"
                className="col-start-3 row-start-1 -mr-2"
                aria-label={"Remove " + input.name}
                onClick={() => remove(i)}
              >
                <XIcon size={14} />
              </AomiButton>
            </div>
          ))}
        </div>
      )}
      <p className="type-meta text-aomi-muted empty:hidden">
        {inputs.length > 0 && "Type $ in instructions to insert an input. "}
        {initial && "Existing schedules stay pinned to their current version."}
      </p>
      {error && <Notice>{error}</Notice>}
    </Dialog>
  );
}
