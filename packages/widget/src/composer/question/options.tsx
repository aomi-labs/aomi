import { useEffect } from "react";
import type { UserInputOption } from "@aomi-labs/client";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import { useCapabilityCatalog } from "../capability-composer/catalog";
import { resolveReference } from "../capability-composer/references";

export function useChoices(options: UserInputOption[]) {
  const catalog = useCapabilityCatalog();
  const portfolio = useOptionalPortfolio();
  const load = options.some((o) => /^(token|position):/.test(o.id))
    ? portfolio?.load
    : undefined;
  useEffect(() => load?.(), [load]);
  return options.map((option) => {
    const ref = resolveReference(option.id, option.label, catalog, portfolio);
    return {
      ...option,
      ...ref,
      description: option.description || ref.description,
    };
  });
}
