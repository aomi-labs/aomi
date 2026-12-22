import type { Turn, UserInputAction } from "@aomi-labs/client";
import {
  amountDraft,
  answerFor,
  fieldsFor,
  initialAnswer,
  splitShares,
} from "@aomi-labs/client/viem";
import { matchesKey } from "@earendil-works/pi-tui";
import { paint, plain } from "../trace";

export function pendingQuestion(turn: Turn) {
  return turn.session?.actions
    .pending()
    .find((a): a is UserInputAction => a.request.type === "user_input");
}

/** A form only answers the matching input request. It cannot authorize a commit. */
export class Question {
  private index = 0;
  private cursor = 0;
  private readonly fields;
  private readonly drafts;
  private answers = new Map<string, unknown>();
  private error = "";
  private busy = false;
  constructor(
    readonly action: UserInputAction,
    private turn: Turn,
    private refresh: () => void,
  ) {
    this.fields = fieldsFor(action);
    this.drafts = this.fields.map(initialAnswer);
    this.focus();
  }
  private get field() {
    return this.fields[this.index]!;
  }
  private get options() {
    const f = this.field;
    if (f.field_type === "boolean")
      return ["Yes", "No"].map((label) => ({
        id: label,
        label,
        description: "",
      }));
    if (
      (f.field_type === "amount" && f.quantity?.max) ||
      f.field_type === "split"
    )
      return [25, 50, 75, 100].map((n) => ({
        id: String(n),
        label:
          n +
          "%" +
          (f.field_type === "amount" && f.quantity?.max
            ? " · " + splitShares(f.quantity, n)[0] + " " + f.quantity.token
            : ""),
        description: "",
      }));
    return f.options ?? [];
  }
  private focus() {
    const draft = this.drafts[this.index];
    this.cursor = Math.max(
      0,
      this.options.findIndex(
        (o) =>
          o.id === draft ||
          (typeof draft === "boolean" && o.label === (draft ? "Yes" : "No")),
      ),
    );
    this.error = "";
  }
  render() {
    const f = this.field;
    const r = this.action.request;
    const lines = [
      paint.accent("◆ ") +
        paint.bold(plain(r.kind === "form" ? r.title : f.label)) +
        paint.dim("  " + (this.index + 1) + "/" + this.fields.length),
    ];
    if (r.kind === "form") {
      if (r.description) lines.push(paint.dim(plain(r.description)));
      lines.push(plain(f.label) + (f.required ? "" : paint.dim(" · optional")));
    }
    if (f.placeholder) lines.push(paint.dim(plain(f.placeholder)));
    if (f.description) lines.push(paint.dim(plain(f.description)));
    if (f.quantity)
      lines.push(
        plain(
          [
            f.quantity.token,
            f.quantity.min && "Min " + f.quantity.min,
            f.quantity.max && "Max " + f.quantity.max,
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      );
    const selections = this.drafts[this.index];
    const start = Math.max(0, this.cursor - 4);
    for (const [i, o] of this.options.entries()) {
      if (i < start || i >= start + 7) continue;
      const selected = Array.isArray(selections) && selections.includes(o.id);
      lines.push(
        (i === this.cursor ? paint.accent(" › ") : "   ") +
          (f.field_type === "multi_select"
            ? selected
              ? "[✓] "
              : "[ ] "
            : "") +
          plain(o.label) +
          (o.description ? paint.dim("  " + plain(o.description)) : ""),
      );
    }
    if (f.field_type === "split")
      lines.push(
        plain(
          (f.options ?? [])
            .map(
              (o, i) =>
                o.label +
                " " +
                (i
                  ? 100 - Number(this.options[this.cursor]!.id)
                  : this.options[this.cursor]!.id) +
                "%",
            )
            .join(" · "),
        ),
      );
    if (!this.options.length && selections !== undefined)
      lines.push("Default  " + plain(String(selections)));
    lines.push(
      paint.dim(
        this.busy
          ? "Sending…"
          : [
              this.options.length && "↑↓ choose",
              f.field_type === "multi_select" && "space toggle",
              r.kind === "form" && "type an answer",
              "enter " +
                (this.index + 1 < this.fields.length ? "next" : "send"),
              this.index && "ctrl+b back",
              "ctrl+s skip",
            ]
              .filter(Boolean)
              .join(" · "),
      ),
    );
    if (this.error) lines.push(paint.red(plain(this.error)));
    return lines;
  }
  key(data: string) {
    if (this.busy) return true;
    const opts = this.options;
    if (matchesKey(data, "ctrl+s")) void this.submit(true);
    else if (matchesKey(data, "ctrl+b") && this.index) {
      this.index--;
      this.focus();
    } else if (
      opts.length &&
      (matchesKey(data, "up") || matchesKey(data, "down"))
    )
      this.cursor =
        (this.cursor + (matchesKey(data, "up") ? -1 : 1) + opts.length) %
        opts.length;
    else if (data === " " && this.field.field_type === "multi_select") {
      const current = this.drafts[this.index];
      const ids = new Set(Array.isArray(current) ? current : []);
      const id = opts[this.cursor]!.id;
      if (!ids.delete(id)) ids.add(id);
      this.drafts[this.index] = [...ids];
    } else if (matchesKey(data, "enter")) this.answer("");
    else return false;
    this.refresh();
    return true;
  }
  answer(text: string) {
    if (this.busy) return;
    const f = this.field;
    if (text && this.action.request.kind === "options") {
      this.error = "Choose one of the listed options";
      this.refresh();
      return;
    }
    const id = this.options[this.cursor]?.id;
    let draft = this.drafts[this.index];
    const custom =
      text &&
      this.action.request.kind === "form" &&
      !["number", "amount", "text", "split"].includes(f.field_type);
    if (text && !custom) draft = text;
    else if (f.field_type === "amount" && f.quantity?.max && id)
      draft = splitShares(f.quantity, Number(id))[0];
    else if (f.field_type === "boolean") draft = id === "Yes";
    else if (id && f.field_type !== "multi_select") draft = id;
    if (f.field_type === "split") {
      const n = Number(text || id);
      draft = Number.isInteger(n) && n >= 0 && n <= 100 ? n : undefined;
    }
    const value = custom ? { reply: text } : answerFor(f, draft);
    if (
      value === undefined &&
      (f.required || text || (draft !== undefined && !Array.isArray(draft)))
    ) {
      this.error =
        f.field_type === "amount" && f.quantity
          ? (amountDraft(String(draft ?? ""), f.quantity).hint ??
            "Enter a valid amount")
          : "Choose or enter a valid answer";
      this.refresh();
      return;
    }
    this.drafts[this.index] = draft;
    if (value === undefined) this.answers.delete(f.name);
    else this.answers.set(f.name, value);
    if (this.index + 1 === this.fields.length) void this.submit(false);
    else {
      this.index++;
      this.focus();
    }
    this.refresh();
  }
  private async submit(skip: boolean) {
    const current = pendingQuestion(this.turn);
    if (
      !current ||
      current.id !== this.action.id ||
      current.revision !== this.action.revision
    )
      return;
    this.busy = true;
    try {
      const actions = this.turn.session.actions;
      if (skip) await actions.reject(current.id, "Skipped by user");
      else
        await actions.submitResult(current.id, {
          status: "user_input",
          value: Object.fromEntries(this.answers),
        });
    } catch (e) {
      this.error = e instanceof Error ? e.message : "Could not send answer";
      this.busy = false;
    } finally {
      this.refresh();
    }
  }
}
