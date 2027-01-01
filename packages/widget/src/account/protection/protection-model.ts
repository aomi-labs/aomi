import {
  AomiApiError,
  PROTECTION_ERROR_CODES as CODES,
  tokenChainLabel,
  type AomiProtection,
  type AomiProtectionChain,
  type AomiProtectionPlan,
  type AomiProtectionPlanLine,
  type AomiProtectionStep,
  type AomiRuleCatalog,
  type AomiRules,
} from "@aomi-labs/client";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import type { AomiWalletKit, WalletFamily } from "@/wallet/types";
import { walletKey } from "@/wallet/wallet-utils";
import { walletName } from "@/account/account-management/wallet-model";

export const familyOf = (chain: string): WalletFamily =>
  chain.startsWith("eip155:") ? "evm" : "svm";
/** The family's name in the protection API. */
export const ownerKey = (family: WalletFamily) =>
  family === "evm" ? ("evm" as const) : ("solana" as const);

const unique = <T>(items: readonly T[]) => [...new Set(items)];
/** `Base`, `Base and Solana`, `5 chains`. */
export const chainWords = (chains: readonly string[]) =>
  chains.length > 3
    ? `${chains.length} chains`
    : chains
        .map(tokenChainLabel)
        .join(", ")
        .replace(/, ([^,]+)$/, " and $1");

/** The person still has to sign it. */
export const isUnsigned = ({ state }: Pick<AomiProtectionStep, "state">) =>
  state === "todo" || state === "asked" || state === "rejected";
/** Signed, and not read back from the chain yet. */
const isUnderway = ({ state }: Pick<AomiProtectionStep, "state">) =>
  state === "signed" || state === "sent";

/** The step whose turn it is; the last one once all are signed. */
export const currentStep = (plan: AomiProtectionPlan) =>
  plan.steps.find(({ id }) => id === plan.next?.step) ??
  plan.steps.find(isUnsigned);

/** The same chain, part and words, whatever id a newer plan gave it. */
export const sameStep = (
  a: AomiProtectionStep | undefined,
  b: AomiProtectionStep | undefined,
) => {
  const said = (step: AomiProtectionStep) =>
    JSON.stringify([
      step.chain,
      step.part,
      step.signer,
      step.title,
      step.text,
      step.lines,
    ]);
  return Boolean(a && b && said(a) === said(b));
};

export const protectedChains = ({ chains }: AomiProtection) =>
  chains.filter(({ state }) => state === "on").map(({ chain }) => chain);
/** Where protection can be turned on now. */
export const openChains = ({ chains }: AomiProtection) =>
  chains.filter(({ state, offered }) => state === "off" && offered);

/** Where it isn't offered and was never asked for, silence means nothing. */
const isSilent = ({ state, offered, parts }: AomiProtectionChain) =>
  state === "unread" && !offered && !parts.length;
/** Chains it may be on that don't answer now. */
export const unreadChains = ({ chains }: AomiProtection) =>
  chains.filter((chain) => chain.state === "unread" && !isSilent(chain));
/** Chains with something to say about it. */
export const knownChains = ({ chains }: AomiProtection) =>
  chains.filter((chain) => chain.state !== "off" && !isSilent(chain));
/** Chains where somebody signed for it: these can be turned off. */
export const heldChains = ({ chains }: AomiProtection) =>
  chains.filter(
    ({ state, parts }) =>
      state !== "off" && (state !== "unread" || parts.length > 0),
  );

/** What the owner has to know about a wallet's protection, most urgent first. */
export type ProtectionStanding =
  | { is: "sign"; chains: string[]; rules: boolean; text: string | null }
  | { is: "wait"; chains: string[] }
  | { is: "unread"; chain: AomiProtectionChain }
  | { is: "on"; chains: string[] }
  | { is: "off" };

