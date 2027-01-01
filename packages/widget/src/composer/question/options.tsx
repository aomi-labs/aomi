import { useEffect, useMemo } from "react";
import {
  tokenChainLabel,
  type UserInputField,
  type UserInputOption,
} from "@aomi-labs/client";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { useCapabilityCatalog } from "../capability-composer/catalog";
import { resolveReference } from "../capability-composer/references";

export function useChoices(field: UserInputField) {
  const options = useMemo<UserInputOption[]>(() => {
    if (field.field_type === "boolean")
      return [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No" },
      ];
    if (field.field_type === "amount") {
      const symbol = field.quantity!.token.replace(/^(?:asset|token):/, "");
      return [{ id: "token:" + symbol, label: symbol }];
    }
    return field.options ?? [];
  }, [field]);
  const catalog = useCapabilityCatalog();
  const portfolio = useOptionalPortfolio();
  const load =
    field.field_type === "amount" ||
    options.some((o) => /^(holding|position):/.test(o.id))
      ? portfolio?.load
      : undefined;
  useEffect(() => load?.(), [load]);
  return useMemo(
    () =>
      options.map((option) => {
        const ref = resolveReference(
          option.id,
          option.label,
          catalog,
          portfolio,
        );
        return {
          ...option,
          ...ref,
          description: ref.chain
            ? ref.description
            : option.description || ref.description,
          detail: ref.chain
            ? [ref.exact, option.description].filter(Boolean).join(" · ")
            : undefined,
        };
      }),
    [options, catalog, portfolio],
  );
}

type Choice = ReturnType<typeof useChoices>[number];

/** Choices as a guest's keys, or nothing when one belongs to a wallet. A key
 * has room for a label and one short line. A deployment uses that line only for
 * what tells it from another choice: its chain, then its own detail. */
export function guidedKeys(choices: readonly Choice[]) {
  if (choices.some((o) => o.owner || /^(wallet|holding|position):/.test(o.id)))
    return;
  const chainNote = ({ label, chain }: Choice) => {
    if (!chain || choices.every((o) => o.chain === chain)) return;
    const name = tokenChainLabel(chain);
    // As whole words: "Coinbase Wrapped BTC" does not name Base.
    const words = (text: string) =>
      ` ${text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()} `;
    return words(label).includes(words(name)) ? undefined : name;
  };
  return choices.map((choice) => {
    const { id, label, description, detail, chain } = choice;
    if (!chain) return { id, label, description };
    const twin = choices.some(
      (o) => o !== choice && o.label === label && o.chain === chain,
    );
    const notes = [chainNote(choice), twin && detail].filter(Boolean);
    return { id, label, description: notes.join(" · ") || undefined };
  });
}
