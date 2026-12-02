import { packageChainLabel } from "./package-chains";
import type {
  AomiPackage,
  AomiPackageAcceptance,
  AomiPackageCapabilities,
  AomiPackageFamily,
  AomiPackageSignature,
} from "./types";

const words = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

export function isPackageCapabilities(
  value: unknown,
): value is AomiPackageCapabilities {
  if (!value || typeof value !== "object") return false;
  const scope = value as Partial<AomiPackageCapabilities>;
  return (
    typeof scope.hash === "string" &&
    scope.hash.length > 0 &&
    words(scope.sites) &&
    words(scope.chains) &&
    Array.isArray(scope.transactions) &&
    scope.transactions.every((f) => f === "evm" || f === "svm") &&
    Array.isArray(scope.signatures) &&
    scope.signatures.every(
      (s) =>
        s &&
        ["evm-typed-data", "evm-message", "svm-message"].includes(s.kind) &&
        words(s.chains) &&
        words(s.contracts) &&
        words(s.primary_types),
    )
  );
}

/** What a package can do, as the Library shows it: never what it cannot. */
export interface PackageScope {
  sites: string[];
  /** Only chains this host serves, as the row names them. */
  chains: string[];
  prepares: AomiPackageFamily[];
  signs: AomiPackageSignature["kind"][];
}

/** The live release's scope. Sites and signatures come from the host summary
 * (a `consent_stale` reply refreshes only that), chains from the row (served
 * ones only), and transactions also from `prepares`, which the detail panel
 * reads: the summary's `transactions` misses `[onchain]` writes. */
export function packageScope(row: AomiPackage): PackageScope {
  const summary = row.capabilities;
  return {
    sites: summary?.sites ?? row.envelope.hosts,
    chains: row.chains,
    prepares: [...new Set([...row.prepares, ...(summary?.transactions ?? [])])],
    signs: [
      ...new Set(
        (summary?.signatures ?? row.envelope.signatures).map((s) => s.kind),
      ),
    ],
  };
}

/** Only what the live release adds to what the person accepted, on served chains. */
export function addedScope(row: AomiPackage): PackageScope | null {
  const added = row.new_capabilities;
  if (!added) return null;
  return {
    sites: added.sites,
    chains: added.chains.filter((chain) => row.chains.includes(chain)),
    prepares: added.transactions,
    signs: [...new Set(added.signatures.map((s) => s.kind))],
  };
}

/** What turning it on asks about: only what is new on a re-consent, else all it can do. */
export function consentScope(row: AomiPackage): PackageScope {
  return (asksForMore(row) && addedScope(row)) || packageScope(row);
}

const FAMILY_WORDS: Record<AomiPackageFamily, string> = {
  evm: "EVM",
  svm: "Solana",
};

export const preparesTitle = (families: readonly AomiPackageFamily[]) =>
  `Prepares ${families.map((family) => FAMILY_WORDS[family]).join(" and ")} transactions`;

export const signsTitle = (kind: AomiPackageSignature["kind"]) =>
  `Asks you to sign ${kind.endsWith("-message") ? "a message" : "typed data"}`;

/** `scope` in lines of text: only what it can do, nothing when it can do nothing. */
export function capabilityLines(scope: PackageScope): string[] {
  const { sites, chains, prepares, signs } = scope;
  return [
    ...(sites.length ? [`Calls: ${sites.join(", ")}`] : []),
    ...(chains.length
      ? [`Chains: ${chains.map(packageChainLabel).join(", ")}`]
      : []),
    ...(prepares.length ? [preparesTitle(prepares)] : []),
    ...new Set(signs.map(signsTitle)),
  ];
}

/** On, and the live release asks for more than the person accepted: the re-consent case. */
export function asksForMore(row: AomiPackage): boolean {
  return Boolean(
    row.enabled &&
    row.needs_consent &&
    (row.consent != null || row.reason === "chosen_on"),
  );
}

export function packageAcceptance(
  row: AomiPackage,
): AomiPackageAcceptance | undefined {
  return row.live.release != null && row.capabilities?.hash
    ? { release: row.live.release, capabilities: row.capabilities.hash }
    : undefined;
}

export const unverifiedPackageWarning =
  "Not verified by Aomi. Its own checks don't count until Aomi verifies it, so what it prepares is only partly covered.";
