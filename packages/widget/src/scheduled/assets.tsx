"use client";

import { useState } from "react";
import {
  normalizeSolanaCluster,
  parseAomiReference,
  shortAddress,
  tokenChainLabel,
} from "@aomi-labs/client";
import { useChatNetworks } from "@/composer/capability-composer/catalog";
import { MarkStack } from "@/icons/mark-stack";
import { Menu, type MenuOption } from "@/ui/aomi/menu";
import {
  deploymentKey,
  tokenMark,
  useTokenSearch,
} from "@/composer/capability-composer/tokens";
import { SolanaIcon } from "@/icons/chain-icons";
import { getChainIcon } from "@/icons/chain-map";
import { CoinIcon, GlobeHemisphereWestIcon } from "@/icons/ui-icons";

// The chat composer's networks. Persist canonical ids, never display names.
export function useWorkflowNetworks() {
  const { evm, solana } = useChatNetworks();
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

export type ChosenToken = {
  symbol: string;
  icon: string | null;
  decimals?: number;
};

export function TokenField({
  name,
  value,
  selected,
  chain,
  networks,
  onChange,
}: {
  name: string;
  value: string;
  selected?: ChosenToken;
  chain?: string;
  networks: Networks;
  onChange: (value: string, token: ChosenToken) => void;
}) {
  const [query, setQuery] = useState<string | null>(null);
  const results = useTokenSearch(query, chain);
  const tokens = new Map<string, ChosenToken>();
  const options: MenuOption[] = [];
  // A catalog row identifies an asset. Only a deployment can bind an input.
  for (const { token, Icon } of results.items) {
    if (!token) continue;
    const branches: MenuOption[] = [];
    for (const deployment of token.deployments) {
      const id = deploymentKey(deployment);
      if (!validDeployment(id, networks, chain) || tokens.has(id)) continue;
      const network = networks.find((n) => n.id === id.split("/")[0])!;
      tokens.set(id, {
        symbol: token.symbol,
        icon: token.icon,
        decimals: deployment.decimals,
      });
      branches.push({
        id,
        label: network.label,
        leading: network.leading,
        keywords: id,
        detail:
          deployment.address === "native"
            ? "Native"
            : shortAddress(deployment.address),
      });
    }
    const first = branches[0];
    if (!first) continue;
    const multiple = branches.length > 1;
    options.push({
      id: first.id,
      label: token.symbol,
      leading: <Icon className="size-4" />,
      detail: multiple ? token.name : [first.label, first.detail].join(" · "),
      branches: multiple ? branches : undefined,
      keywords: multiple ? undefined : first.id,
      trailing: multiple ? (
        <MarkStack marks={branches.map((b) => b.leading)} />
      ) : (
        first.leading
      ),
    });
  }
  const Mark = selected && tokenMark(selected.icon, selected.symbol);
  return (
    <Menu
      look="field"
      label={name}
      search="tokens"
      value={value}
      disabled={chain === ""}
      placeholder={
        <>
          <CoinIcon size={16} />
          {chain === "" ? "Choose a network first" : "Select token"}
        </>
      }
      trigger={
        selected && Mark && value ? (
          <span title={value} className="flex min-w-0 items-center gap-2">
            <Mark className="size-4 shrink-0" />
            <span className="truncate">
              {selected.symbol}{" "}
              <span className="text-aomi-muted">
                on {tokenChainLabel(value.split("/")[0]!)}
              </span>
            </span>
          </span>
        ) : undefined
      }
      options={options}
      onOpenChange={(open) => setQuery(open ? "" : null)}
      onQuery={setQuery}
      message={
        results.status === "loading"
          ? "Finding tokens…"
          : results.status === "failed"
            ? "Couldn’t load tokens."
            : undefined
      }
      onChange={(id) => {
        const token = tokens.get(id);
        if (token) onChange(id, token);
      }}
    />
  );
}
