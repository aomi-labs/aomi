import { isAomiError } from "./api-error";
import { CHAIN_NAMES } from "./chains";
import { packageChainLabel } from "./package-chains";
import type {
  AomiPackage,
  AomiPackageAcceptance,
  AomiPackageCapabilities,
  AomiPackageCredential,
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
    Array.isArray(scope.secrets) &&
    scope.secrets.every((slot) => slot && words(slot.hosts)) &&
    Array.isArray(scope.signatures) &&
    scope.signatures.every(
      (s) =>
        s &&
        ["evm-typed-data", "evm-message", "svm-message"].includes(s.kind) &&
        Array.isArray(s.domains) &&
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
  signs: AomiPackageSignature[];
  secrets: AomiPackageCredential[];
}

/** The live release's scope. Sites, signatures and credentials come from the
 * host summary, chains from the row (served ones only), and transactions also
 * from `prepares`, which the detail panel reads. */
export function packageScope(row: AomiPackage): PackageScope {
  const summary = row.capabilities;
  return {
    sites: summary?.sites ?? row.envelope.hosts,
    chains: row.chains,
    prepares: [...new Set([...row.prepares, ...(summary?.transactions ?? [])])],
    signs: summary?.signatures ?? row.envelope.signatures,
    secrets: summary?.secrets ?? [],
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
    signs: added.signatures,
    secrets: added.secrets,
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

const MESSAGES = {
  "evm-message": "an EVM message",
  "svm-message": "a Solana message",
} as const;

/** One line per domain a signature may be asked for: what is signed, for
 * whom, on which chain and at which contract, as far as the domain binds them. */
export function signatureLines(
  signatures: readonly AomiPackageSignature[],
): string[] {
  return [
    ...new Set(
      signatures.flatMap(({ kind, domains, primary_types }) => {
        const what =
          kind === "evm-typed-data"
            ? primary_types.join(" or ") || "typed data"
            : MESSAGES[kind];
        const title = `Asks you to sign ${what}`;
        if (!domains.length) return [title];
        return domains.map(({ name, version, chain_id, verifying_contract }) =>
          [
            title,
            name && `for ${version ? `${name} ${version}` : name}`,
            chain_id != null &&
              `on ${CHAIN_NAMES[chain_id] ?? `chain ${chain_id}`}`,
            verifying_contract && `at ${verifying_contract}`,
          ]
            .filter(Boolean)
            .join(" "),
        );
      }),
    ),
  ];
}

/** Where a credential goes and how: "Sends your API_KEY key to api.example in the x-api-key header". */
export function credentialLine({
  name,
  owner,
  use,
  hosts,
}: AomiPackageCredential): string {
  const key = `${owner === "person" ? "your" : "the publisher's"} ${name} key`;
  const to = hosts.join(", ");
  if ("header" in use)
    return `Sends ${key} to ${to} in the ${use.header} header`;
  if ("query" in use)
    return `Sends ${key} to ${to} in the ${use.query} query parameter`;
  if ("hmac" in use) return `Signs requests to ${to} with ${key}`;
  return hosts.length
    ? `Reads ${key} and may send it to ${to}`
    : `Reads ${key}`;
}

/** `scope` in lines of text: only what it can do, nothing when it can do nothing. */
export function capabilityLines(scope: PackageScope): string[] {
  const { sites, chains, prepares, signs, secrets } = scope;
  return [
    ...(sites.length ? [`Calls: ${sites.join(", ")}`] : []),
    ...(chains.length
      ? [`Chains: ${chains.map(packageChainLabel).join(", ")}`]
      : []),
    ...(prepares.length ? [preparesTitle(prepares)] : []),
    ...signatureLines(signs),
    ...secrets.map(credentialLine),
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

/** What the dialog for `row` showed, to confirm: the release, its scope's hash
 * and, when it showed only additions, the consent they add to. */
export function packageAcceptance(
  row: AomiPackage,
): AomiPackageAcceptance | undefined {
  if (row.live.release == null || !row.capabilities?.hash) return undefined;
  const baseline =
    asksForMore(row) && row.new_capabilities ? row.consent?.id : undefined;
  return {
    release: row.live.release,
    capabilities: row.capabilities.hash,
    ...(baseline !== undefined && { baseline }),
  };
}

/** The fresh row a consent refusal carries (`consent_required`,
 * `consent_stale`, `stale_review`): review it alone, never mixed with the row
 * that was shown. `null` for any other error or a reply without one. */
export function consentConflict(
  cause: unknown,
  packageId: number,
): AomiPackage | null {
  if (
    !["consent_required", "consent_stale", "stale_review"].some((code) =>
      isAomiError(cause, code),
    )
  )
    return null;
  const row = (cause as { body?: { package?: AomiPackage } }).body?.package;
  return row?.package_id === packageId &&
    isPackageCapabilities(row.capabilities)
    ? row
    : null;
}

export const unverifiedPackageWarning =
  "Not verified by Aomi. Its own checks don't count until Aomi verifies it, so what it prepares is only partly covered.";
