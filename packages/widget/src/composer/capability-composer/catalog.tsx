"use client";
import { useEffect, useMemo, useRef, type FC } from "react";
import { AppWindowIcon, GlobeHemisphereWestIcon } from "@/icons/ui-icons";
import {
  PACKAGE_EVM_CHAINS,
  isTestnetChain,
  packageMentions,
  shortAddress,
  type AomiPublicPackage,
} from "@aomi-labs/client";
import {
  SUPPORTED_CHAINS,
  getChainInfo,
  useControl,
  useDisplayQuery,
  useOptionalAomiRuntime,
} from "@aomi-labs/react";
import { useAccountOverview } from "@/account/account-overview";
import {
  packageCatalogQuery,
  publicPackageQuery,
} from "@/library/use-package-catalog";
import { useAomi, useShellAomi } from "@/account/transport";
import {
  walletName,
  familyTag,
  savedBrand,
  walletGroups,
} from "@/account/account-management/wallet-model";
import { resolveAgentIdentity } from "@aomi-labs/client";
import { evmNetworkDescription } from "@/controls/network-metadata";
import { getAgentIcon } from "@/icons/agent-map";
import { PackageMark } from "@/icons/package-mark";
import { getChainIcon } from "@/icons/chain-map";
import { packageIconUrl } from "@/icons/preview-package-icons";
import { SolanaIcon } from "@/icons/chain-icons";
import { useOptionalAomiWalletNetworkPreferences } from "@/wallet/network-preferences";
import { useAomiWalletKit } from "@/wallet/context";
import type { SvmNetworkOption } from "@/wallet/types";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { useCapabilityComposer } from "./provider";
import { walletPickerIcon } from "./wallet-icon";
import type { PickerItem } from "./model";
import { resolveAutoModel } from "@/controls/model-metadata";

const chainWords = new Map(
  [...PACKAGE_EVM_CHAINS].map(([word, id]) => [id, word]),
);

/**
 * The account's wallets as picker rows, from the wallet kit's list (the same
 * list as the backend's `[[WALLETS]]`, which leaves archived wallets out),
 * grouped as the account list groups them: a wallet with an EVM and an SVM
 * address is one row. The item id is the first address's `w_N` id and
 * `walletIds` holds every address's, which the model passes as `wallet_id`.
 */
export function walletPickerItems(rows: readonly WalletRow[]): PickerItem[] {
  const groups = walletGroups(
    rows.filter((row) => row.linked && row.linkedWalletId).map(savedBrand),
  );
  return groups.map(({ title, rows: own }) => {
    const walletIds = own.map((row) => `w_${row.linkedWalletId}`);
    const [first] = own;
    const agent = walletName(first);
    return {
      key: `wallet:${walletIds[0]}`,
      kind: "wallet" as const,
      id: walletIds[0],
      walletIds,
      walletAddresses: own.map((row) => row.address),
      label: groups.some((group) => group.rows !== own && group.title === title)
        ? title + " · " + shortAddress(first.address)
        : title,
      description:
        own.length > 1
          ? own.map((row) => shortAddress(row.address)).join(" · ")
          : `${shortAddress(first.address)} · ${first.kind === "agent" ? agent : familyTag(first.family)}`,
      // Not the family or agent words: "solana" should find the chain first.
      searchText: `${title} ${own.map((row) => row.address).join(" ")}`,
      Icon: walletPickerIcon(agent),
    };
  });
}

/**
 * One icon component per `icon_url`, kept for the page's life: a refetched
 * catalog then hands back the same component, so a tag already on screen keeps
 * its mark instead of remounting and repainting it.
 */
const packageIcons = new Map<string, FC<{ className?: string }>>();

export function packageIcon(
  iconUrl?: string | null,
): FC<{ className?: string }> {
  const key = iconUrl ?? "";
  let Icon = packageIcons.get(key);
  if (!Icon) {
    Icon = function PackageRowIcon({ className }) {
      return <PackageMark iconUrl={iconUrl} className={className} />;
    };
    packageIcons.set(key, Icon);
  }
  return Icon;
}

/** Package rows (`packageMentions`) for the picker, with their icons. */
export function packagePickerItems(
  rows: readonly AomiPublicPackage[],
): PickerItem[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return packageMentions(rows).map(({ id, label, description, searchText }) => {
    const row = byId.get(id)!;
    const iconUrl = packageIconUrl(row);
    return {
      key: `package:${id}`,
      kind: "package",
      id,
      label,
      description,
      fullDescription: row.description,
      searchText,
      Icon: packageIcon(iconUrl),
      iconUrl,
    };
  });
}

/**
 * The packages "@" offers. Signed in: the account's packages that are on in
 * this chat (the Library's read; the runtime loads only those). A guest: the
 * public catalog, nothing tied to an account.
 */
export function usePackagePickerItems({
  includeInactive = false,
}: { includeInactive?: boolean } = {}): PickerItem[] {
  return usePickerCatalog({ includeInactive }).items;
}

