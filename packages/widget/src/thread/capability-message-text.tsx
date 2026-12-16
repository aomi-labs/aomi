"use client";

import { useMessage, type TextMessagePartComponent } from "@assistant-ui/react";
import { AppWindowIcon, GlobeHemisphereWestIcon } from "@/icons/ui-icons";
import { useMemo, type FC } from "react";
import { SUPPORTED_CHAINS, getChainInfo, useControl } from "@aomi-labs/react";

import { resolveAgentIdentity, type CapabilityHint } from "@aomi-labs/client";
import { getAgentIcon } from "@/icons/agent-map";
import { getChainIcon } from "@/icons/chain-map";
import { getSkillIcon } from "@/icons/skills/skill-icons";
import { SolanaIcon } from "@/icons/chain-icons";
import { skillLabel } from "@/composer/capabilities/skill-label";
import { useOptionalAomiWalletNetworkPreferences } from "@/wallet/network-preferences";
import { useAomiWalletKit } from "@/wallet/context";
import {
  packageIcon,
  usePackagePickerItems,
  walletPickerItems,
} from "@/composer/capability-composer/catalog";
import { assetTags, takeTag } from "@/composer/capability-composer/asset-tags";
import { registerMessageTag } from "@/composer/capability-composer/clipboard";

export type RenderedCapability = CapabilityHint & {
  label: string;
  token: string;
  Icon: FC<{ className?: string }>;
  /** A token's chain, drawn after its `$SYMBOL` when a chain was tagged. */
  ChainMark?: FC<{ className?: string }>;
};

export type CapabilityTextSegment =
  | { type: "text"; text: string }
  | { type: "capability"; capability: RenderedCapability };

