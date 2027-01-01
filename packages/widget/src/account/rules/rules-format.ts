import { AomiApiError, RULE_ERROR_CODES as CODES } from "@aomi-labs/client";

/** A failed rules request's code, or undefined for anything else. */
export const rulesErrorCode = (error: unknown): string | undefined =>
  error instanceof AomiApiError ? error.code : undefined;

const SIGN_IN = "Sign in on Aomi to change rules.";
const FAILURES: Record<string, string> = {
  [CODES.changed]: "The rules changed. Check them again.",
  [CODES.unchanged]: "Nothing changed.",
  [CODES.changeNotFound]: "This change doesn’t exist.",
  [CODES.changeNotOpen]: "This change was already decided.",
  [CODES.changeExpired]: "This change expired.",
  [CODES.walletNotFound]: "This wallet no longer exists.",
  [CODES.walletArchived]: "This wallet is archived.",
  [CODES.tooMany]: "A wallet holds at most 100 rules.",
  [CODES.twice]: "That is already there.",
  [CODES.action]: "That limit doesn’t work here.",
  [CODES.amount]: "Enter an amount above zero.",
  [CODES.token]: "Choose a token.",
  [CODES.position]: "That market isn’t in this app.",
  [CODES.chain]: "That chain isn’t supported.",
  [CODES.address]: "That isn’t a valid address.",
  [CODES.addressChain]: "That address isn’t on this chain.",
  [CODES.name]: "Keep the name under 60 characters.",
  scope_denied: SIGN_IN,
  owner_session_required: SIGN_IN,
  guest_account: SIGN_IN,
};

/** What a refused rules request means for the person on the page. */
export function rulesFailure(error: unknown, fallback: string): string {
  const code = rulesErrorCode(error);
  return (code && FAILURES[code]) ?? fallback;
}
