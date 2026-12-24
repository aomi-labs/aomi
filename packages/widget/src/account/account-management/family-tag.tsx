import type { WalletFamily } from "@/wallet/types";
import { StatusPill } from "@/ui/aomi/status-pill";
import { familyTag } from "./wallet-model";

export function FamilyTag({ family }: { family: WalletFamily }) {
  return <StatusPill>{familyTag(family)}</StatusPill>;
}
