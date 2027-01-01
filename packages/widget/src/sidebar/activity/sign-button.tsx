import { BrandMark } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { AomiMark } from "@/ui/aomi-mark";

/** The longest wallet name a button still says. */
const NAME_CAP = 12;

/** The logo of the wallet that signs, at the left of the button that asks it. */
export const SignerLogo = ({ brand = "" }: { brand?: string }) =>
  brand === AGENT_WALLET ? (
    // In the button's own ink, so it shows on the dark fill.
    <span
      data-wallet-brand="agent"
      className="flex size-4 shrink-0 items-center justify-center"
    >
      <AomiMark size={14} className="text-current" />
    </span>
  ) : (
    <span className="flex shrink-0 [&_svg]:text-current">
      <BrandMark brand={brand} size={16} box={16} />
    </span>
  );

/** What a button says when another wallet has to sign: `Switch to Rabby`,
 * `Switch wallet` for a long name or none, `Switch account` within the same wallet. */
export const switchLabel = (name: string | undefined, sameWallet = false) =>
  sameWallet
    ? "Switch account"
    : !name || name.length > NAME_CAP
      ? "Switch wallet"
      : `Switch to ${name}`;
