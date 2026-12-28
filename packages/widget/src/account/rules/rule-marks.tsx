"use client";

import {
  tokenChainLabel,
  type AomiRule,
  type AomiRuleCatalog,
  type AomiRulePer,
  type AomiRulePlace,
} from "@aomi-labs/client";
import {
  ArrowsLeftRightIcon,
  CalendarDotIcon,
  CalendarDotsIcon,
  AddressBookIcon,
  GlobeIcon,
  HandCoinsIcon,
  InfinityIcon,
  PaperPlaneTiltIcon,
  SquaresFourIcon,
  TrayArrowDownIcon,
  TrayArrowUpIcon,
  VaultIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { MarkStack } from "@/icons/mark-stack";
import { cn } from "@/lib/cn";
import { traceIcon } from "@/thread/trace-icons";
import type { DraftAction } from "./rules-model";

const PLACE_ICONS: Record<
  Exclude<AomiRulePlace["kind"], "app">,
  IconComponent
> = {
  any_app: SquaresFourIcon,
  position: VaultIcon,
  address: AddressBookIcon,
  any_address: PaperPlaneTiltIcon,
};

/** What the agent does: money out of the wallet, back in, borrowed or sent. */
export const ACTION_ICONS: Record<DraftAction, IconComponent> = {
  any: InfinityIcon,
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
          `package:${place.id.includes("/") ? place.id : `aomi/${place.id}`}`,
        )
      : PLACE_ICONS[place.kind];
  return <Mark aria-hidden className={cn("shrink-0", className)} />;
}

/** A rule's token: its logo from the catalog, else the disc with its symbol. */
export function RuleTokenMark({
  rule,
  catalog,
  className = "size-4",
}: {
  rule: Pick<AomiRule, "token" | "symbol">;
  catalog: AomiRuleCatalog | null;
  className?: string;
}) {
  const known = catalog?.tokens.find((token) => token.id === rule.token);
  const Mark = traceIcon(known?.icon ?? "token:generic", undefined, {
    symbol: rule.symbol ?? known?.symbol,
  });
  return <Mark aria-hidden className={cn("shrink-0", className)} />;
}

function ChainMark({ chain, className }: { chain: string; className: string }) {
  const Mark = traceIcon(`chain:${chain}`);
  return <Mark aria-hidden className={cn("shrink-0", className)} />;
}

/** The chains a rule counts together: `All chains`, one by name, or `3 chains`. */
export function RuleChains({ chains = [] }: { chains?: readonly string[] }) {
  const [only] = chains;
  return (
    <span
      className="flex min-w-0 items-center gap-1.5 whitespace-nowrap"
      title={chains.map(tokenChainLabel).join(", ") || undefined}
    >
      {!only ? (
        <GlobeIcon aria-hidden className="size-4 shrink-0" />
      ) : chains.length === 1 ? (
        <ChainMark chain={only} className="size-4" />
      ) : (
        <ChainStack chains={chains} />
      )}
      <span className="truncate">
        {!only
          ? "All chains"
          : chains.length === 1
            ? tokenChainLabel(only)
            : `${chains.length} chains`}
      </span>
    </span>
  );
}

export function ChainStack({ chains }: { chains: readonly string[] }) {
  return (
    <MarkStack
      marks={chains.map((chain) => (
        <ChainMark key={chain} chain={chain} className="size-3" />
      ))}
    />
  );
}

/** How often a limit counts, in the order the form offers it. */
export const PERIODS: {
  value: AomiRulePer;
  label: string;
  Icon: IconComponent;
}[] = [
  { value: "day", label: "Daily", Icon: CalendarDotIcon },
  { value: "week", label: "Weekly", Icon: CalendarDotsIcon },
  { value: "transaction", label: "Per transaction", Icon: ArrowsLeftRightIcon },
  { value: "total", label: "In total", Icon: InfinityIcon },
];
