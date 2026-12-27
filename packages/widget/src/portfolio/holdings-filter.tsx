import {
  tokenChainLabel,
  type PortfolioPosition,
  type PortfolioLeg,
} from "@aomi-labs/client";
import { serviceName } from "@/icons/service-mark";
import { aomiButton } from "@/ui/aomi/button";
import { useState, type ReactNode } from "react";
import { BrandMark } from "@/account/account-management/controls";
import {
  BankIcon,
  CaretDownIcon,
  PulseIcon,
  CoinsIcon,
  FunnelSimpleIcon,
  StackIcon,
  WalletIcon,
} from "@/icons/ui-icons";
import { EntityOptions } from "@/ui/aomi/entity-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import {
  activeLeg,
  positionTitle,
  serviceGroup,
  positionGroups,
  deploymentKey,
  legSymbol,
  shortKey,
  type ChainValue,
  type PortfolioView,
} from "./model";
import {
  packageName,
  walletTitle,
  type PortfolioWalletInfo,
} from "@aomi-labs/client/trace";
import {
  placeMark,
  placeName,
  PositionMarkIcon,
  TokenMark,
  GroupMark,
} from "./parts";

export const allHoldings = {
  token: "all",
  position: "all",
  protocol: "all",
  wallet: "all",
  chain: "all",
};
export type Filters = typeof allHoldings;
type Option = {
  label: string;
  mark: ReactNode;
  detail?: string;
  unnamed?: boolean;
};

// Match a position leg to the same deployment in a grouped balance. A ticker
// alone cannot identify a token, especially for positions without wallet dust.
export function holdingOptions(
  view: PortfolioView | null,
  names: ReadonlyMap<string, string>,
) {
  const token = new Map<string, Option>();
  const protocol = new Map<string, Option>();
  const deployments = new Map<string, string>();
  const tokenId = (position: PortfolioPosition, leg: PortfolioLeg) => {
    if (position.location)
      return serviceGroup(
        position.location,
        leg.icon?.startsWith("token:") ? leg.icon.slice(6) : null,
        leg.asset,
      );
    const key = position.chain + "/" + leg.asset;
    return deployments.get(key) ?? key;
  };
  for (const group of view?.tokens ?? []) {
    for (const row of group.rows)
      deployments.set(deploymentKey(row.token), group.group);
    token.set(group.group, {
      label: group.symbol,
      mark: <GroupMark group={group} className="size-4" />,
      detail:
        group.serviceRows[0] && !group.rows.length
          ? serviceName(group.serviceRows[0].location)
          : (group.name ?? undefined),
    });
  }
  for (const row of view?.positions ?? []) {
    const p = row.position;
    if (!protocol.has(p.package))
      protocol.set(p.package, {
        label: packageName(p.package, names),
        mark: <PositionMarkIcon row={row} className="size-4" />,
      });
    for (const leg of p.legs) {
      if (!activeLeg(p, leg)) continue;
      const id = tokenId(p, leg);
      if (!token.has(id))
        token.set(id, {
          label: legSymbol(leg),
          unnamed: !leg.symbol,
          mark: (
            <TokenMark icon={leg.icon} symbol={leg.symbol} className="size-4" />
          ),
          detail: p.location
            ? serviceName(p.location)
            : leg.symbol
              ? tokenChainLabel(p.chain ?? "") + " · " + shortKey(leg.asset)
              : tokenChainLabel(p.chain ?? ""),
        });
    }
  }
  const byName = (items: Map<string, Option>) =>
    new Map(
      [...items].sort(
        (a, b) =>
          Number(!!a[1].unnamed) - Number(!!b[1].unnamed) ||
          a[1].label.localeCompare(b[1].label),
      ),
    );
  const position = new Map<string, Option>();
  for (const { group, wallets } of positionGroups(view?.positions ?? [])) {
    const row = wallets[0];
    position.set(group, {
      label: positionTitle(row.position, names),
      detail: row.position.location
        ? serviceName(row.position.location)
        : packageName(row.position.package, names) +
          " · " +
          tokenChainLabel(row.position.chain ?? ""),
      mark: <PositionMarkIcon row={row} className="size-4" />,
    });
  }
  return {
    position: byName(position),
    token: byName(token),
    protocol: byName(protocol),
    tokenId,
  };
}

