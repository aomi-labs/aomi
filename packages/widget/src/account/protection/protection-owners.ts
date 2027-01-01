import type { AomiProtection } from "@aomi-labs/client";
import type { Owners } from "./owner-strip";
import { familyOf, ownerKey } from "./protection-model";

export const ownersOf = ({ owners }: AomiProtection): Owners => ({
  evm: owners.evm ?? undefined,
  svm: owners.solana ?? undefined,
});

/** The families this wallet has a chain on where protection is or can be. */
export const ownedFamilies = (protection: AomiProtection) =>
  (["evm", "svm"] as const).filter(
    (family) =>
      protection.owners[ownerKey(family)] ||
      protection.chains.some(
        ({ chain, offered }) => offered && familyOf(chain) === family,
      ),
  );
