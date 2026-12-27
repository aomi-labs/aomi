import type { PersistedRegistryV1, WalletRegistryState } from "./types";
import { REGISTRY_STORAGE_KEY } from "./types";
import { toRegistryFamily } from "@/wallet/wallet-utils";

// The active address pre-registry builds saved.
const LEGACY_ACTIVE_EVM_ADDRESS_KEY = "aomi.wallet.active-evm-address";

export type LoadPersistedOptions = {
  migrateDestructively?: boolean;
};

function isPersistedRegistryV1(value: unknown): value is PersistedRegistryV1 {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<PersistedRegistryV1>;
  return (
    candidate.version === 1 &&
    typeof candidate.active === "object" &&
    candidate.active !== null &&
    Array.isArray(candidate.droppedAddresses)
  );
}

function normalizePersisted(value: PersistedRegistryV1): PersistedRegistryV1 {
  return {
    ...value,
    order: Array.isArray(value.order)
      ? value.order
          .filter((item) => {
            const family = (item as { family?: unknown } | null)?.family;
            return (
              item &&
              (family === "evm" || family === "svm") &&
              typeof item.stableId === "string" &&
              typeof item.address === "string"
            );
          })
          .map((item) => {
            const registryFamily = toRegistryFamily(item.family);
            return {
              family: registryFamily,
              stableId: item.stableId,
              address:
                registryFamily === "evm"
                  ? item.address.toLowerCase()
                  : item.address,
            };
          })
      : [],
    providerSessionDetached: value.providerSessionDetached ?? false,
  };
}

function readStorage(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Best effort: wallet preferences should never break rendering.
  }
}

function removeStorage(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Best effort.
  }
}

function migrateLegacyKeys(
  storageKey: string,
  options: LoadPersistedOptions,
): PersistedRegistryV1 | null {
  const legacyActiveEvm = readStorage(LEGACY_ACTIVE_EVM_ADDRESS_KEY);
  if (!legacyActiveEvm) return null;

  const migrated: PersistedRegistryV1 = {
    version: 1,
    active: { evm: { address: legacyActiveEvm.toLowerCase() } },
    droppedAddresses: [],
    order: [],
    providerSessionDetached: false,
  };

  writeStorage(storageKey, JSON.stringify(migrated));
  if (options.migrateDestructively)
    removeStorage(LEGACY_ACTIVE_EVM_ADDRESS_KEY);
  return migrated;
}

export function loadPersisted(
  storageKey = REGISTRY_STORAGE_KEY,
  options: LoadPersistedOptions = {},
): PersistedRegistryV1 | null {
  try {
    let raw = readStorage(storageKey);
    // A provider session must never inherit anonymous or global disconnects.
    if (!raw && storageKey.endsWith(":providerWalletRegistry")) return null;
    if (!raw && storageKey.startsWith("aomi:v2:")) {
      raw = readStorage(REGISTRY_STORAGE_KEY);
      if (raw) {
        writeStorage(storageKey, raw);
        removeStorage(REGISTRY_STORAGE_KEY);
      }
    }
    if (!raw) return migrateLegacyKeys(storageKey, options);
    const parsed: unknown = JSON.parse(raw);
    return isPersistedRegistryV1(parsed) ? normalizePersisted(parsed) : null;
  } catch {
    return null;
  }
}

export function toPersisted(state: WalletRegistryState): PersistedRegistryV1 {
  return {
    version: 1,
    active: {
      ...(state.activeByFamily.evm
        ? {
            evm: {
              address: state.activeByFamily.evm.address.toLowerCase(),
              stableId: state.activeByFamily.evm.stableId,
            },
          }
        : {}),
      ...(state.activeByFamily.svm
        ? {
            svm: {
              address: state.activeByFamily.svm.address,
              stableId: state.activeByFamily.svm.stableId,
            },
          }
        : {}),
    },
    order: state.connectionOrder.map((item) => ({
      family: item.family,
      stableId: item.stableId,
      address:
        item.family === "evm" ? item.address.toLowerCase() : item.address,
    })),
    droppedAddresses: state.intents.droppedAddresses.map((item) =>
      item.toLowerCase(),
    ),
    providerSessionDetached: state.intents.providerSessionDetached,
  };
}

export function savePersisted(
  state: WalletRegistryState,
  storageKey = REGISTRY_STORAGE_KEY,
): void {
  writeStorage(storageKey, JSON.stringify(toPersisted(state)));
}