const fields = [
  ["token", "Token", CoinsIcon],
  ["position", "Position", PulseIcon],
  ["protocol", "Protocol", BankIcon],
  ["wallet", "Wallet", WalletIcon],
  ["chain", "Held on", StackIcon],
] as const;

export function HoldingsFilter({
  options,
  wallets,
  chains,
  value,
  onChange,
}: {
  options: ReturnType<typeof holdingOptions>;
  wallets: PortfolioWalletInfo[];
  chains: ChainValue[];
  value: Filters;
  onChange: (value: Filters) => void;
}) {
  const [expanded, setExpanded] = useState<keyof Filters | null>(null);
  const count = fields.filter(([key]) => value[key] !== "all").length;
  const choices: Record<keyof Filters, Map<string, Option>> = {
    token: options.token,
    position: options.position,
    protocol: options.protocol,
    wallet: new Map(
      wallets.map((w) => [
        w.id,
        {
          label: walletTitle(w),
          mark: <BrandMark brand={w.brand ?? "Wallet"} size={15} box={16} />,
        },
      ]),
    ),
    chain: new Map(
      chains.map((place) => [
        place.chain,
        { label: placeName(place), mark: placeMark(place) },
      ]),
    ),
  };
  const entries = (key: keyof Filters): [string, Option][] => [
    [
      "all",
      {
        label: key === "chain" ? "All locations" : "All " + key + "s",
        mark: null,
      },
    ],
    ...choices[key],
  ];
  const row =
    "aomi-menu-row type-row flex w-full items-center gap-2.5 px-3 py-2 font-normal";
  return (
    <Popover onOpenChange={() => setExpanded(null)}>
      <PopoverTrigger
        aria-label="Filter holdings"
        title="Filter holdings"
        className="aomi-icon-trigger text-aomi-muted relative ml-auto size-8 shrink-0"
      >
        <FunnelSimpleIcon className="size-[18px]" />
        {count > 0 && (
          <span className="bg-aomi-accent-strong text-aomi-bg type-label absolute -top-0.5 -right-0.5 grid size-4 place-items-center rounded-full font-medium">
            {count}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Filter holdings"
        className="max-h-[var(--radix-popover-content-available-height)] w-72 overflow-y-auto p-[5px]"
      >
        <div className="type-meta border-aomi-border mx-2 mb-1 flex items-center justify-between border-b px-1 py-2 font-medium">
          Filters
          <button
            type="button"
            className={aomiButton({ size: "sm" })}
            disabled={!count}
            onClick={() => {
              onChange(allHoldings);
              setExpanded(null);
            }}
          >
            Clear all
          </button>
        </div>
        {fields.map(([key, label, Icon]) => {
          const open = expanded === key;
          const selected = choices[key].get(value[key]);
          return (
            <div key={key}>
              <button
                type="button"
                className={row}
                aria-expanded={open}
                onClick={() => setExpanded(open ? null : key)}
              >
                <Icon className="size-4 shrink-0" />
                {label}
                <span className="text-aomi-muted ml-auto truncate">
                  {selected?.label ??
                    (value[key] === "all" ? "All" : "Unavailable")}
                </span>
                <CaretDownIcon
                  className={
                    open ? "size-3 shrink-0 rotate-180" : "size-3 shrink-0"
                  }
                />
              </button>
              {open && (
                <div
                  role="group"
                  aria-label={label}
                  className="border-aomi-border ml-3 border-l pl-1"
                >
                  <EntityOptions
                    label={key === "chain" ? "locations" : key + "s"}
                    value={value[key]}
                    options={entries(key).map(([id, item]) => ({
                      id,
                      label: item.label,
                      leading: item.mark,
                      detail: item.detail,
                    }))}
                    onChange={(id) => {
                      onChange({ ...value, [key]: id });
                      setExpanded(null);
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
