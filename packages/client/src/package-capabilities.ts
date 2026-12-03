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

const text = (value: unknown): value is string => typeof value === "string";
const words = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(text);
const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object";
const maybe = (value: unknown, test: (value: unknown) => boolean) =>
  value == null || test(value);

const isCredential = (slot: unknown): slot is AomiPackageCredential => {
  if (!record(slot) || !record(slot.use)) return false;
  const { header, format, query, hmac, reveal } = slot.use;
  return (
    text(slot.name) &&
    (slot.owner === "person" || slot.owner === "builder") &&
    words(slot.hosts) &&
    ((text(header) && maybe(format, text)) ||
      text(query) ||
      hmac === "utf8" ||
      hmac === "base64" ||
      typeof reveal === "boolean")
  );
};

const isDomain = (domain: unknown) =>
  record(domain) &&
  maybe(domain.chain_id, Number.isSafeInteger) &&
  maybe(domain.verifying_contract, text) &&
  maybe(domain.name, text) &&
  maybe(domain.version, text);

/** Every field the Library shows, whole: a payload missing any reads as unreadable. */
export function isPackageCapabilities(
  value: unknown,
): value is AomiPackageCapabilities {
  return (
    record(value) &&
    text(value.hash) &&
    value.hash.length > 0 &&
    words(value.sites) &&
    words(value.chains) &&
    Array.isArray(value.transactions) &&
    value.transactions.every((f) => f === "evm" || f === "svm") &&
    Array.isArray(value.secrets) &&
    value.secrets.every(isCredential) &&
    Array.isArray(value.signatures) &&
    value.signatures.every(
      (s) =>
        record(s) &&
        ["evm-typed-data", "evm-message", "svm-message"].includes(
          s.kind as string,
        ) &&
        Array.isArray(s.domains) &&
        s.domains.every(isDomain) &&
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

/** What a capabilities payload names, on `chains` only. */
const scopeOf = (
  capabilities: AomiPackageCapabilities,
  chains = capabilities.chains,
): PackageScope => ({
  sites: capabilities.sites,
  chains: capabilities.chains.filter((chain) => chains.includes(chain)),
  prepares: capabilities.transactions,
  signs: capabilities.signatures,
  secrets: capabilities.secrets,
});

/** Only what the live release adds to what the person accepted, on the
 * chains its hashed capabilities name; `null` unless both read whole. */
export function addedScope(row: AomiPackage): PackageScope | null {
  const { capabilities, new_capabilities: added } = row;
  return isPackageCapabilities(added) && isPackageCapabilities(capabilities)
    ? scopeOf(added, capabilities.chains)
    : null;
}

/** Why a review that does not read whole can't be confirmed. */
export const unreadableScope =
  "Can't read everything this release may do, so it can't be accepted.";

/** What confirming `row` shows and accepts, or why it can't be confirmed. */
export type PackageReview =
  | { scope: PackageScope; accept: AomiPackageAcceptance; unreadable?: never }
  | { unreadable: string; scope?: never; accept?: never };

/** What turning it on asks about: only what is new on a re-consent, named
 * against the consent it adds to, else all it can do. It shows only the
 * validated scope, so what is shown is what the hash covers. A release the host
 * does not explicitly call readable (a missing flag counts as unreadable), or
 * anything shown that does not read whole (or a delta without its consent),
 * can't be confirmed. */
export function packageReview(row: AomiPackage): PackageReview {
  const { capabilities, new_capabilities: added, consent } = row;
  const release = row.live?.release;
  const delta = asksForMore(row) && added != null;
  const baseline = consent?.id;
  if (
    row.readable !== true ||
    release == null ||
    !isPackageCapabilities(capabilities) ||
    (delta && !(isPackageCapabilities(added) && Number.isSafeInteger(baseline)))
  )
    return { unreadable: unreadableScope };
  return {
    scope: (delta && addedScope(row)) || scopeOf(capabilities),
    accept: {
      release,
      capabilities: capabilities.hash,
      ...(delta && { baseline }),
    },
  };
}

const FAMILY_WORDS: Record<AomiPackageFamily, string> = {
  evm: "EVM",
  svm: "Solana",
};

export const preparesTitle = (families: readonly AomiPackageFamily[]) =>
  `Prepares ${families.map((family) => FAMILY_WORDS[family]).join(" and ")} transactions`;

/** A literal from the package, quoted and escaped so it can't close its quotes. */
const quote = (value: string) => JSON.stringify(value);

const MESSAGES = {
  "evm-message": "an EVM message",
  "svm-message": "a Solana message",
} as const;

/** One line per domain a signature may be asked for: what is signed, for
 * whom, on which chain and contract, and which version, each as far as the
 * domain binds it. As the host matches it: a chain-bound domain takes any
 * name or version it leaves out, any other domain only one without it; an
 * empty name or version matches only an empty one. Every literal the
 * domain carries is shown quoted, so none can read as a fixed phrase: a
 * domain named "any name" never shows as one that omits its name. */
export function signatureLines(
  signatures: readonly AomiPackageSignature[],
): string[] {
  return [
    ...new Set(
      signatures.flatMap(({ kind, domains, primary_types }) => {
        const what =
          kind === "evm-typed-data"
            ? primary_types.map(quote).join(" or ") || "typed data"
            : MESSAGES[kind];
        const title = `Asks you to sign ${what}`;
        if (!domains.length) return [title];
        return domains.map(({ name, version, chain_id, verifying_contract }) =>
          [
            title,
            name
              ? `for ${quote(name)}`
              : name === ""
                ? "for an empty name"
                : chain_id != null
                  ? "for any name"
                  : "with no name",
            chain_id != null &&
              `on ${CHAIN_NAMES[chain_id] ?? `chain ${chain_id}`}`,
            verifying_contract && `at ${quote(verifying_contract)}`,
            version
              ? `(version ${quote(version)})`
              : version === ""
                ? "(empty version)"
                : chain_id != null
                  ? "(any version)"
                  : "(no version)",
          ]
            .filter(Boolean)
            .join(" "),
        );
      }),
    ),
  ];
}

/** What a credential slot lets the package do with the key, and where it goes:
 * "Sends your API_KEY key to api.example in the x-api-key header". */
export function credentialLine({
  name,
  owner,
  use,
  hosts,
}: AomiPackageCredential): string {
  const key = `${owner === "person" ? "your" : "the publisher's"} ${name} key`;
  const to = hosts.join(", ");
  if ("header" in use) {
    const { header, format } = use;
    if (format == null) return `Sends ${key} to ${to} in the ${header} header`;
    // The SDK puts the key in place of each `{}`; without one (even empty) it sends none.
    return format.includes("{}")
      ? `Sends ${key} to ${to} in the ${header} header as "${format.replaceAll("{}", `<${name}>`)}"`
      : `Sets the ${header} header to "${format}" on calls to ${to}, without ${key}`;
  }
  if ("query" in use)
    return `Sends ${key} to ${to} in the ${use.query} query parameter`;
  // Neither is held to the slot's sites: the package gets a MAC or the key itself.
  if ("hmac" in use)
    return `Lets the package sign any bytes with ${key} (HMAC, ${use.hmac} key), with no check on where they go`;
  return `Gives the package ${key}, to send to any site it calls`;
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

/** Turning it on asks the person first: not verified, and the host doesn't
 * say it needs no consent (an agent default runs the agent's release, which
 * asks nothing even when live would). */
export const asksConsent = (row: AomiPackage): boolean =>
  !row.verified && row.needs_consent !== false;

/** On, and the live release asks for more than the person accepted: the re-consent case. */
export function asksForMore(row: AomiPackage): boolean {
  return Boolean(
    row.enabled &&
    row.needs_consent &&
    (row.consent != null || row.reason === "chosen_on"),
  );
}

const CONSENT_REFUSALS = [
  "consent_required",
  "consent_stale",
  "stale_review",
  "capabilities_unreadable",
];

/** Every field a review of the row reads besides its scope. */
const isReviewRow = (row: Record<string, unknown>) =>
  text(row.id) &&
  text(row.display_name) &&
  record(row.live) &&
  Array.isArray(row.slots) &&
  row.slots.every(record);

/** The fresh row a consent refusal for `shown` carries: review it alone, never
 * mixed with the row that was shown (`capabilities_unreadable` marks it
 * unreadable). A fresh row too partial to show reviews as `shown`, unreadable,
 * so nothing can be confirmed. `null` for any other error or a reply without one. */
export function consentConflict(
  cause: unknown,
  shown: AomiPackage,
): AomiPackage | null {
  const code = CONSENT_REFUSALS.find((code) => isAomiError(cause, code));
  const row = (cause as { body?: { package?: unknown } }).body?.package;
  if (!code || !record(row) || row.package_id !== shown.package_id) return null;
  if (!isReviewRow(row)) return { ...shown, readable: false };
  const fresh = row as unknown as AomiPackage;
  return code === "capabilities_unreadable"
    ? { ...fresh, readable: false }
    : fresh;
}

export const unverifiedPackageWarning =
  "Not verified by Aomi. Its own checks don't count until Aomi verifies it, so what it prepares is only partly covered.";
