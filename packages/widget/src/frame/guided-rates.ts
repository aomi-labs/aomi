import {
  replyFacts,
  type Event,
  type UserInputOption,
} from "@aomi-labs/client";
import { shiftDecimal } from "@aomi-labs/client/trace";

export const HELP = "Help me decide";
export const isHelp = ({ id, label }: UserInputOption) =>
  id === "help" || label === HELP;

// Never infer a rate from the model's label, a dollar value or an unrelated
// tool payload. If any row is ambiguous, keep the whole list as text.
export function guidedRates(
  options: readonly UserInputOption[],
  events: readonly Event[],
  turn: string | null,
  now: number,
) {
  const subjects = options.filter((o) => !isHelp(o));
  if (!turn || subjects.length < 2 || subjects.length > 4) return;
  const facts = replyFacts(
    events.flatMap((event) => {
      if (
        event.turn_id !== turn ||
        event.type !== "tool_complete" ||
        !event.display
      )
        return [];
      const at =
        event.occurred_at < 1e12 ? event.occurred_at * 1000 : event.occurred_at;
      return at <= now && now - at < 3600000
        ? [{ type: "tool-call", display: event.display }]
        : [];
    }),
  );
  const rates = new Map<string, number>();
  for (const { id, label } of subjects) {
    const matches = [...facts.values()].filter(
      (f) =>
        f?.entity === id &&
        f.chip?.label === label &&
        (f.unit === "apy_pct" || f.unit === "apy_fraction"),
    );
    const fact = matches[0];
    if (
      matches.length !== 1 ||
      !fact?.value ||
      !/^\d{1,8}(?:\.\d{1,36})?$/.test(fact.value)
    )
      return;
    const rate = Number(
      fact.unit === "apy_fraction" ? shiftDecimal(fact.value, 2) : fact.value,
    );
    rates.set(id, rate);
  }
  return rates;
}
