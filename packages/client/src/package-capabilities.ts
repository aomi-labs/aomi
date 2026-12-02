import { packageChainLabel } from "./package-chains";
import type {
  AomiPackage,
  AomiPackageAcceptance,
  AomiPackageCapabilities,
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

/** Older hosts only describe scope in the envelope. Its hash cannot authorize a new-host release. */
export function packageCapabilities(
  row: AomiPackage,
): Omit<AomiPackageCapabilities, "hash"> {
  return (
    row.capabilities ?? {
      sites: row.envelope.hosts,
      chains: row.chains,
      transactions: row.prepares,
      signatures: row.envelope.signatures.map((signature) => ({
        kind: signature.kind,
        primary_types: signature.primary_types,
        chains: signature.domains.map((domain) => String(domain.chain_id)),
        contracts: signature.domains.map((domain) => domain.verifying_contract),
      })),
    }
  );
}

/** A growth notice describes only additions. Empty lists in a full summary describe the whole release. */
export function capabilityLines(
  capabilities: Omit<AomiPackageCapabilities, "hash">,
  additionsOnly = false,
): string[] {
  const { sites, chains, transactions, signatures } = capabilities;
  const lines: string[] = [];
  if (sites.length) lines.push(`Calls: ${sites.join(", ")}`);
  else if (!additionsOnly) lines.push("Calls no outside sites");
  if (chains.length)
    lines.push(`Chains: ${chains.map(packageChainLabel).join(", ")}`);
  else if (!additionsOnly) lines.push("Chains: none declared");
  for (const family of transactions)
    lines.push(
      `Can prepare ${family === "evm" ? "EVM" : "Solana"} transactions for you to sign`,
    );
  if (!transactions.length && !additionsOnly)
    lines.push("Declares no transaction preparation");
  if (!signatures.length && !additionsOnly)
    lines.push("Declares no signature requests");
  for (const signature of signatures) {
    const scope = [
      signature.primary_types.length
        ? signature.primary_types.join(", ")
        : null,
      signature.chains.length
        ? `chains: ${signature.chains.map(packageChainLabel).join(", ")}`
        : "any chain",
      signature.contracts.length
        ? `contracts: ${signature.contracts.join(", ")}`
        : "any contract",
    ].filter(Boolean);
    lines.push(
      `Can ask you to sign ${signature.kind} messages (${scope.join(" · ")})`,
    );
  }
  return lines;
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