function capabilityHints(value: unknown): CapabilityHint[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is CapabilityHint => {
    if (!item || typeof item !== "object") return false;
    const candidate = item as Record<string, unknown>;
    return (
      (candidate.kind === "agent" ||
        candidate.kind === "package" ||
        candidate.kind === "chain" ||
        candidate.kind === "wallet" ||
        candidate.kind === "token" ||
        candidate.kind === "position") &&
      typeof candidate.id === "string"
    );
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

export function splitCapabilityText(
  text: string,
  capabilities: readonly RenderedCapability[],
  selected: readonly CapabilityHint[] = [],
): CapabilityTextSegment[] {
  const missingAgents = capabilities.filter(
    (capability) =>
      capability.kind === "agent" &&
      selected.some(
        (hint) => hint.kind === "agent" && hint.id === capability.id,
      ) &&
      !text.includes(capability.token),
  );
  text = [...missingAgents.map((agent) => agent.token), text].join(" ");
  const byToken = new Map<string, RenderedCapability>();
  for (const capability of capabilities) {
    // Saved hints precede the catalog. A second publisher with the same
    // display name must not take over a copied package.
    if (byToken.has(capability.token)) continue;
    byToken.set(capability.token, capability);
    // Messages saved before skills folded into packages wrote "✦ Name".
    if (capability.kind === "package")
      byToken.set(`✦ ${capability.label}`, capability);
  }
  const tokens = [...byToken.keys()].sort(
    (left, right) => right.length - left.length,
  );
  if (tokens.length === 0) return [{ type: "text", text }];

  const matcher = new RegExp(`(${tokens.map(escapeRegExp).join("|")})`, "gu");
  return text
    .split(matcher)
    .filter(Boolean)
    .map((part) => {
      const capability = byToken.get(part);
      return capability
        ? { type: "capability" as const, capability }
        : { type: "text" as const, text: part };
    });
}

export function useMessageCapabilityHints() {
  const rawHints = useMessage((state) => {
    const custom = state.metadata?.custom as
      | { aomiCapabilityHints?: unknown }
      | undefined;
    return custom?.aomiCapabilityHints;
  });
  return useMemo(() => capabilityHints(rawHints), [rawHints]);
}

export const CapabilityMessageText: TextMessagePartComponent = ({ text }) => {
  const hints = useMessageCapabilityHints();
  const { state } = useControl();
  const packageItems = usePackagePickerItems();
  const networkPreferences = useOptionalAomiWalletNetworkPreferences();
  const { wallets } = useAomiWalletKit();

  const segments = useMemo(() => {
    const assets = assetTags(hints);
    const walletItems = walletPickerItems(wallets);
    const catalogHints: CapabilityHint[] = [
      ...state.agentCards.map((agent) => ({
        kind: "agent" as const,
        id: `agent:${agent.agent}`,
      })),
      ...packageItems.map(({ id }) => ({ kind: "package" as const, id })),
      ...(networkPreferences?.supportedEvmChains ?? SUPPORTED_CHAINS).map(
        (chain) => ({ kind: "chain" as const, id: `eip155:${chain.id}` }),
      ),
      ...(networkPreferences?.supportedSolanaNetworks ?? []).map((network) => ({
        kind: "chain" as const,
        id: `solana:${network.id}`,
      })),
      ...walletItems.flatMap(({ id, walletIds }) =>
        (walletIds ?? [id]).map((walletId) => ({
          kind: "wallet" as const,
          id: walletId,
        })),
      ),
    ];
    const seen = new Set<string>();
    const capabilities = [
      ...hints,
      ...catalogHints,
    ].flatMap<RenderedCapability>((hint) => {
      const identity = `${hint.kind}:${hint.id}`;
      if (seen.has(identity)) return [];
      seen.add(identity);
      if (hint.kind === "agent") {
        const slug = hint.id.replace(/^agent:/u, "");
        const descriptor = state.agentCards.find(
          (agent) => agent.agent === slug,
        );
        const agentName = descriptor?.agent ?? slug;
        const info = resolveAgentIdentity(descriptor ?? agentName);
        const label = info.displayName;
        return [
          {
            ...hint,
            label,
            token: `▦ ${label}`,
            Icon: getAgentIcon(info.brandId) ?? AppWindowIcon,
          },
        ];
      }

      if (hint.kind === "package") {
        // A package no longer in the catalog, or a saved skill mention, is
        // named from its id.
        const item = packageItems.find((candidate) => candidate.id === hint.id);
        const label = item?.label ?? skillLabel({ name: hint.id });
        return [
          {
            ...hint,
            label,
            token: `▣ ${label}`,
            Icon: item?.Icon ?? getSkillIcon(hint.id) ?? packageIcon(),
          },
        ];
      }

      if (hint.kind === "token" || hint.kind === "position") return [];

      if (hint.kind === "wallet") {
        const wallet = walletItems.find((item) =>
          (item.walletIds ?? [item.id]).includes(hint.id),
        );
        if (!wallet) return [];
        return [
          {
            ...hint,
            label: wallet.label,
            token: `◈ ${wallet.label}`,
            Icon: wallet.Icon,
          },
        ];
      }

      if (hint.id.startsWith("eip155:")) {
        const chainId = Number(hint.id.slice("eip155:".length));
        const chain = getChainInfo(chainId);
        if (!chain) return [];
        return [
          {
            ...hint,
            label: chain.name,
            token: `◇ ${chain.name}`,
            Icon: getChainIcon(chainId) ?? GlobeHemisphereWestIcon,
          },
        ];
      }

      const networkId = hint.id.replace(/^solana:/u, "");
      const network = networkPreferences?.supportedSolanaNetworks.find(
        (candidate) => candidate.id === networkId,
      );
      if (!network) return [];
      return [
        {
          ...hint,
          label: network.label,
          token: `◇ ${network.label}`,
          Icon: SolanaIcon,
        },
      ];
    });
    for (const [token, matches] of assets)
      capabilities.push({ ...matches[0], token });
    return splitCapabilityText(text, capabilities, hints).map((segment) => {
      if (segment.type === "text") return segment;
      const asset = takeTag(assets, segment.capability.token);
      // Repeated tickers can refer to different deployments.
      const capability = asset
        ? { ...asset, token: segment.capability.token }
        : segment.capability;
      return { ...segment, capability, asset };
    });
  }, [
    hints,
    networkPreferences,
    packageItems,
    state.agentCards,
    text,
    wallets,
  ]);

  return (
    <span className="whitespace-pre-wrap">
      {segments.map((segment, index) =>
        segment.type === "text" ? (
          <span key={`text-${index}`}>{segment.text}</span>
        ) : (
          <span
            key={`${segment.capability.kind}-${segment.capability.id}-${index}`}
            data-message-tag=""
            ref={(node) =>
              registerMessageTag(node, {
                kind: segment.capability.kind,
                id: segment.capability.id,
                label: segment.capability.label,
                asset: segment.asset,
              })
            }
            // Plain inline text on the line's baseline; an inline-flex box
            // would take its baseline from the icon and ride high.
            className="text-aomi-accent-strong mx-0.5 whitespace-nowrap font-medium"
          >
            <segment.capability.Icon
              aria-hidden="true"
              className="mr-1 inline-block size-3.5 align-[-0.175em]"
            />
            {segment.capability.label}
            {segment.capability.ChainMark ? (
              <segment.capability.ChainMark
                aria-hidden="true"
                className="text-aomi-muted ml-1 inline-block size-3 align-[-0.1em]"
              />
            ) : null}
          </span>
        ),
      )}
    </span>
  );
};