function usePickerCatalog({
  includeInactive,
  history = false,
}: {
  includeInactive: boolean;
  history?: boolean;
}) {
  const accountUserId = useAccountOverview()?.user.user_id;
  const shell = useShellAomi();
  const aomi = useAomi();
  const runtime = useOptionalAomiRuntime();
  // A chat the server has not stored yet reads `aomi/main`'s rows, as the Library does.
  const threadId =
    runtime && runtime.isRemoteThread?.(runtime.currentThreadId)
      ? runtime.currentThreadId
      : undefined;
  const account = useDisplayQuery({
    ...packageCatalogQuery(shell, accountUserId, threadId),
    enabled: accountUserId != null,
  });
  const own = useMemo(
    () =>
      account.data?.packages.filter(
        (row) => row.enabled || (includeInactive && row.available),
      ),
    [account.data, includeInactive],
  );
  // A transcript can outlive every package in the agent's list. Consult the
  // public catalog for marks only. It never grants a picker entry.
  const listed = accountUserId == null || (history && own?.length === 0);
  const publicRows = useDisplayQuery({
    ...publicPackageQuery(aomi),
    enabled: listed,
  });
  const rows = accountUserId == null ? publicRows.data : own;
  // Sending a new chat's first message gives it a server id, so the account
  // read re-keys and reloads. Until it lands, keep this account's last rows:
  // otherwise the sent message loses its tag and mark for a moment.
  const last = useRef<{ account?: string; rows: AomiPublicPackage[] }>(
    undefined,
  );
  useEffect(() => {
    if (rows) last.current = { account: accountUserId, rows };
  }, [accountUserId, rows]);
  const kept = last.current;
  const shown =
    rows ?? (kept?.account === accountUserId ? kept?.rows : undefined);
  const items = useMemo(() => packagePickerItems(shown ?? []), [shown]);
  const loading = (listed ? publicRows : account).isLoading;
  return { items, shown, loading, listed: publicRows.data };
}

/** The account's marks win over cached public rows, including a known absence. */
export function useTracePackages() {
  const { items, shown, listed, loading } = usePickerCatalog({
    includeInactive: true,
    history: true,
  });
  const urls = useMemo(() => {
    if (loading && !shown?.length) return null;
    const marks = new Map<string, string | null>();
    for (const row of listed ?? []) marks.set(row.id, packageIconUrl(row));
    if (shown !== listed)
      for (const row of shown ?? []) marks.set(row.id, packageIconUrl(row));
    return marks;
  }, [shown, listed, loading]);
  return { packages: items, urls };
}

const NO_SOLANA: readonly SvmNetworkOption[] = [];

/** The networks "@" offers. Workflow pickers read the same list. */
export function useChatNetworks() {
  const preferences = useOptionalAomiWalletNetworkPreferences();
  return {
    evm: preferences?.supportedEvmChains ?? SUPPORTED_CHAINS,
    solana: preferences?.supportedSolanaNetworks ?? NO_SOLANA,
  };
}

export function useCapabilityCatalog(): PickerItem[] {
  const { allowAgentMentions } = useCapabilityComposer();
  const { state, getCurrentThreadControl } = useControl();
  const control = getCurrentThreadControl();
  const model =
    control.modelMode === "auto" || control.model === null
      ? resolveAutoModel(state.availableModels)
      : control.model;
  const networks = useChatNetworks();
  const packageItems = usePackagePickerItems();
  const { wallets } = useAomiWalletKit();
  const items = useMemo<PickerItem[]>(() => {
    const agentItems: PickerItem[] = allowAgentMentions
      ? state.agentCards.map((agent) => {
          const info = resolveAgentIdentity(agent);
          const metadata = agent.metadata;
          const known =
            typeof metadata?.fundedModelOnly === "boolean" &&
            Array.isArray(metadata.sponsoredModelIds);
          const disabled =
            !known ||
            (metadata.fundedModelOnly === true &&
              (!model ||
                !(metadata.sponsoredModelIds as string[]).includes(model)));
          const chainSearch = "";
          const sourceId = `agent:${agent.agent}`;
          const description = !known
            ? "Checking model availability…"
            : disabled
              ? "Choose a sponsored model"
              : agent.agent;
          return {
            key: `agent:${sourceId}`,
            kind: "agent" as const,
            id: sourceId,
            label: info.displayName,
            description: agent.includes_unverified
              ? `${description} · Includes unverified packages`
              : description,
            disabled,
            agentName: agent.agent,
            searchText: `${agent.agent} ${agent.display_name ?? ""} ${info.displayName} ${chainSearch}`,
            Icon: getAgentIcon(info.brandId) ?? AppWindowIcon,
          };
        })
      : [];
    const chainItems: PickerItem[] = [
      ...networks.evm.map((chain) => ({
        key: `chain:eip155:${chain.id}`,
        kind: "chain" as const,
        id: `eip155:${chain.id}`,
        label: chain.name,
        description: evmNetworkDescription(chain),
        chainTarget: { family: "evm" as const, chainId: chain.id },
        searchText: `${chain.name} evm ${chain.id} ${chainWords.get(chain.id) ?? ""} ${getChainInfo(chain.id)?.ticker ?? ""}`,
        testnet: isTestnetChain(chain),
        Icon: getChainIcon(chain.id) ?? GlobeHemisphereWestIcon,
      })),
      ...networks.solana.map((network) => ({
        key: `chain:solana:${network.id}`,
        kind: "chain" as const,
        id: `solana:${network.id}`,
        label: network.label,
        description: `Solana network · ${network.cluster.replace("solana:", "")}`,
        chainTarget: {
          family: "svm" as const,
          networkId: network.id,
        },
        searchText: `${network.label} solana svm ${network.id}`,
        testnet: network.cluster !== "solana:mainnet",
        Icon: SolanaIcon,
      })),
    ];
    return [
      ...agentItems,
      ...packageItems,
      ...chainItems,
      ...walletPickerItems(wallets),
    ];
  }, [
    allowAgentMentions,
    networks.evm,
    networks.solana,
    packageItems,
    state.agentCards,
    model,
    wallets,
  ]);

  return items;
}
