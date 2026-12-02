import { describe, expect, it } from "vitest";
import { AccountGraphApiError } from "./account/graph";
import { AomiError } from "./api-error";
import {
  addedScope,
  capabilityLines,
  consentConflict,
  packageAcceptance,
} from "./package-capabilities";
import type { AomiPackage, AomiPackageCapabilities } from "./types";

const none: AomiPackageCapabilities = {
  hash: "sha256:diff",
  sites: [],
  chains: [],
  transactions: [],
  signatures: [],
  secrets: [],
};

const row = (more: Partial<AomiPackage> = {}): AomiPackage =>
  ({
    package_id: 7,
    id: "acme/quotes",
    chains: ["base"],
    prepares: [],
    enabled: true,
    reason: "chosen_on",
    needs_consent: true,
    live: { release: 4, digest: "d", version: "1.1.0" },
    capabilities: { ...none, hash: "sha256:live" },
    consent: { id: 17, release: 3, version: "1.0.0", accepted_at: "today" },
    envelope: { hash: "e", hosts: [], transactions: [], signatures: [] },
    ...more,
  }) as AomiPackage;

/** What the re-consent prompt says when the release adds only `added`. */
const additions = (added: Partial<AomiPackageCapabilities>) =>
  capabilityLines(
    addedScope(row({ new_capabilities: { ...none, ...added } }))!,
  );

describe("capabilityLines", () => {
  it("names each site a slot goes to and how, when a slot is the only change", () => {
    expect(
      additions({
        secrets: [
          {
            name: "QUOTES_KEY",
            owner: "person",
            use: { header: "x-api-key" },
            hosts: ["api.quotes.dev", "pro.quotes.dev"],
          },
        ],
      }),
    ).toEqual([
      "Sends your QUOTES_KEY key to api.quotes.dev, pro.quotes.dev in the x-api-key header",
    ]);
  });

  it("says how each kind of slot reaches a site", () => {
    const slot = { name: "K", owner: "builder" as const, hosts: ["a.dev"] };
    expect(
      additions({
        secrets: [
          { ...slot, use: { query: "key" } },
          { ...slot, use: { hmac: "base64" } },
          { ...slot, owner: "person", use: { reveal: true } },
        ],
      }),
    ).toEqual([
      "Sends the publisher's K key to a.dev in the key query parameter",
      "Signs requests to a.dev with the publisher's K key",
      "Reads your K key and may send it to a.dev",
    ]);
  });

  it("names the primary type, domain, chain and contract when a typed-data domain is the only change", () => {
    expect(
      additions({
        signatures: [
          {
            kind: "evm-typed-data",
            chains: ["base", "ethereum"],
            contracts: ["0xabc"],
            domains: [
              {
                chain_id: 8453,
                verifying_contract: "0xabc",
                name: "Seaport",
                version: "1.6",
              },
              { chain_id: 1, name: "Seaport" },
            ],
            primary_types: ["OrderComponents"],
          },
        ],
      }),
    ).toEqual([
      "Asks you to sign OrderComponents for Seaport 1.6 on Base at 0xabc",
      "Asks you to sign OrderComponents for Seaport on Ethereum",
    ]);
  });

  it("names EVM and Solana messages apart", () => {
    const message = { chains: [], contracts: [], primary_types: [] };
    expect(
      additions({
        signatures: [
          { ...message, kind: "evm-message", domains: [{ chain_id: 8453 }] },
          { ...message, kind: "svm-message", domains: [] },
          { ...message, kind: "evm-typed-data", domains: [] },
        ],
      }),
    ).toEqual([
      "Asks you to sign an EVM message on Base",
      "Asks you to sign a Solana message",
      "Asks you to sign typed data",
    ]);
  });
});

describe("packageAcceptance", () => {
  it("names the consent a reviewed delta adds to, and none for a full review", () => {
    expect(packageAcceptance(row({ new_capabilities: none }))).toEqual({
      release: 4,
      capabilities: "sha256:live",
      baseline: 17,
    });
    expect(packageAcceptance(row({ new_capabilities: null }))).toEqual({
      release: 4,
      capabilities: "sha256:live",
    });
  });
});

describe("consentConflict", () => {
  const refusal = (code: string, body: unknown) =>
    new AccountGraphApiError(409, { error: code, ...(body as object) }, "");

  it("reviews only the fresh row a refusal carries", () => {
    const fresh = row({
      chains: ["base", "ethereum"],
      live: { release: 5, digest: "f" },
    });
    for (const code of ["consent_required", "consent_stale", "stale_review"])
      expect(consentConflict(refusal(code, { package: fresh }), 7)).toBe(fresh);
  });

  it("reopens nothing without a readable fresh row of the same package", () => {
    expect(
      consentConflict(
        refusal("consent_stale", { capabilities: none, release: 5 }),
        7,
      ),
    ).toBeNull();
    expect(
      consentConflict(refusal("consent_stale", { package: row() }), 8),
    ).toBeNull();
    expect(
      consentConflict(
        refusal("consent_stale", {
          package: row({
            capabilities: { ...none, secrets: undefined } as never,
          }),
        }),
        7,
      ),
    ).toBeNull();
    expect(consentConflict(new AomiError("agent_listed"), 7)).toBeNull();
  });
});
