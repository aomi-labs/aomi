import { useEffect } from "react";
import type { UserInputOption } from "@aomi-labs/client";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import {
  addressKey,
  chainName,
  formatUsd,
  formatAmount,
} from "@/portfolio/model";
import { traceIcon } from "@/thread/trace-icons";
import { useCapabilityCatalog } from "../capability-composer/catalog";
import { tokenItemFromHint } from "../capability-composer/tokens";
import type { PickerItem } from "../capability-composer/model";
import { LegMark, MarkStack } from "@/portfolio/parts";
import { positionMark } from "../capability-composer/positions";

const unique = <T,>(items: T[]) => (items.length === 1 ? items[0] : undefined);

// Resolve artwork locally. The answer stays the original option ID, including case.
type Choice = UserInputOption & { Icon?: PickerItem["Icon"]; holding?: string };
export function useChoices(options: UserInputOption[]): Choice[] {
  const catalog = useCapabilityCatalog();
  const portfolio = useOptionalPortfolio();
  const load = options.some((o) => /^(token|position):/.test(o.id))
    ? portfolio?.load
    : undefined;
  useEffect(() => load?.(), [load]);
  return options.map((option) => {
    const { id, label } = option;
    const value = id.slice(id.indexOf(":") + 1);
    if (id.startsWith("position:")) {
      const position = portfolio?.positions.find(
        (r) => r.position.key === value,
      )?.position;
      if (!position) return option;
      const assets = position.legs.filter((leg) => leg.role === "underlying");
      return {
        ...option,
        Icon:
          assets.length === 2
            ? () => (
                <MarkStack
                  marks={assets.map((leg) => (
                    <LegMark key={leg.asset} leg={leg} className="size-4" />
                  ))}
                />
              )
            : positionMark(position),
        description: option.description || chainName(position.chain),
        holding: position.usd == null ? undefined : formatUsd(position.usd),
      };
    }
    const match = unique(
      catalog.filter(
        (item) =>
          (item.kind === "package" || item.kind === "chain") &&
          (item.key === id ||
            item.id === id ||
            (!id.includes(":") &&
              item.label.toLowerCase() === label.toLowerCase())),
      ),
    );
    if (match) return { ...option, Icon: match.Icon };
    if (id.startsWith("package:") || id.startsWith("chain:"))
      return { ...option, Icon: traceIcon(id) };
    const [chain, address] = value.split("/");
    const deployment = id.startsWith("token:") && address;
    if (id.includes(":") && !id.startsWith("token:")) return option;
    const group = unique(
      (portfolio?.tokens ?? []).filter((t) =>
        deployment
          ? t.rows.some(
              ({ token }) =>
                token.chain === chain &&
                addressKey(token.address) === addressKey(address),
            )
          : [t.symbol, t.name].some(
              (s) => s?.toLowerCase() === value.toLowerCase(),
            ),
      ),
    );
    if (group) {
      const symbol = group.symbol;
      const amount = deployment && group.rows.length > 1 ? null : group.amount;
      return {
        ...option,
        Icon: traceIcon(group.icon ?? "token:generic", undefined, { symbol }),
        description:
          option.description ||
          (deployment ? chainName(chain) : (group.name ?? undefined)),
        holding:
          amount != null ? formatAmount(amount) + " " + symbol : undefined,
      };
    }
    if (deployment)
      return {
        ...option,
        Icon: tokenItemFromHint({ id: value, label }, true).Icon,
      };
    const icon =
      id.startsWith("token:") && !address
        ? traceIcon("token:" + value.toLowerCase(), undefined, {
            symbol: value,
          })
        : undefined;
    return { ...option, Icon: icon };
  });
}
