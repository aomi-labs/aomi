import { AomiApiError, type AomiRuleAdminWallet } from "@aomi-labs/client";

/** `23 h`, `40 min`, or null once the time has passed. */
export function timeUntil(
  unixSeconds: number,
  now = Date.now(),
): string | null {
  const seconds = unixSeconds - Math.floor(now / 1000);
  if (seconds <= 0) return null;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)} h`;
  return `${Math.max(1, Math.floor(seconds / 60))} min`;
}

export const sameWallet = (
  wallet: Pick<AomiRuleAdminWallet, "family" | "address">,
  family: string,
  address: string | undefined,
) =>
  Boolean(address) &&
  wallet.family === family &&
  (family === "evm"
    ? wallet.address.toLowerCase() === address!.toLowerCase()
    : wallet.address === address);

/** A failed rules request's code, or undefined for anything else. */
export const rulesErrorCode = (error: unknown): string | undefined =>
  error instanceof AomiApiError ? error.code : undefined;

const FAILURES: Record<string, string> = {
  rules_app_unknown: "That app isn't available.",
  rules_token_unknown: "That token isn't supported.",
  rules_address_invalid: "That isn't a valid address.",
  rules_chain_invalid: "That chain isn't supported.",
  rules_duplicate: "That rule is already there.",
  rules_already_ended: "Pick an end date in the future.",
  rules_limit_incomplete: "A limit needs a token.",
  rules_amount_invalid: "Enter an amount above zero.",
  rules_action_place_mismatch: "Send goes only to an address.",
  rules_name_too_long: "Keep the name under 60 characters.",
  rules_too_many: "A wallet holds at most 100 rules.",
  rules_change_rate_limited:
    "Too many changes were filed in the last hour. Try again later.",
  rules_admin_wallet_not_linked: "Link that wallet to your account first.",
  rules_connection_invalid: "That connection can't use this wallet.",
  agent_wallet_not_found: "This wallet no longer exists.",
  rules_change_not_found: "This change doesn't exist.",
  rules_change_not_open: "This change was already decided.",
  rules_changed: "The rules changed. Review them again.",
  rules_change_pending:
    "A change is already waiting. Approve or decline it first.",
  rules_signature_required: "This change needs a wallet signature.",
  rules_signature_invalid: "That signature doesn't match the admin wallet.",
  login_stale: "For a rule change, sign in again.",
  scope_denied: "Sign in on Aomi to change rules.",
  owner_session_required: "Sign in on Aomi to change rules.",
  guest_account: "Sign in on Aomi to change rules.",
};

/** A failure with its own words for the owner. */
export class RuleChangeError extends Error {}

/** What a refused rules request means for the person on the page. */
export function rulesFailure(error: unknown, fallback: string): string {
  if (error instanceof RuleChangeError) return error.message;
  const code = rulesErrorCode(error);
  return (code && FAILURES[code]) ?? fallback;
}
