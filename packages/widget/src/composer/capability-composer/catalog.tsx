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
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { useCapabilityComposer } from "./provider";
import { walletPickerIcon } from "./wallet-icon";
import type { PickerItem } from "./model";
import { resolveAutoModel } from "@/controls/model-metadata";

const chainWords = new Map(
  [...PACKAGE_EVM_CHAINS].map(([word, id]) => [id, word]),
);

// Chat names a wallet by the app saved with it, not the extension connected
// right now: one address can sit in several apps, and a reply must read the
// same on every device and match its trace. Signing surfaces keep the live
// brand.
const savedBrand = (row: WalletRow): WalletRow =>
  row.kind === "external" && row.walletApp
    ? { ...row, brand: row.walletApp }
    : row;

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
    return {
      key: `package:${id}`,
      kind: "package",
      id,
      label,
      description,
      fullDescription: row.description,
      searchText,
      Icon: packageIcon(packageIconUrl(row)),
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
  const publicRows = useDisplayQuery({
    ...publicPackageQuery(aomi),
    enabled: accountUserId == null,
  });
  const rows = useMemo(
    () =>
      accountUserId != null
        ? account.data?.packages.filter(
            (row) => row.enabled || (includeInactive && row.available),
          )
        : publicRows.data,
    [accountUserId, account.data, publicRows.data, includeInactive],
  );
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
  return useMemo(() => packagePickerItems(shown ?? []), [shown]);
}

export function useCapabilityCatalog(): PickerItem[] {
  const { allowAgentMentions } = useCapabilityComposer();
  const { state, getCurrentThreadControl } = useControl();
  const control = getCurrentThreadControl();
  const model =
    control.modelMode === "auto" || control.model === null
      ? resolveAutoModel(state.availableModels)
      : control.model;
  const networkPreferences = useOptionalAomiWalletNetworkPreferences();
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
    const evmChains =
      networkPreferences?.supportedEvmChains ?? SUPPORTED_CHAINS;
    const chainItems: PickerItem[] = [
      ...evmChains.map((chain) => ({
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
      ...(networkPreferences?.supportedSolanaNetworks ?? []).map((network) => ({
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
    networkPreferences,
    packageItems,
    state.agentCards,
    model,
    wallets,
  ]);

  return items;
}
