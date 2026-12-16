import { useEffect, useMemo } from "react";
import type { UserInputField, UserInputOption } from "@aomi-labs/client";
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
