import { useState } from "react";
import type { WorkflowInput } from "@aomi-labs/client";
import { PillDropdown } from "@/ui/aomi/pill-dropdown";
import { fieldClass } from "@/ui/aomi/form-field";
import { AomiButton } from "@/ui/aomi/button";
import { cn } from "@/lib/cn";
import { PlusIcon, XIcon } from "@/icons/ui-icons";
import { inputLabel } from "./inputs";
import { useNetworkOptions } from "@/controls/network-options";
import { TokenField, type ChosenToken } from "./assets";
import { AmountAsset } from "./quantity";

const selectClass = cn(fieldClass, "justify-between");

/** Under the name, in line with its text. */
const below = "col-span-2 col-start-1";

type Props = {
  field: WorkflowInput;
  fields: WorkflowInput[];
  change: (next: WorkflowInput) => void;
};

function reference(field: WorkflowInput) {
  return [
    field.total,
    field.max?.balanceOf,
    typeof field.asset === "object" ? field.asset : undefined,
  ];
}
export function dependentInput(fields: WorkflowInput[], name: string) {
  return fields.find((f) => reference(f).some((ref) => ref?.input === name));
}

export function replaceInput(
  fields: WorkflowInput[],
  index: number,
  next: WorkflowInput,
) {
  const name = fields[index]!.name;
  return fields.map((f, i) => {
    if (i === index) return next;
    if (name === next.name) return f;
    const ref = { input: next.name };
    if (f.total?.input === name) return { ...f, total: ref };
    if (f.max?.balanceOf.input === name)
      return { ...f, max: { balanceOf: ref } };
    if (typeof f.asset === "object" && f.asset.input === name)
      return { ...f, asset: ref };
    return f;
  });
}

function AmountOptions({ field, fields, change }: Props) {
  const networks = useNetworkOptions();
  const [picked, pick] = useState<ChosenToken>();
  const fixed = typeof field.asset === "string";
  const wallets = choices(fields, "wallet");
  return (
    <>
      <PillDropdown
        className={selectClass}
        label="Amount unit"
        value={
          typeof field.asset === "object"
            ? "field:" + field.asset.input
            : fixed
              ? "fixed"
              : "none"
        }
        options={[
          { id: "none", label: "Plain amount" },
          { id: "fixed", label: "Fixed token" },
          ...choices(fields, "token"),
        ]}
        onChange={(v) =>
          change({
            ...field,
            asset:
              v === "none"
                ? undefined
                : v === "fixed"
                  ? ""
                  : { input: v.slice(6) },
            max: undefined,
          })
        }
      />
      {field.asset && wallets.length > 0 && (
        <PillDropdown
          className={cn(selectClass, below, "ml-9 w-auto")}
          label="Amount limit"
          value={field.max ? "field:" + field.max.balanceOf.input : "none"}
          options={[
            { id: "none", label: "No limit" },
            ...wallets.map((o) => ({
              ...o,
              label: "Up to " + o.label + " balance",
            })),
          ]}
          onChange={(v) =>
            change({
              ...field,
              max:
                v === "none" ? undefined : { balanceOf: { input: v.slice(6) } },
            })
          }
        />
      )}
      {typeof field.asset === "string" && (
        <div className={cn(below, "pl-9")}>
          <AmountAsset input={field} tokens={{}}>
            {(token) => (
              <TokenField
                name="Amount token"
                networks={networks}
                value={typeof field.asset === "string" ? field.asset : ""}
                selected={picked ?? token}
                onChange={(asset, t) => {
                  pick(t);
                  change({ ...field, asset });
                }}
              />
            )}
          </AmountAsset>
        </div>
      )}
    </>
  );
}

function choices(fields: WorkflowInput[], type: WorkflowInput["type"]) {
  return fields
    .filter((f) => f.type === type && f.name.trim())
    .map((f) => ({ id: "field:" + f.name, label: inputLabel(f.name) }));
}

/** Whether an input has a setting beside its name. */
export const hasSetting = (field: WorkflowInput, fields: WorkflowInput[]) =>
  field.type === "wallet" ||
  field.type === "amount" ||
  (field.type === "split" && choices(fields, "amount").length > 0);

/** An input's settings, as cells of its row in the editor: the first beside
 * the name, the rest below it. */
export function FieldOptions(props: Props) {
  const { field, fields, change } = props;
  if (field.type === "amount") return <AmountOptions {...props} />;
  if (field.type === "wallet")
    return (
      <PillDropdown
        className={selectClass}
        label="Wallet role"
        value={field.role ?? "read"}
        options={[
          { id: "read", label: "Read only" },
          { id: "source", label: "Sends funds" },
          { id: "recipient", label: "Receives funds" },
        ]}
        onChange={(v) => change({ ...field, role: v as WorkflowInput["role"] })}
      />
    );
  if (field.type !== "choice" && field.type !== "split") return null;
  const options = field.options ?? [];
  return (
    <>
      {hasSetting(field, fields) && (
        <PillDropdown
          label="Split total"
          className={selectClass}
          value={field.total ? "field:" + field.total.input : "none"}
          onChange={(v) =>
            change({
              ...field,
              total: v === "none" ? undefined : { input: v.slice(6) },
            })
          }
          options={[
            { id: "none", label: "Percentages only" },
            ...choices(fields, "amount"),
          ]}
        />
      )}
      <div className={cn(below, "grid gap-2 pl-9")}>
        {options.map((value, i) => (
          <div className="flex items-center gap-1" key={i}>
            <input
              className={fieldClass}
              aria-label={"Option " + (i + 1)}
              maxLength={80}
              value={value}
              onChange={(e) =>
                change({
                  ...field,
                  options: options.map((o, j) =>
                    j === i ? e.target.value : o,
                  ),
                })
              }
            />
            {options.length > 2 && (
              <AomiButton
                variant="ghost"
                size="icon"
                aria-label={"Remove option " + (i + 1)}
                onClick={() =>
                  change({
                    ...field,
                    options: options.filter((_, j) => j !== i),
                  })
                }
              >
                <XIcon size={14} />
              </AomiButton>
            )}
          </div>
        ))}
        {field.type === "choice" && options.length < 10 && (
          <AomiButton
            className="w-fit"
            size="sm"
            onClick={() => change({ ...field, options: [...options, ""] })}
          >
            <PlusIcon size={14} />
            Add option
          </AomiButton>
        )}
      </div>
    </>
  );
}
