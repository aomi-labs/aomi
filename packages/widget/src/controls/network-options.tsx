"use client";

import { normalizeSolanaCluster } from "@aomi-labs/client";
import { useChatNetworks } from "@/composer/capability-composer/catalog";
import { SolanaIcon } from "@/icons/chain-icons";
import { getChainIcon } from "@/icons/chain-map";
import { GlobeHemisphereWestIcon } from "@/icons/ui-icons";

/** The chat's networks as picker options, by CAIP-2 id. */
export function useNetworkOptions() {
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
