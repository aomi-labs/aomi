"use client";

import {
  tokenChainLabel,
  type AomiRuleAction,
  type AomiRuleCatalog,
  type AomiRuleChangeLine,
  type AomiRulePer,
  type AomiRulePlace,
} from "@aomi-labs/client";
import {
  AddressBookIcon,
  GlobeIcon,
  HandCoinsIcon,
  PaperPlaneTiltIcon,
  ShieldIcon,
  SlidersHorizontalIcon,
  TrayArrowDownIcon,
  TrayArrowUpIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { MarkStack } from "@/icons/mark-stack";
import { cn } from "@/lib/cn";
import { traceIcon } from "@/thread/trace-icons";
import { tokenLabel } from "./rules-model";

/** What the agent does: money out of the wallet, back in, borrowed or sent. */
export const ACTION_ICONS: Record<AomiRuleAction, IconComponent> = {
  spend: TrayArrowUpIcon,
  take_out: TrayArrowDownIcon,
  borrow: HandCoinsIcon,
  send: PaperPlaneTiltIcon,
};

/** Where a rule applies: the app's own logo, else one icon per kind of place. */
export function PlaceMark({
  place,
  className = "size-4",
}: {
  place: AomiRulePlace;
  className?: string;
}) {
  // Aomi's own packages are named without their publisher.
  const Mark =
    place.kind === "app"
      ? traceIcon(
          `package:${place.who.includes("/") ? place.who : `aomi/${place.who}`}`,
        )
      : place.kind === "address"
        ? AddressBookIcon
        : GlobeIcon;
  return <Mark aria-hidden className={cn("shrink-0", className)} />;
}

/** A token's logo from the catalog, else the disc with its symbol. */
export function RuleTokenMark({
  token,
  symbol,
  catalog,
  className = "size-4",
}: {
  token: string;
  symbol?: string;
  catalog: AomiRuleCatalog | null;
  className?: string;
}) {
  const known = catalog?.tokens.find(({ id }) => id === token);
  const Mark = traceIcon(known?.icon ?? "token:generic", undefined, {
    symbol: symbol ?? tokenLabel(token, catalog),
  });
  return <Mark aria-hidden className={cn("shrink-0", className)} />;
}

/** What a change is about: its app, address or token, or protection itself. */
export function ChangeMark({
  mark,
  catalog,
  className,
}: {
  mark: AomiRuleChangeLine["mark"];
  catalog: AomiRuleCatalog | null;
  className?: string;
}) {
  if (mark.app)
    return (
      <PlaceMark place={{ kind: "app", who: mark.app }} className={className} />
    );
  if (mark.address)
    return (
      <PlaceMark
        place={{ kind: "address", who: mark.address }}
        className={className}
      />
    );
  if (mark.token)
    return (
      <RuleTokenMark
        token={mark.token}
        catalog={catalog}
        className={className}
      />
    );
  const Plain = mark.protection ? ShieldIcon : SlidersHorizontalIcon;
  return (
    <Plain
      aria-hidden
      data-protection={mark.protection}
      className={cn("shrink-0", className ?? "size-4")}
    />
  );
}

/** `150 → 100 USDC a week`: what it was, quiet, and what it is. */
export const ChangeValue = ({
  line,
}: {
  line: Pick<AomiRuleChangeLine, "from" | "to">;
}) => (
  <>
    {line.from === null ? null : (
      <span className="text-aomi-muted">{line.from} → </span>
    )}
    <span className="text-aomi-fg">{line.to}</span>
  </>
);

export function ChainMark({
  chain,
  className = "size-4",
}: {
  chain: string;
  className?: string;
}) {
  const Mark = traceIcon(`chain:${chain}`);
  return <Mark aria-hidden className={cn("shrink-0", className)} />;
}

/** The chains of a row: one by name, or `3 chains`. */
export function RuleChains({ chains }: { chains: readonly string[] }) {
  const [only] = chains;
  if (!only) return <span className="text-aomi-muted">Choose</span>;
  return (
    <span
      className="flex min-w-0 items-center gap-1.5 whitespace-nowrap"
      title={chains.map(tokenChainLabel).join(", ")}
    >
      {chains.length === 1 ? (
        <ChainMark chain={only} />
      ) : (
        <MarkStack
          marks={chains.map((chain) => (
            <ChainMark key={chain} chain={chain} className="size-3" />
          ))}
        />
      )}
      <span className="truncate">
        {chains.length === 1
          ? tokenChainLabel(only)
          : `${chains.length} chains`}
      </span>
    </span>
  );
}

/** How often a limit counts, in the order the form offers it. */
export const PERIODS: { id: AomiRulePer; label: string }[] = [
  { id: "day", label: "Daily" },
  { id: "week", label: "Weekly" },
  { id: "transaction", label: "Per transaction" },
  { id: "total", label: "In total" },
];