export function standingOf(
  protection: AomiProtection,
  rules: AomiRules | null,
): ProtectionStanding {
  const { open, chains } = protection;
  const steps = open?.steps ?? [];
  const unsigned = unique(steps.filter(isUnsigned).map(({ chain }) => chain));
  const underway = unique(
    steps
      .filter(isUnderway)
      .map(({ chain }) => chain)
      .filter((chain) => !unsigned.includes(chain)),
  );
  // Saved rules a chain doesn't have yet, also when nobody asked for a plan. A
  // rule that was removed has no row to say so: the chain's own parts do.
  const behind = unique([
    ...(rules ? waitingOf(rules) : []),
    ...chains
      .filter(
        ({ state, parts }) =>
          state === "on" && parts.some((part) => part.state === "asked"),
      )
      .map(({ chain }) => chain),
  ]).filter((chain) => !underway.includes(chain) && !unsigned.includes(chain));
  if (unsigned.length)
    return {
      is: "sign",
      chains: unsigned,
      rules: open?.kind === "rules",
      text: open?.text || null,
    };
  if (behind.length)
    return { is: "sign", chains: behind, rules: true, text: null };
  const moving = unique([
    ...underway,
    ...chains
      .filter(({ state }) => state === "changing" || state === "waiting")
      .map(({ chain }) => chain),
  ]);
  if (moving.length) return { is: "wait", chains: moving };
  const [unread] = unreadChains(protection);
  if (unread) return { is: "unread", chain: unread };
  const on = protectedChains(protection);
  return on.length ? { is: "on", chains: on } : { is: "off" };
}

/** Every chain that still waits for a signature of these rules. */
function waitingOf({ coverage }: AomiRules): string[] {
  const rows = [...coverage.apps, ...coverage.addresses];
  return unique(
    [
      ...coverage.everywhere,
      coverage.other_apps,
      ...rows.flatMap(({ access, limits }) => [access, ...limits]),
    ].flatMap(({ waiting }) => waiting),
  );
}

/** The chains this wallet's rules name; what setup starts from. */
export const ruleChains = ({ rules }: AomiRules) =>
  unique([...rules.apps, ...rules.addresses].flatMap(({ chains }) => chains));

/** A contract signs for it, and a chain's rules only take a plain signature. */
function isSmartWallet(row: WalletRow, accounts: AomiWalletKit["accounts"]) {
  return (
    row.family === "evm" &&
    (/\bsafe\b|smart wallet|base account/i.test(
      `${walletName(row)} ${row.walletApp ?? ""}`,
    ) ||
      accounts.some(
        ({ address, walletKind }) =>
          walletKind === "smart_account" &&
          walletKey("evm", address) === row.key,
      ))
  );
}

/** The sign-in wallets that can own an agent wallet, and those that can't. */
export function ownerWallets(
  { wallets, accounts }: Pick<AomiWalletKit, "wallets" | "accounts">,
  family: WalletFamily,
) {
  const rows = (wallets as readonly WalletRow[]).filter(
    (row) => row.family === family && row.kind !== "agent" && row.linked,
  );
  const smart = rows.filter((row) => isSmartWallet(row, accounts ?? []));
  return { rows: rows.filter((row) => !smart.includes(row)), smart };
}

export const protectionCode = (error: unknown): string | undefined =>
  error instanceof AomiApiError ? error.code : undefined;

const SIGN_IN = "Sign in on Aomi to change protection.";
const FAILURES: Record<string, string> = {
  [CODES.rulesChanged]: "The rules changed. Check them again.",
  [CODES.notOffered]: "Protection isn’t offered on that chain yet.",
  [CODES.owner]:
    "That wallet can’t own it. Choose a wallet such as Rabby, MetaMask or Phantom.",
  [CODES.notReady]: "Aomi isn’t ready for this yet. Try again.",
  [CODES.tooLarge]: "These rules don’t fit on that chain. Remove some first.",
  [CODES.unread]: "Can’t check that chain right now. Try again.",
  [CODES.planNotFound]: "This is no longer open.",
  [CODES.planReplaced]: "A newer change took its place.",
  [CODES.stepSigned]: "This was signed already.",
  [CODES.signature]:
    "That signature doesn’t fit. Check the account in your wallet.",
  [CODES.expired]: "That took too long. Sign it again.",
  [CODES.walletArchived]: "This wallet is archived.",
  scope_denied: SIGN_IN,
  owner_session_required: SIGN_IN,
  guest_account: SIGN_IN,
};
/** What a refused protection request means for the person on the page. */
export const protectionFailure = (error: unknown) =>
  FAILURES[protectionCode(error) ?? ""] ?? "Couldn’t do that. Try again.";

/** Where a line's token is: a limit on SOL says nothing about Base. */
export function chainsWithIt(
  { chains, mark }: AomiProtectionPlanLine,
  catalog: AomiRuleCatalog | null,
) {
  const token = catalog?.tokens.find(({ id }) => id === mark.token);
  return token ? chains.filter((id) => token.chains.includes(id)) : chains;
}
