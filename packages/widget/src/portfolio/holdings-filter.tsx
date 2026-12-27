import {
  tokenChainLabel,
  type PortfolioPosition,
  type PortfolioLeg,
} from "@aomi-labs/client";
import { serviceName } from "@/icons/service-mark";
import { useState, type ReactNode } from "react";
import { BrandMark } from "@/account/account-management/controls";
import {
  BankIcon,
  PulseIcon,
  CoinsIcon,
  StackIcon,
  WalletIcon,
} from "@/icons/ui-icons";
import { MenuCaret, MenuList, MenuRow, menuTriggerClass } from "@/ui/aomi/menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import {
  activeLeg,
  positionTitle,
  serviceGroup,
  positionGroups,
  deploymentKey,
  legSymbol,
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
import { shortAddress } from "@/lib/format";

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
              ? tokenChainLabel(p.chain ?? "") + " · " + shortAddress(leg.asset)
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
  const chosen = fields
    .map(([key]) => key)
    .filter((key) => value[key] !== "all");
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
  return (
    <Popover onOpenChange={() => setExpanded(null)}>
      <PopoverTrigger
        aria-label="Filter holdings"
        className={menuTriggerClass()}
      >
        <span className="max-w-40 truncate">
          {chosen.length > 1
            ? chosen.length + " filters"
            : chosen.length
              ? (choices[chosen[0]].get(value[chosen[0]])?.label ??
                "Unavailable")
              : "All holdings"}
        </span>
        <MenuCaret />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Filter holdings"
        className="flex max-h-[var(--radix-popover-content-available-height)] w-[300px] flex-col overflow-hidden p-0"
      >
        <div className="aui-command-list min-h-0 overflow-y-auto p-1.5">
          {fields.map(([key, label, Icon]) => {
            const open = expanded === key;
            const selected = choices[key].get(value[key]);
            return (
              <div key={key}>
                <MenuRow
                  label={label}
                  leading={<Icon />}
                  trailing={
                    <span className="text-aomi-muted truncate">
                      {selected?.label ??
                        (value[key] === "all" ? "All" : "Unavailable")}
                    </span>
                  }
                  expanded={open}
                  onClick={() => setExpanded(open ? null : key)}
                />
                {open && (
                  <div
                    role="group"
                    aria-label={label}
                    className="border-aomi-border ml-3 border-l pl-1"
                  >
                    <MenuList
                      search={key === "chain" ? "locations" : key + "s"}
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
        </div>
      </PopoverContent>
    </Popover>
  );
}
