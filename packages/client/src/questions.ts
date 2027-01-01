import { tokenChainLabel } from "./package-chains";
import { asRecord } from "./trace/portfolio";
import { shortAddress } from "./short-address";
import type { Display, UserInputAction, UserInputField } from "./agent/types";
import { formatUnits, parseUnits } from "viem";
export type Field = UserInputField;
export type Answer = string | string[] | number | boolean | undefined;
export type Quantity = NonNullable<Field["quantity"]>;

export function fieldsFor({ request }: UserInputAction): Field[] {
  if (request.kind === "form") return request.fields;
  return [
    {
      name: "selected",
      label: request.prompt,
      field_type: request.multi_select ? "multi_select" : "select",
      options: request.options,
      required: true,
    },
  ];
}

export function initialAnswer(field: Field): Answer {
  const value = field.default_value;
  if (field.field_type === "boolean" && typeof value === "boolean")
    return value;
  if (field.field_type === "number" && typeof value === "number")
    return String(value);
  if (field.field_type === "text" && typeof value === "string") return value;
  if (
    (field.field_type === "select" || field.field_type === "radio") &&
    typeof value === "string" &&
    field.options?.some((o) => o.id === value)
  )
    return value;
  return undefined;
}

/** Digits with a comma after each thousand. The fraction stays as it is. */
export const grouped = (digits: string) =>
  digits.replace(/^\d+/, (whole) => whole.replace(/\B(?=(?:\d{3})+$)/g, ","));

// A partial decimal can be neutral in the editor without becoming an answer.
export function amountDraft(
  value: string,
  q: Quantity,
): {
  units?: bigint;
  hint?: string;
} {
  const text = value.trim();
  if (!text || /^\d*\.$/.test(text) || /^0+(?:\.0+)?$/.test(text)) return {};
  if (!/^\d+(?:\.\d+)?$/.test(text))
    return { hint: "Use digits and a decimal point" };
  if ((text.split(".")[1]?.length ?? 0) > q.decimals)
    return {
      hint: q.decimals
        ? `Up to ${q.decimals} decimal${q.decimals === 1 ? "" : "s"}`
        : "Whole numbers only",
    };
  if (text.length > 80) return { hint: "Amount too long" };
  const n = parseUnits(text, q.decimals);
  if (n >= BigInt(1) << BigInt(256)) return { hint: "Amount too large" };
  if (q.min && n < parseUnits(q.min, q.decimals))
    return { hint: "Min " + grouped(q.min) };
  if (q.max && n > parseUnits(q.max, q.decimals))
    return { hint: "Max " + grouped(q.max) };
  return { units: n };
}

export function splitShares(q: Quantity, percent: number) {
  const total = parseUnits(q.max!, q.decimals);
  const first = (total * BigInt(percent)) / BigInt(100);
  return [first, total - first].map((n) => formatUnits(n, q.decimals));
}

// Optional blank answers are omitted. Zero and false are both explicit answers.
export function answerFor(field: Field, draft: Answer): Answer {
  if (Array.isArray(draft)) return draft.length ? draft : undefined;
  if (typeof draft !== "string") return draft;
  const text = draft.trim();
  if (!text) return;
  if (field.field_type === "number") {
    const n = Number(text);
    return Number.isFinite(n) &&
      n >= (field.min ?? -Infinity) &&
      n <= (field.max ?? Infinity)
      ? n
      : undefined;
  }
  if (
    field.field_type === "amount" &&
    (!field.quantity || amountDraft(text, field.quantity).units === undefined)
  )
    return;
  return field.field_type === "select" || field.field_type === "radio"
    ? draft
    : text;
}

function receipt(field: Field, answer: unknown): string {
  const custom = asRecord(answer);
  if (typeof custom?.reply === "string")
    return custom.selection === undefined
      ? custom.reply
      : receipt(field, custom.selection) + " · " + custom.reply;
  const label = (id: unknown) => {
    const name = field.options?.find((o) => o.id === id)?.label ?? String(id);
    if (typeof id !== "string" || !id.startsWith("holding:")) return name;
    const [owner, chain] = id.slice(8).split("/");
    return owner && chain
      ? [name, tokenChainLabel(chain), shortAddress(owner)].join(" · ")
      : name;
  };
  if (Array.isArray(answer)) return answer.map(label).join(", ");
  if (typeof answer === "boolean") return answer ? "Yes" : "No";
  if (field.field_type === "split" && typeof answer === "number")
    return field
      .options!.map((o, i) => o.label + " " + (i ? 100 - answer : answer) + "%")
      .join(" · ");
  if (field.field_type === "amount")
    return String(answer) + " " + field.quantity?.token;
  return field.field_type === "text" ? String(answer) : label(answer);
}

/** The answer shown on a settled question, never a new interactive request. */
export function questionReceipt(action: UserInputAction): Display {
  const value =
    action.result?.status === "user_input" ? action.result.value : undefined;
  const title =
    value !== undefined
      ? "Answered " +
        (action.request.kind === "form"
          ? action.request.title
          : action.request.prompt)
      : action.state === "expired"
        ? "Question expired"
        : "Skipped question";
  const values = asRecord(value);
  const details = fieldsFor(action).flatMap((f) => {
    const v = values ? values[f.name] : value;
    return v == null ? [] : [{ label: f.label, value: receipt(f, v) }];
  });
  return {
    // Drawn by the clients alone; the host has no question step.
    icon: "glyph:question" as Display["icon"],
    title: { running: title, done: title, source: "host" },
    tier: 3,
    details,
    chips: details.map((row) => ({
      kind: "text",
      icon: "glyph:user",
      label: row.value,
    })),
  };
}
