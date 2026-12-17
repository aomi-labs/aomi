"use client";

import { useState } from "react";
import {
  normalizeSolanaCluster,
  parseAomiReference,
  tokenChainLabel,
} from "@aomi-labs/client";
import { SUPPORTED_CHAINS } from "@aomi-labs/react";
import { TokenRowBody } from "@/composer/capability-composer/picker";
import {
  deploymentKey,
  tokenPickerItem,
  useTokenSearch,
} from "@/composer/capability-composer/tokens";
import { SolanaIcon } from "@/icons/chain-icons";
import { getChainIcon } from "@/icons/chain-map";
import { CaretDownIcon, GlobeHemisphereWestIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { Popover, PopoverTrigger, PopoverContent } from "@/ui/popover";
import { useAomiWalletKit } from "@/wallet/context";
import { useOptionalAomiWalletNetworkPreferences } from "@/wallet/network-preferences";
import { fieldClass } from "./workflows";

// Resolve the same networks as the chat composer. Persist canonical ids, never display names.
export function useWorkflowNetworks() {
  const preferences = useOptionalAomiWalletNetworkPreferences();
  const kit = useAomiWalletKit();
  const evm =
    preferences?.supportedEvmChains ??
    kit.supportedNetworks?.evm ??
    kit.supportedChains ??
    SUPPORTED_CHAINS;
  const solana =
    preferences?.supportedSolanaNetworks ?? kit.supportedNetworks?.solana ?? [];
  return [
    ...evm.map((chain) => {
      const Icon = getChainIcon(chain.id) ?? GlobeHemisphereWestIcon;
      return {
        id: "eip155:" + chain.id,
        label: chain.name,
        leading: <Icon className="size-4" />,
      };
    }),
    ...solana.flatMap((network) => {
      const id = normalizeSolanaCluster(network.cluster);
      return id
        ? [
            {
              id,
              label: network.label,
              leading: <SolanaIcon className="size-4" />,
            },
          ]
        : [];
    }),
  ];
}

type Networks = ReturnType<typeof useWorkflowNetworks>;

export function validDeployment(
  value: string,
  networks: Networks,
  chain?: string,
) {
  const token = parseAomiReference("token:" + value);
  return (
    token?.kind === "token" &&
    value === token.chain + "/" + token.address &&
    (!chain || token.chain === chain) &&
    networks.some((n) => n.id === token.chain)
  );
}

export function TokenField({
  name,
  value,
  symbol,
  chain,
  networks,
  onChange,
}: {
  name: string;
  value: string;
  symbol?: string;
  chain?: string;
  networks: Networks;
  onChange: (value: string, symbol: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, query] = useState("");
  const results = useTokenSearch(open ? search : null, chain);
  // An unscoped symbol can have several deployments. Let the user choose the exact one.
  const options = results.items.flatMap(({ token }) =>
    token
      ? token.deployments.flatMap((deployment) => {
          const id = deploymentKey(deployment);
          if (!validDeployment(id, networks, chain)) return [];
          const item = tokenPickerItem(
            { ...token, deployments: [deployment] },
            true,
          );
          return [{ id, item }];
        })
      : [],
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(fieldClass, "flex items-center justify-between gap-2")}
        aria-label={name}
        title={value || undefined}
        disabled={chain === ""}
      >
        <span className="truncate">
          {value && symbol
            ? symbol + " · " + tokenChainLabel(value.split("/")[0]!)
            : chain === ""
              ? "Choose a network first"
              : "Select token"}
        </span>
        <CaretDownIcon size={14} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-80 w-[min(360px,80vw)] overflow-auto p-1.5"
      >
        <input
          className={fieldClass}
          value={search}
          aria-label="Search tokens"
          onChange={(e) => query(e.target.value)}
          placeholder="Search tokens"
        />
        {results.status === "loading" ? (
          <p className="type-meta p-2">Finding tokens…</p>
        ) : options.length ? (
          options.map(({ id, item }) => (
            <button
              type="button"
              className="aomi-menu-row flex w-full items-center gap-1 p-2"
              key={id}
              onClick={() => {
                onChange(id, item.label);
                setOpen(false);
              }}
            >
              <TokenRowBody item={item} token={item.token!} />
            </button>
          ))
        ) : (
          <p className="type-meta text-aomi-muted p-2">
            {results.status === "failed"
              ? "Couldn’t load tokens."
              : "No matching tokens."}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
